import sql from 'mssql';
import { pool as mysqlPool } from '../config/db';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { inFlightRequests, queryCache } from '../config/cache';
import {
  SERVICIOS_PERMITIDOS,
  classifyOrderServiceType,
  getVirtualTipoOperacionSql,
  homologarTipoServicio,
} from '../domain/index';
import { getServicioToTipoMap, loadTipoServicioCacheIfNeeded } from './matFunnel.sync';

// === SEGMENTO: CONSTANTES Y TIPOS DEL MOTOR UNIFICADO SQL SERVER ===
export const TELEGRAM_TABLES = ['solicitudes3', 'solicitudes2', 'solicitudes'] as const;
export type TelegramTableName = (typeof TELEGRAM_TABLES)[number];
export type TelegramOriginFilter = 'ALL' | TelegramTableName;

export interface UnifiedColumnMeta {
  name: string;
  sqlCastType: string;
  displayType: string;
  isMaxLob: boolean;
}

export interface ActualColumnInfo {
  actualName: string;
  dataType: string;
  maxLen: number | null;
}

export interface TableSchemaMap {
  table: TelegramTableName;
  actualColByLower: Map<string, ActualColumnInfo>;
  dateColActual: string | null;
  dateColDataType: string | null;
  idColActual: string | null;
  minDateMs: number | null;
  maxDateMs: number | null;
}

export interface CachedSchemaBundle {
  expiresAt: number;
  unifiedColumns: UnifiedColumnMeta[];
  schemasByTable: Map<TelegramTableName, TableSchemaMap>;
  primaryDateCol: string | null;
  primaryIdCol: string;
}

export interface CargoFilterSqlSpec {
  mode: 'ALL' | 'IN' | 'NOT_IN' | 'EMPTY';
  exactNames: string[];
  handlePatterns: string[];
}

export interface FilterOptions {
  q: string;
  estado: string;
  tipoSolicitud: string;
  service?: string;
  asesor?: string;
  asesorRawList?: string[];
  cargoFilterSpec?: CargoFilterSqlSpec;
  hora?: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset?: number;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
}

export interface TelegramServiceIndexItem {
  table: TelegramTableName;
  rowId: string | number;
  dateMs: number | null;
  slot15mUtc: number | null;
  ordenId: number | null;
  servicioWin: string;
  asesorRaw: string | null;
  estadoClean: string;
  tipoClean: string;
  autoFlag: number;
  alerta15Flag: number;
  respSec: number | null;
  pinToken: string | null;
  tokenCl: string | null;
  cuadrilla: string | null;
  partner: string | null;
}

let schemaCache: CachedSchemaBundle | null = null;
let schemaInFlight: Promise<CachedSchemaBundle> | null = null;

const TABLE_PRUNE_BUFFER_MS = 7 * 24 * 60 * 60 * 1000; // 7 días de margen de seguridad

export function parseYmdUtcStartMs(ymd: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return null;
  const ms = Date.parse(`${ymd}T00:00:00.000Z`);
  return Number.isNaN(ms) ? null : ms;
}

export function resolveActiveTablesForFilters(
  schema: CachedSchemaBundle,
  filters: Pick<FilterOptions, 'startDate' | 'endDate' | 'ignoreDates'>,
  origen: TelegramOriginFilter = 'ALL'
): TelegramTableName[] {
  const existing =
    origen !== 'ALL' && isAllowedTelegramTable(origen)
      ? [origen].filter((t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0)
      : TELEGRAM_TABLES.filter(
          (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
        );

  if (filters.ignoreDates || !filters.startDate || !filters.endDate) {
    return existing;
  }

  const startMs = parseYmdUtcStartMs(filters.startDate);
  const endExclusiveMs = parseYmdUtcStartMs(filters.endDate);
  if (startMs === null || endExclusiveMs === null) {
    return existing;
  }
  const rangeEndMs = endExclusiveMs + 24 * 60 * 60 * 1000;

  const pruned = existing.filter((tbl) => {
    const meta = schema.schemasByTable.get(tbl);
    if (!meta) return false;
    if (meta.maxDateMs !== null && meta.maxDateMs + TABLE_PRUNE_BUFFER_MS < startMs) {
      return false;
    }
    if (meta.minDateMs !== null && meta.minDateMs - TABLE_PRUNE_BUFFER_MS > rangeEndMs) {
      return false;
    }
    return true;
  });

  return pruned.length > 0 ? pruned : existing.slice(0, 1);
}

export function isAllowedTelegramTable(raw: string): raw is TelegramTableName {
  return (TELEGRAM_TABLES as readonly string[]).includes(raw);
}

export function escBracket(identifier: string): string {
  return `[${identifier.replace(/\]/g, ']]')}]`;
}

export function cleanSearchToken(rawQ: string): string {
  return String(rawQ || '').trim().replace(/^#/, '').trim();
}

function mapToUnifiedSqlCast(
  rawDataType: string,
  maxLen: number | null
): { sqlCastType: string; displayType: string; isMaxLob: boolean } {
  const dt = String(rawDataType || '').toLowerCase();
  if (dt === 'bigint' || dt === 'int' || dt === 'smallint' || dt === 'tinyint') {
    return { sqlCastType: 'BIGINT', displayType: dt, isMaxLob: false };
  }
  if (dt === 'bit') return { sqlCastType: 'BIT', displayType: 'bit', isMaxLob: false };
  if (dt === 'decimal' || dt === 'numeric' || dt === 'float' || dt === 'real' || dt === 'money') {
    return { sqlCastType: 'FLOAT', displayType: dt, isMaxLob: false };
  }
  if (dt.includes('date') || dt.includes('time')) {
    return { sqlCastType: 'DATETIME2', displayType: dt, isMaxLob: false };
  }
  if (maxLen === -1 || dt === 'text' || dt === 'ntext' || (maxLen !== null && maxLen > 4000)) {
    return { sqlCastType: 'NVARCHAR(MAX)', displayType: dt || 'nvarchar', isMaxLob: true };
  }
  const safeLen = maxLen && maxLen > 0 ? Math.min(4000, Math.max(120, maxLen)) : 500;
  return { sqlCastType: `NVARCHAR(${safeLen})`, displayType: dt || 'nvarchar', isMaxLob: false };
}

// === SEGMENTO: DESCUBRIMIENTO DINÁMICO DE ESQUEMA Y LÍMITES TEMPORALES POR TABLA ===
export async function getUnifiedTelegramSchema(forceRefresh = false): Promise<CachedSchemaBundle> {
  if (!forceRefresh && schemaCache && Date.now() < schemaCache.expiresAt) {
    return schemaCache;
  }

  if (!forceRefresh && schemaInFlight) {
    return schemaInFlight;
  }

  const loadPromise = (async (): Promise<CachedSchemaBundle> => {
    const pool = await getTelegramSqlPool();
    const colsRes = await pool.request().query(`
      SELECT
        TABLE_NAME AS tableName,
        COLUMN_NAME AS columnName,
        DATA_TYPE AS dataType,
        CHARACTER_MAXIMUM_LENGTH AS maxLen,
        ORDINAL_POSITION AS ordinalPos
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo'
        AND TABLE_NAME IN ('solicitudes3', 'solicitudes2', 'solicitudes')
      ORDER BY
        CASE TABLE_NAME
          WHEN 'solicitudes3' THEN 1
          WHEN 'solicitudes2' THEN 2
          ELSE 3
        END,
        ORDINAL_POSITION ASC
    `);

    const schemasByTable = new Map<TelegramTableName, TableSchemaMap>();
    for (const t of TELEGRAM_TABLES) {
      schemasByTable.set(t, {
        table: t,
        actualColByLower: new Map(),
        dateColActual: null,
        dateColDataType: null,
        idColActual: null,
        minDateMs: null,
        maxDateMs: null,
      });
    }

    const canonicalMap = new Map<string, UnifiedColumnMeta>();

    for (const r of colsRes.recordset || []) {
      const tName = String(r.tableName || '').toLowerCase() as TelegramTableName;
      const tblEntry = schemasByTable.get(tName);
      if (!tblEntry) continue;

      const colName = String(r.columnName || '').trim();
      const lower = colName.toLowerCase();
      const dataType = String(r.dataType || 'nvarchar').toLowerCase();
      const maxLen = r.maxLen !== null && r.maxLen !== undefined ? Number(r.maxLen) : null;

      tblEntry.actualColByLower.set(lower, { actualName: colName, dataType, maxLen });

      const mapped = mapToUnifiedSqlCast(dataType, maxLen);
      const existing = canonicalMap.get(lower);
      if (!existing) {
        canonicalMap.set(lower, {
          name: colName,
          sqlCastType: mapped.sqlCastType,
          displayType: mapped.displayType,
          isMaxLob: mapped.isMaxLob,
        });
      } else if (existing.sqlCastType !== mapped.sqlCastType) {
        if (existing.isMaxLob || mapped.isMaxLob) {
          existing.sqlCastType = 'NVARCHAR(MAX)';
          existing.displayType = 'nvarchar';
          existing.isMaxLob = true;
        } else {
          existing.sqlCastType = 'NVARCHAR(1000)';
          existing.displayType = 'nvarchar';
        }
      }
    }

    const dateCandidates = ['fecha_creacion', 'ultima_actividad', 'fecha_respuesta', 'created_at', 'fecha'];
    for (const tblEntry of schemasByTable.values()) {
      for (const cand of dateCandidates) {
        const hit = tblEntry.actualColByLower.get(cand);
        if (hit) {
          tblEntry.dateColActual = hit.actualName;
          tblEntry.dateColDataType = hit.dataType;
          break;
        }
      }
      const idHit =
        tblEntry.actualColByLower.get('id') ||
        Array.from(tblEntry.actualColByLower.values())[0] ||
        null;
      tblEntry.idColActual = idHit ? idHit.actualName : null;
    }

    // Obtener rango temporal aproximado por tabla usando seek O(1) sobre PK [id] (evita escanear tablas históricas congeladas)
    const boundBranches: string[] = [];
    for (const tblEntry of schemasByTable.values()) {
      if (
        tblEntry.actualColByLower.size === 0 ||
        !tblEntry.dateColActual ||
        !tblEntry.idColActual
      ) {
        continue;
      }
      const idMeta = tblEntry.actualColByLower.get(tblEntry.idColActual.toLowerCase());
      if (!idMeta || !['int', 'bigint', 'smallint', 'numeric', 'decimal'].includes(idMeta.dataType)) {
        continue;
      }
      const dBr = escBracket(tblEntry.dateColActual);
      const idBr = escBracket(tblEntry.idColActual);
      const tBr = escBracket(tblEntry.table);
      boundBranches.push(`
        SELECT
          '${tblEntry.table}' AS tbl_name,
          (SELECT MIN(TRY_CAST(${dBr} AS DATETIME2)) FROM (SELECT TOP (50) ${dBr} FROM dbo.${tBr} WITH (NOLOCK) WHERE ${dBr} IS NOT NULL ORDER BY ${idBr} ASC) AS h) AS min_dt,
          (SELECT MAX(TRY_CAST(${dBr} AS DATETIME2)) FROM (SELECT TOP (50) ${dBr} FROM dbo.${tBr} WITH (NOLOCK) WHERE ${dBr} IS NOT NULL ORDER BY ${idBr} DESC) AS t) AS max_dt
      `);
    }

    if (boundBranches.length > 0) {
      try {
        const boundsRes = await pool.request().query(boundBranches.join('\nUNION ALL\n'));
        for (const row of boundsRes.recordset || []) {
          const tName = String(row.tbl_name || '').toLowerCase() as TelegramTableName;
          const entry = schemasByTable.get(tName);
          if (!entry) continue;
          const minMs = row.min_dt ? new Date(row.min_dt).getTime() : NaN;
          const maxMs = row.max_dt ? new Date(row.max_dt).getTime() : NaN;
          if (!Number.isNaN(minMs)) entry.minDateMs = minMs;
          if (!Number.isNaN(maxMs)) entry.maxDateMs = maxMs;
        }
      } catch {
        // Fallback seguro: si falla la lectura de bordes, no se poda ninguna tabla
      }
    }

    let primaryDateCol: string | null = null;
    for (const cand of dateCandidates) {
      const hit = canonicalMap.get(cand);
      if (hit) {
        primaryDateCol = hit.name;
        break;
      }
    }

    const unifiedColumns = Array.from(canonicalMap.values());
    const primaryIdCol = canonicalMap.get('id')?.name || unifiedColumns[0]?.name || 'ID';

    schemaCache = {
      expiresAt: Date.now() + 5 * 60 * 1000,
      unifiedColumns,
      schemasByTable,
      primaryDateCol,
      primaryIdCol,
    };

    return schemaCache;
  })();

  schemaInFlight = loadPromise;
  try {
    return await loadPromise;
  } finally {
    if (schemaInFlight === loadPromise) {
      schemaInFlight = null;
    }
  }
}

// === SEGMENTO: CONSTRUCTOR DE FILTROS SQL (FECHAS, BÚSQUEDA, ASESOR, HORA Y AUTOAPROBACIÓN) ===
export function bindFilterInputs(req: sql.Request, filters: FilterOptions): void {
  const qClean = cleanSearchToken(filters.q);
  if (qClean) {
    req.input('qExact', sql.NVarChar(200), qClean);
    if (/^\d+$/.test(qClean) && qClean.length <= 18) {
      req.input('qBigInt', sql.BigInt, qClean);
    }
  }
  if (filters.estado && filters.estado !== 'TODOS') {
    req.input('estado', sql.NVarChar(100), filters.estado.trim());
  }
  if (filters.tipoSolicitud && filters.tipoSolicitud !== 'TODOS') {
    req.input('tipoSolicitud', sql.NVarChar(100), filters.tipoSolicitud.trim());
  }
  if (filters.asesor && filters.asesor !== 'TODOS' && filters.asesor !== 'SIN_ASESOR') {
    const rawList =
      filters.asesorRawList && filters.asesorRawList.length > 0
        ? filters.asesorRawList.slice(0, 40)
        : [filters.asesor.trim()];
    rawList.forEach((val, idx) => {
      req.input(`asesor_${idx}`, sql.NVarChar(180), val.trim());
    });
  }
  if (
    filters.cargoFilterSpec &&
    (filters.cargoFilterSpec.mode === 'IN' || filters.cargoFilterSpec.mode === 'NOT_IN')
  ) {
    filters.cargoFilterSpec.exactNames.slice(0, 80).forEach((val, idx) => {
      req.input(`cargoExact_${idx}`, sql.NVarChar(180), val);
    });
    filters.cargoFilterSpec.handlePatterns.slice(0, 80).forEach((pat, idx) => {
      req.input(`cargoLike_${idx}`, sql.NVarChar(200), pat);
    });
  }
  const intervalMin =
    filters.intervalMinutes === 15 || filters.intervalMinutes === 30
      ? filters.intervalMinutes
      : 60;
  req.input('intervalMinutes', sql.Int, intervalMin);
  if (filters.hora !== undefined && filters.hora !== null && Number.isInteger(filters.hora)) {
    req.input('hora', sql.Int, filters.hora);
  }
  req.input('tzOffset', sql.Int, Number.isInteger(filters.tzOffset) ? Number(filters.tzOffset) : -5);

  if (!filters.ignoreDates && filters.startDate && filters.endDate) {
    req.input('startYmd', sql.VarChar(10), filters.startDate);
    req.input('endYmd', sql.VarChar(10), filters.endDate);
  }
}

// === SEGMENTO: CLASIFICACIÓN HOMOLOGADA DE SERVICIO (BD_PHOENIX + FALLBACK JSON) ===
export function parseCanonicalServicesFilter(rawService?: string): Set<string> | null {
  if (!rawService || rawService === 'Todos' || rawService === 'Todos los servicios') {
    return null;
  }
  const canonical = Array.from(
    new Set(
      rawService
        .split(',')
        .map((s) => homologarTipoServicio(s) || s.trim().toUpperCase())
        .filter((s): s is string => (SERVICIOS_PERMITIDOS as readonly string[]).includes(s))
    )
  );
  if (canonical.length === 0 || canonical.length >= SERVICIOS_PERMITIDOS.length) {
    return null;
  }
  return new Set(canonical);
}

export function classifyWinLiveOrderRow(
  row: {
    producto?: unknown;
    tipo_trabajo?: unknown;
    sector_operativo?: unknown;
    region?: unknown;
    provincia?: unknown;
  },
  srvMap?: Map<string, string>
): string {
  const prodUpper = String(row.producto || '').trim().toUpperCase();
  const trabUpper = String(row.tipo_trabajo || '').trim().toUpperCase();
  const combined = `${prodUpper} ${trabUpper}`;

  if (combined.includes('GARANTI')) return 'GARANTIA';
  if (combined.includes('REITERAD')) return 'REITERADA';

  const secUpper = String(row.sector_operativo || '').trim().toUpperCase();
  const regUpper = String(row.region || '').trim().toUpperCase();
  const provUpper = String(row.provincia || '').trim().toUpperCase();

  const explicitProv =
    prodUpper.includes('PROV') ||
    prodUpper.includes('PRV') ||
    secUpper.includes('PROV');

  const hasGeoData = secUpper.length > 0 || regUpper.length > 0 || provUpper.length > 0;
  const isLimaGeo =
    !explicitProv &&
    (!hasGeoData ||
      secUpper.startsWith('LIMA') ||
      secUpper.includes('CALLAO') ||
      regUpper.includes('LIMA') ||
      provUpper === 'LIMA' ||
      provUpper === 'CALLAO');

  // En tiposervicio 'AVERIAS' mapea a 'GARANTIA', pero en sp_sync_mat_funnel_range se segmenta por Lima/Provincia
  if (
    prodUpper === 'AVERIAS' ||
    prodUpper.includes('AVERIA') ||
    prodUpper.includes('MOTOWIN') && !prodUpper.includes('POST') ||
    trabUpper.includes('AVERIA') ||
    trabUpper.includes('LOS ROJO') ||
    trabUpper.includes('MANTEN')
  ) {
    if (prodUpper.includes('POST')) return 'POSTVENTA';
    return isLimaGeo ? 'AVER - LIMA' : 'AVER - PROV';
  }

  if (
    combined.includes('POSTVENTA') ||
    combined.includes('POST VENTA') ||
    combined.includes('TRASLAD') ||
    combined.includes('MIGRAC') ||
    combined.includes('REUBIC') ||
    combined.includes('CAMBIO DE PLAN') ||
    combined.includes('MESH')
  ) {
    return 'POSTVENTA';
  }

  const mapped = prodUpper && srvMap?.get(prodUpper);
  if (mapped && mapped !== 'GARANTIA') {
    if (mapped === 'INSTA - LIMA' && !isLimaGeo) return 'INSTA - PROV';
    return mapped;
  }

  const hom = homologarTipoServicio(prodUpper);
  if (hom) {
    if (hom === 'INSTA - LIMA' && !isLimaGeo) return 'INSTA - PROV';
    return hom;
  }

  return isLimaGeo ? 'INSTA - LIMA' : 'INSTA - PROV';
}

const ORDEN_ID_REGEX = /"(?:orden_id|ordenId|OrdenId|nro_orden|orden)"\s*:\s*"?(\d{5,12})"?/i;
const AUTO_TRUE_REGEX = /"aprobado_automaticamente"\s*:\s*true\b/i;

export function extractOrdenIdFromContextText(rawCtx: string | null | undefined): number | null {
  if (!rawCtx) return null;
  const match = ORDEN_ID_REGEX.exec(rawCtx);
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isInteger(num) && num >= 10000 ? num : null;
}

const LIMA_GEO_KEYWORDS = [
  'LIMA',
  'CALLAO',
  'LURIGANCHO',
  'PORRES',
  'COMAS',
  'ATE',
  'SALVADOR',
  'TRIUNFO',
  'MIRAFLORES',
  'OLIVOS',
  'SURCO',
  'CHORRILLOS',
  'VENTANILLA',
  'PIEDRA',
  'CARABAYLLO',
  'INDEPENDENCIA',
  'AGUSTINO',
  'ANITA',
  'MOLINA',
  'ISIDRO',
  'BORJA',
  'SURQUILLO',
  'BARRANCO',
  'LINCE',
  'MAGDALENA',
  'MIGUEL',
  'RIMAC',
  'VICTORIA',
  'LURIN',
  'PACHACAMAC',
  'CHACLACAYO',
  'CIENEGUILLA',
  'BREÑA',
  'BRENA',
  'JESUS MARIA',
  'PUEBLO LIBRE',
  'BELLAVISTA',
  'LA PERLA',
  'CARMEN DE LA LEGUA',
];

export function inferServiceFromContextObj(obj: Record<string, any> | null): string {
  if (!obj) return 'OTROS';
  const trab = String(obj.trabajo ?? obj.tipo_trabajo ?? obj.motivo ?? '')
    .trim()
    .toUpperCase();
  if (trab.includes('GARANTI')) return 'GARANTIA';
  if (trab.includes('REITERAD')) return 'REITERADA';
  if (
    trab.includes('POST') ||
    trab.includes('TRASLAD') ||
    trab.includes('MIGRAC') ||
    trab.includes('REUBIC') ||
    trab.includes('MESH')
  ) {
    return 'POSTVENTA';
  }

  const dist = String(obj.provincia ?? obj.distrito ?? obj.ubicacion ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  const lat = obj.lat_pedido !== undefined ? Number(obj.lat_pedido) : NaN;
  const lon = obj.lon_pedido !== undefined ? Number(obj.lon_pedido) : NaN;
  const hasCoords = !Number.isNaN(lat) && !Number.isNaN(lon) && lat !== 0 && lon !== 0;

  const explicitProv = trab.includes('PROV') || trab.includes('PRV');
  let isLima = false;
  if (!explicitProv) {
    if (trab.includes('LIMA')) {
      isLima = true;
    } else if (hasCoords) {
      isLima = lat >= -12.55 && lat <= -11.52 && lon >= -77.25 && lon <= -76.6;
    } else if (dist) {
      isLima = LIMA_GEO_KEYWORDS.some((kw) => dist.includes(kw));
    }
  }

  if (trab.includes('AVER') || trab.includes('FALLA') || trab.includes('LOS ROJO')) {
    return isLima ? 'AVER - LIMA' : 'AVER - PROV';
  }
  if (!trab && !dist && !hasCoords) return 'OTROS';
  return isLima ? 'INSTA - LIMA' : 'INSTA - PROV';
}

export async function resolveOrderServiceMap(
  distinctOids: number[]
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  if (distinctOids.length === 0) return result;

  await loadTipoServicioCacheIfNeeded();
  const srvMap = getServicioToTipoMap();
  const uncached: number[] = [];

  for (const oid of distinctOids) {
    const cachedSrv = queryCache.get<string>(`oid_srv_${oid}`);
    if (cachedSrv) {
      result.set(oid, cachedSrv);
    } else {
      uncached.push(oid);
    }
  }

  if (uncached.length === 0) return result;

  const virtualTipoSql = getVirtualTipoOperacionSql('v');
  const foundInMf = new Set<number>();

  const CHUNK_SIZE = 4000;
  for (let i = 0; i < uncached.length; i += CHUNK_SIZE) {
    const slice = uncached.slice(i, i + CHUNK_SIZE);
    const ph = slice.map(() => '?').join(',');
    const [mfRows]: any = await mysqlPool.query(
      `
      SELECT
        v.orden_id,
        (${virtualTipoSql}) AS tipo_virtual,
        v.producto,
        v.tipo_trabajo
      FROM mat_funnel_casos_360 v
      WHERE v.orden_id IN (${ph})
      `,
      slice
    );

    for (const row of mfRows || []) {
      const oid = Number(row.orden_id);
      foundInMf.add(oid);
      const canon = classifyOrderServiceType(
        row.producto,
        row.tipo_virtual,
        srvMap,
        row.tipo_trabajo
      );
      result.set(oid, canon);
      queryCache.set(`oid_srv_${oid}`, canon, 600);
    }
  }

  const missingOids = uncached.filter((id) => !foundInMf.has(id));
  if (missingOids.length > 0 && missingOids.length <= 4000) {
    const seenWin = new Set<number>();
    for (let i = 0; i < missingOids.length; i += 1000) {
      const slice = missingOids.slice(i, i + 1000);
      const ph = slice.map(() => '?').join(',');
      try {
        const [winRows]: any = await mysqlPool.query(
          `
          SELECT
            w.OrdenId AS orden_id,
            w.Producto AS producto,
            w.TipoTraba AS tipo_trabajo,
            w.\`Sector Operativo\` AS sector_operativo,
            w.Region AS region,
            w.Provincia AS provincia
          FROM vw_winordetraba w
          WHERE w.OrdenId IN (${ph})
          `,
          slice
        );
        for (const w of winRows || []) {
          const oid = Number(w.orden_id);
          if (seenWin.has(oid)) continue;
          seenWin.add(oid);
          const canon = classifyWinLiveOrderRow(w, srvMap);
          result.set(oid, canon);
          queryCache.set(`oid_srv_${oid}`, canon, 600);
        }
      } catch {
        // Continuar si la vista externa no está disponible
      }
    }
  }

  return result;
}

// === SEGMENTO: ÍNDICE EN MEMORIA DE UNA SOLA PASADA (ELIMINA OPENJSON(@allowedOrderIdsJson)) ===
export async function fetchTelegramServiceIndex(params: {
  pool?: sql.ConnectionPool;
  schema?: CachedSchemaBundle;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  qClean: string;
  tzOffset: number;
  origen?: TelegramOriginFilter;
  forceRefresh?: boolean;
}): Promise<TelegramServiceIndexItem[]> {
  const origen = params.origen || 'ALL';
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const scopeTag = params.ignoreDates
    ? 'ALL'
    : `${params.startDate}_${params.endDate}_tz${tzOffset}`;
  const idxCacheKey = `tg_srv_idx_v2_${origen}_${scopeTag}_${params.qClean}`;

  if (!params.forceRefresh) {
    const cached = queryCache.get<TelegramServiceIndexItem[]>(idxCacheKey);
    if (cached) return cached;
    const inflight = inFlightRequests.get(idxCacheKey);
    if (inflight) return inflight as Promise<TelegramServiceIndexItem[]>;
  }

  const runPromise = (async (): Promise<TelegramServiceIndexItem[]> => {
    const [pool, schema] = await Promise.all([
      params.pool ? Promise.resolve(params.pool) : getTelegramSqlPool(),
      params.schema
        ? Promise.resolve(params.schema)
        : getUnifiedTelegramSchema(Boolean(params.forceRefresh)),
    ]);

    const scopeOnlyFilters: FilterOptions = {
      q: params.qClean,
      estado: 'TODOS',
      tipoSolicitud: 'TODOS',
      tzOffset,
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
    };

    const activeTables = resolveActiveTablesForFilters(schema, scopeOnlyFilters, origen);
    if (activeTables.length === 0) {
      queryCache.set(idxCacheKey, [], 120);
      return [];
    }

    const capUnboundedHistory = params.ignoreDates && !params.qClean;
    const branches: string[] = [];

    for (const tbl of activeTables) {
      const tblSchema = schema.schemasByTable.get(tbl);
      if (!tblSchema) continue;

      const whereSql = buildTableWhereSql(tblSchema, scopeOnlyFilters);
      const idCol = tblSchema.idColActual ? escBracket(tblSchema.idColActual) : 'CAST(0 AS BIGINT)';
      const dateColName = tblSchema.dateColActual;
      const dateColMeta = dateColName
        ? tblSchema.actualColByLower.get(dateColName.toLowerCase()) || null
        : null;
      const respCol = tblSchema.actualColByLower.get('fecha_respuesta');
      const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
      const estCol = tblSchema.actualColByLower.get('estado');
      const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');
      const autoCol = tblSchema.actualColByLower.get('autoaprobado');
      const alertaCol = tblSchema.actualColByLower.get('alerta_15min_enviada');
      const ctxCol = tblSchema.actualColByLower.get('contexto');

      const dtExpr = dateColName
        ? dateColMeta && (dateColMeta.dataType.includes('date') || dateColMeta.dataType.includes('time'))
          ? escBracket(dateColName)
          : `TRY_CAST(${escBracket(dateColName)} AS DATETIME2)`
        : `CAST(NULL AS DATETIME2)`;

      const slot15UtcExpr = dateColName
        ? `(DATEPART(HOUR, ${dtExpr}) * 60 + (DATEPART(MINUTE, ${dtExpr}) / 15) * 15)`
        : `CAST(NULL AS INT)`;

      let respSecExpr = `CAST(NULL AS BIGINT)`;
      if (dateColName && respCol) {
        const rRaw = escBracket(respCol.actualName);
        const rDt =
          respCol.dataType.includes('date') || respCol.dataType.includes('time')
            ? rRaw
            : `TRY_CAST(${rRaw} AS DATETIME2)`;
        respSecExpr = `CASE
          WHEN ${rRaw} IS NOT NULL AND ${escBracket(dateColName)} IS NOT NULL AND ${rDt} >= ${dtExpr}
           AND DATEDIFF_BIG(SECOND, ${dtExpr}, ${rDt}) <= 43200
          THEN CAST(DATEDIFF_BIG(SECOND, ${dtExpr}, ${rDt}) AS BIGINT)
          ELSE NULL
        END`;
      }

      const asesorExpr = asesorCol
        ? `CAST(${escBracket(asesorCol.actualName)} AS NVARCHAR(180))`
        : `CAST(NULL AS NVARCHAR(180))`;
      const estExpr = estCol
        ? `CAST(${escBracket(estCol.actualName)} AS NVARCHAR(60))`
        : `CAST('' AS NVARCHAR(60))`;
      const tipoExpr = tipoCol
        ? `CAST(${escBracket(tipoCol.actualName)} AS NVARCHAR(80))`
        : `CAST('-' AS NVARCHAR(80))`;
      const autoColExpr = autoCol
        ? `CASE WHEN TRY_CAST(${escBracket(autoCol.actualName)} AS BIT) = 1 THEN 1 ELSE 0 END`
        : `0`;
      const alertaColExpr = alertaCol
        ? `CASE WHEN TRY_CAST(${escBracket(alertaCol.actualName)} AS BIT) = 1 THEN 1 ELSE 0 END`
        : `0`;
      // NVARCHAR(4000) evita streaming PLP de LOB en tedious y cubre todas las claves del JSON del bot
      const ctxHeadExpr = ctxCol
        ? `CAST(SUBSTRING(${escBracket(ctxCol.actualName)}, 1, 4000) AS NVARCHAR(4000))`
        : `CAST(NULL AS NVARCHAR(4000))`;

      const topClause = capUnboundedHistory ? 'TOP (25000)' : '';
      const orderClause =
        capUnboundedHistory && tblSchema.idColActual
          ? `ORDER BY ${escBracket(tblSchema.idColActual)} DESC`
          : '';

      branches.push(`SELECT * FROM (
        SELECT ${topClause}
          '${tbl}' AS tbl_name,
          ${idCol} AS row_id,
          ${dtExpr} AS dt_val,
          ${slot15UtcExpr} AS slot_15m_utc,
          ${asesorExpr} AS asesor_raw,
          ${estExpr} AS estado_raw,
          ${tipoExpr} AS tipo_raw,
          ${autoColExpr} AS auto_col_flag,
          ${alertaColExpr} AS alerta_flag,
          ${respSecExpr} AS resp_sec,
          ${ctxHeadExpr} AS ctx_head
        FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
        ${whereSql}
        ${orderClause}
      ) AS idx_${tbl}`);
    }

    const req = pool.request();
    bindFilterInputs(req, scopeOnlyFilters);
    const res = await req.query(branches.join('\nUNION ALL\n'));
    const rawRows: any[] = res.recordset || [];

    const distinctOidSet = new Set<number>();
    interface PreParsed {
      table: TelegramTableName;
      rowId: string | number;
      dateMs: number | null;
      slot15mUtc: number | null;
      ordenId: number | null;
      parsedObj: Record<string, any> | null;
      asesorRaw: string | null;
      estadoClean: string;
      tipoClean: string;
      autoFlag: number;
      alerta15Flag: number;
      respSec: number | null;
      pinToken: string | null;
      tokenCl: string | null;
      cuadrilla: string | null;
      partner: string | null;
    }

    const preParsed: PreParsed[] = new Array(rawRows.length);

    for (let i = 0; i < rawRows.length; i++) {
      const r = rawRows[i];
      const ctxHead = r.ctx_head ? String(r.ctx_head) : '';
      let parsedObj: Record<string, any> | null = null;
      const trimmedCtx = ctxHead.trim();
      if (trimmedCtx.startsWith('{')) {
        try {
          parsedObj = JSON.parse(trimmedCtx);
        } catch {
          parsedObj = null;
        }
      }

      let ordenId: number | null = null;
      if (parsedObj) {
        const rawOid =
          parsedObj.orden_id ??
          parsedObj.ordenId ??
          parsedObj.OrdenId ??
          parsedObj.nro_orden ??
          parsedObj.orden ??
          null;
        if (rawOid !== null && rawOid !== undefined) {
          const digits = String(rawOid).replace(/\D/g, '');
          const n = digits.length >= 5 ? Number(digits) : 0;
          if (Number.isInteger(n) && n >= 10000) ordenId = n;
        }
      }
      if (ordenId === null && ctxHead) {
        ordenId = extractOrdenIdFromContextText(ctxHead);
      }
      if (ordenId !== null) {
        distinctOidSet.add(ordenId);
      }

      const rawAsesor = r.asesor_raw !== null && r.asesor_raw !== undefined
        ? String(r.asesor_raw).trim()
        : '';
      const cleanAsesor = rawAsesor && rawAsesor !== '-' ? rawAsesor : null;
      const estadoClean = String(r.estado_raw ?? '').trim().toLowerCase();
      const tipoClean = String(r.tipo_raw ?? '').trim().toLowerCase() || '-';

      let autoFlag = Number(r.auto_col_flag || 0) === 1 ? 1 : 0;
      if (autoFlag === 0) {
        if (parsedObj && parsedObj.aprobado_automaticamente === true) {
          autoFlag = 1;
        } else if (!parsedObj && ctxHead && AUTO_TRUE_REGEX.test(ctxHead)) {
          autoFlag = 1;
        }
      }

      let pinToken: string | null = null;
      let tokenCl: string | null = null;
      let cuadrilla: string | null = null;
      let partner: string | null = null;
      if (parsedObj) {
        const pt = String(parsedObj.Pin_token ?? parsedObj.pin_token ?? '').trim();
        const tc = String(parsedObj.token_cl ?? parsedObj.TOKEN_CL ?? '').trim();
        if (pt) pinToken = pt;
        if (tc) tokenCl = tc;
        const cuad = String(parsedObj.cuadrilla ?? '').trim();
        const part = String(parsedObj.partner ?? '').trim();
        if (cuad) cuadrilla = cuad;
        if (part) partner = part;
      }

      const dtMs = r.dt_val ? new Date(r.dt_val).getTime() : NaN;

      preParsed[i] = {
        table: String(r.tbl_name || 'solicitudes3').toLowerCase() as TelegramTableName,
        rowId: r.row_id,
        dateMs: Number.isNaN(dtMs) ? null : dtMs,
        slot15mUtc:
          r.slot_15m_utc !== null && r.slot_15m_utc !== undefined ? Number(r.slot_15m_utc) : null,
        ordenId,
        parsedObj,
        asesorRaw: cleanAsesor,
        estadoClean,
        tipoClean,
        autoFlag,
        alerta15Flag: Number(r.alerta_flag || 0) === 1 ? 1 : 0,
        respSec: r.resp_sec !== null && r.resp_sec !== undefined ? Number(r.resp_sec) : null,
        pinToken,
        tokenCl,
        cuadrilla,
        partner,
      };
    }

    const orderServiceMap = await resolveOrderServiceMap(Array.from(distinctOidSet));

    const items: TelegramServiceIndexItem[] = preParsed.map((p) => {
      const fromPhoenix = p.ordenId !== null ? orderServiceMap.get(p.ordenId) : undefined;
      const servicioWin =
        fromPhoenix && fromPhoenix !== 'OTROS'
          ? fromPhoenix
          : inferServiceFromContextObj(p.parsedObj);

      return {
        table: p.table,
        rowId: p.rowId,
        dateMs: p.dateMs,
        slot15mUtc: p.slot15mUtc,
        ordenId: p.ordenId,
        servicioWin,
        asesorRaw: p.asesorRaw,
        estadoClean: p.estadoClean,
        tipoClean: p.tipoClean,
        autoFlag: p.autoFlag,
        alerta15Flag: p.alerta15Flag,
        respSec: p.respSec,
        pinToken: p.pinToken,
        tokenCl: p.tokenCl,
        cuadrilla: p.cuadrilla,
        partner: p.partner,
      };
    });

    items.sort((a, b) => {
      const da = a.dateMs ?? 0;
      const db = b.dateMs ?? 0;
      if (db !== da) return db - da;
      return Number(b.rowId || 0) - Number(a.rowId || 0);
    });

    queryCache.set(idxCacheKey, items, 120);
    return items;
  })();

  inFlightRequests.set(idxCacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inFlightRequests.get(idxCacheKey) === runPromise) {
      inFlightRequests.delete(idxCacheKey);
    }
  }
}

export function matchesIndexItemFilters(
  item: TelegramServiceIndexItem,
  opts: {
    targetServices: Set<string> | null;
    estadoTarget: string | null;
    tipoTarget: string | null;
    asesor: string;
    asesorTargetLower: string | null;
    asesorRawLowerSet: Set<string>;
    resolver?: (raw: string) => { nombreCorto: string; cargo: string };
    cargoTarget: string | null;
    hora: number | null;
    intervalMinutes: number;
    onlyAuto: boolean;
    tzOffset: number;
  }
): boolean {
  if (opts.targetServices && !opts.targetServices.has(item.servicioWin)) {
    return false;
  }
  if (opts.estadoTarget && (item.estadoClean || 'sin_estado') !== opts.estadoTarget) {
    return false;
  }
  if (opts.tipoTarget && item.tipoClean !== opts.tipoTarget) {
    return false;
  }
  if (opts.onlyAuto && item.autoFlag !== 1) {
    return false;
  }
  if (opts.hora !== null) {
    if (item.slot15mUtc === null) return false;
    const shifted = (((item.slot15mUtc + opts.tzOffset * 60) % 1440) + 1440) % 1440;
    const slot = Math.floor(shifted / opts.intervalMinutes) * opts.intervalMinutes;
    if (slot !== opts.hora) return false;
  }

  const hom = item.asesorRaw && opts.resolver ? opts.resolver(item.asesorRaw) : null;

  if (opts.cargoTarget) {
    if (!item.asesorRaw || !hom || hom.cargo !== opts.cargoTarget) {
      return false;
    }
  }

  if (opts.asesor === 'SIN_ASESOR') {
    if (item.asesorRaw !== null) return false;
  } else if (opts.asesorTargetLower) {
    if (!item.asesorRaw) return false;
    const shortMatch = hom ? hom.nombreCorto.trim().toLowerCase() === opts.asesorTargetLower : false;
    if (!shortMatch && !opts.asesorRawLowerSet.has(item.asesorRaw.toLowerCase())) {
      return false;
    }
  }

  return true;
}

export function buildTableWhereSql(tblSchema: TableSchemaMap, filters: FilterOptions): string {
  const whereParts: string[] = [];

  // === SEGMENTO: CORTE DE DÍA EXACTO EN HORA PERÚ (SARGABLE SOBRE ÍNDICE UTC) ===
  if (!filters.ignoreDates && filters.startDate && filters.endDate) {
    if (tblSchema.dateColActual) {
      const dCol = escBracket(tblSchema.dateColActual);
      const dtCast =
        tblSchema.dateColDataType === 'datetime' || tblSchema.dateColDataType === 'smalldatetime'
          ? 'DATETIME'
          : 'DATETIME2';
      whereParts.push(
        `${dCol} >= DATEADD(HOUR, -@tzOffset, CAST(@startYmd AS ${dtCast})) AND ${dCol} < DATEADD(HOUR, -@tzOffset, DATEADD(DAY, 1, CAST(@endYmd AS ${dtCast})))`
      );
    }
  }

  if (filters.estado && filters.estado !== 'TODOS') {
    const estCol = tblSchema.actualColByLower.get('estado');
    if (estCol) {
      whereParts.push(`${escBracket(estCol.actualName)} = @estado`);
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (filters.tipoSolicitud && filters.tipoSolicitud !== 'TODOS') {
    const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');
    if (tipoCol) {
      const tBr = escBracket(tipoCol.actualName);
      if (filters.tipoSolicitud === '-') {
        whereParts.push(`(${tBr} IS NULL OR ${tBr} = '' OR ${tBr} = '-')`);
      } else {
        whereParts.push(`${tBr} = @tipoSolicitud`);
      }
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (filters.asesor && filters.asesor !== 'TODOS') {
    const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
    if (filters.asesor === 'SIN_ASESOR') {
      if (asesorCol) {
        const aBr = escBracket(asesorCol.actualName);
        whereParts.push(`(${aBr} IS NULL OR LTRIM(RTRIM(${aBr})) IN ('', '-'))`);
      }
    } else if (asesorCol) {
      const rawList =
        filters.asesorRawList && filters.asesorRawList.length > 0
          ? filters.asesorRawList.slice(0, 40)
          : [filters.asesor.trim()];
      const placeholders = rawList.map((_, idx) => `@asesor_${idx}`).join(', ');
      whereParts.push(
        `LTRIM(RTRIM(CAST(${escBracket(asesorCol.actualName)} AS NVARCHAR(180)))) IN (${placeholders})`
      );
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (filters.cargoFilterSpec && filters.cargoFilterSpec.mode !== 'ALL') {
    const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
    if (filters.cargoFilterSpec.mode === 'EMPTY' || !asesorCol) {
      whereParts.push('1 = 0');
    } else {
      const aBr = escBracket(asesorCol.actualName);
      const aCast = `LTRIM(RTRIM(CAST(${aBr} AS NVARCHAR(180))))`;
      const supConds: string[] = [];
      const exactList = filters.cargoFilterSpec.exactNames.slice(0, 80);
      const likeList = filters.cargoFilterSpec.handlePatterns.slice(0, 80);

      if (exactList.length > 0) {
        const ph = exactList.map((_, idx) => `@cargoExact_${idx}`).join(', ');
        supConds.push(`${aCast} IN (${ph})`);
      }
      likeList.forEach((_, idx) => {
        supConds.push(`${aCast} LIKE @cargoLike_${idx}`);
      });

      if (filters.cargoFilterSpec.mode === 'IN') {
        whereParts.push(
          supConds.length > 0 ? `(${aBr} IS NOT NULL AND (${supConds.join(' OR ')}))` : '1 = 0'
        );
      } else if (filters.cargoFilterSpec.mode === 'NOT_IN') {
        whereParts.push(
          supConds.length > 0
            ? `(${aBr} IS NOT NULL AND ${aCast} NOT IN ('', '-') AND NOT (${supConds.join(' OR ')}))`
            : `(${aBr} IS NOT NULL AND ${aCast} NOT IN ('', '-'))`
        );
      }
    }
  }

  if (filters.hora !== undefined && filters.hora !== null && Number.isInteger(filters.hora)) {
    if (tblSchema.dateColActual) {
      const dBr = escBracket(tblSchema.dateColActual);
      const shifted = `DATEADD(HOUR, @tzOffset, ${dBr})`;
      whereParts.push(
        `(DATEPART(HOUR, ${shifted}) * 60 + (DATEPART(MINUTE, ${shifted}) / @intervalMinutes) * @intervalMinutes) = @hora`
      );
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (filters.onlyAuto) {
    const autoCol = tblSchema.actualColByLower.get('autoaprobado');
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    const autoConds: string[] = [];
    if (autoCol) {
      autoConds.push(`TRY_CAST(${escBracket(autoCol.actualName)} AS BIT) = 1`);
    }
    if (ctxCol) {
      const cBr = escBracket(ctxCol.actualName);
      autoConds.push(`CHARINDEX('"aprobado_automaticamente": true', ${cBr}) > 0`);
      autoConds.push(`CHARINDEX('"aprobado_automaticamente":true', ${cBr}) > 0`);
    }
    whereParts.push(autoConds.length > 0 ? `(${autoConds.join(' OR ')})` : '1 = 0');
  }

  const qClean = cleanSearchToken(filters.q);
  if (qClean) {
    const isNumeric = /^\d+$/.test(qClean) && qClean.length <= 18;
    const searchExprs: string[] = [];

    if (isNumeric) {
      for (const intKey of ['id', 'usuario_id', 'message_id', 'grupo_id']) {
        const col = tblSchema.actualColByLower.get(intKey);
        if (col) {
          searchExprs.push(`TRY_CAST(${escBracket(col.actualName)} AS BIGINT) = @qBigInt`);
        }
      }
      const ctxCol = tblSchema.actualColByLower.get('contexto');
      if (ctxCol) {
        searchExprs.push(`CHARINDEX(@qExact, ${escBracket(ctxCol.actualName)}) > 0`);
      }
    } else {
      for (const txtKey of ['contexto', 'asesor_nombre', 'estado', 'tipo_solicitud']) {
        const col = tblSchema.actualColByLower.get(txtKey);
        if (col) {
          searchExprs.push(`CHARINDEX(@qExact, ${escBracket(col.actualName)}) > 0`);
        }
      }
    }

    if (searchExprs.length > 0) {
      whereParts.push(`(${searchExprs.join(' OR ')})`);
    }
  }

  return whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
}

function buildDataBranchSql(
  table: TelegramTableName,
  schema: CachedSchemaBundle,
  filters: FilterOptions,
  topLimit: number | null
): string {
  const tblSchema = schema.schemasByTable.get(table)!;
  const whereSql = buildTableWhereSql(tblSchema, filters);
  const selectCols: string[] = [`CAST('${table}' AS NVARCHAR(30)) AS [ORIGEN_TABLA]`];

  for (const uCol of schema.unifiedColumns) {
    const actual = tblSchema.actualColByLower.get(uCol.name.toLowerCase());
    if (actual) {
      const colBr = escBracket(actual.actualName);
      if (uCol.isMaxLob && (actual.dataType === 'nvarchar' || actual.dataType === 'varchar')) {
        selectCols.push(`CAST(${colBr} AS NVARCHAR(MAX)) AS ${escBracket(uCol.name)}`);
      } else {
        selectCols.push(`TRY_CAST(${colBr} AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
      }
    } else {
      selectCols.push(`CAST(NULL AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
    }
  }

  if (topLimit && topLimit > 0 && (tblSchema.dateColActual || tblSchema.idColActual)) {
    const orderCols: string[] = [];
    if (tblSchema.dateColActual) orderCols.push(`${escBracket(tblSchema.dateColActual)} DESC`);
    if (tblSchema.idColActual) orderCols.push(`${escBracket(tblSchema.idColActual)} DESC`);

    return `SELECT * FROM (
      SELECT TOP (${topLimit}) ${selectCols.join(', ')}
      FROM dbo.${escBracket(table)} WITH (NOLOCK)
      ${whereSql}
      ORDER BY ${orderCols.join(', ')}
    ) AS sub_${table}`;
  }

  return `SELECT ${selectCols.join(', ')} FROM dbo.${escBracket(table)} WITH (NOLOCK) ${whereSql}`;
}

// === SEGMENTO: RESUMEN DINÁMICO DE ESTADOS Y TIPOS ===
export async function getTelegramUnifiedSummary(params: {
  startDate?: string;
  endDate?: string;
  ignoreDates?: boolean;
  q?: string;
  service?: string;
  tzOffset?: number;
  forceRefresh?: boolean;
}) {
  const startDate = params.startDate || '';
  const endDate = params.endDate || '';
  const ignoreDates = Boolean(params.ignoreDates);
  const qClean = cleanSearchToken(params.q || '');
  const serviceClean = (params.service || 'Todos los servicios').trim();
  const tzOffset = Number.isInteger(params.tzOffset) ? Number(params.tzOffset) : -5;
  const hasScopeFilter =
    (!ignoreDates && Boolean(startDate && endDate)) ||
    Boolean(qClean) ||
    serviceClean !== 'Todos los servicios';

  const cacheKey = `tg_sum_v9_${ignoreDates ? 'ALL' : `${startDate}_${endDate}_tz${tzOffset}`}_${serviceClean}_${qClean}`;
  if (!params.forceRefresh) {
    const cached = queryCache.get<any>(cacheKey);
    if (cached) return cached;
    const inflight = inFlightRequests.get(cacheKey);
    if (inflight) return inflight;
  }

  const runPromise = (async () => {
    const [pool, schema] = await Promise.all([
      getTelegramSqlPool(),
      getUnifiedTelegramSchema(Boolean(params.forceRefresh)),
    ]);

    const allExistingTables = TELEGRAM_TABLES.filter(
      (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
    );
    const targetServices = parseCanonicalServicesFilter(serviceClean);
    const scopeTag = ignoreDates ? 'ALL' : `${startDate}_${endDate}_tz${tzOffset}`;
    const warmIdx = !params.forceRefresh
      ? queryCache.get<TelegramServiceIndexItem[]>(`tg_srv_idx_v2_ALL_${scopeTag}_${qClean}`)
      : undefined;

    let unifiedTotal = 0;
    const estadoMap = new Map<string, number>();
    const tipoMap = new Map<string, number>();

    if (targetServices || warmIdx) {
      const idxItems =
        warmIdx ||
        (await fetchTelegramServiceIndex({
          pool,
          schema,
          startDate,
          endDate,
          ignoreDates,
          qClean,
          tzOffset,
          origen: 'ALL',
          forceRefresh: Boolean(params.forceRefresh),
        }));

      for (const item of idxItems) {
        if (targetServices && !targetServices.has(item.servicioWin)) continue;
        const eKey = item.estadoClean || 'sin_estado';
        const tKey = item.tipoClean || '-';
        unifiedTotal += 1;
        estadoMap.set(eKey, (estadoMap.get(eKey) || 0) + 1);
        tipoMap.set(tKey, (tipoMap.get(tKey) || 0) + 1);
      }
    } else {
      const filterOpts: FilterOptions = {
        q: qClean,
        estado: 'TODOS',
        tipoSolicitud: 'TODOS',
        service: serviceClean,
        tzOffset,
        startDate,
        endDate,
        ignoreDates,
      };

      const activeTables = resolveActiveTablesForFilters(schema, filterOpts, 'ALL');
      const aggBranches: string[] = [];
      for (const tbl of activeTables) {
        const tblSchema = schema.schemasByTable.get(tbl)!;
        const whereSql = buildTableWhereSql(tblSchema, filterOpts);
        const estCol = tblSchema.actualColByLower.get('estado');
        const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');

        const estExpr = estCol
          ? `CAST(${escBracket(estCol.actualName)} AS NVARCHAR(100))`
          : `CAST('sin_estado' AS NVARCHAR(100))`;
        const tipoExpr = tipoCol
          ? `CAST(${escBracket(tipoCol.actualName)} AS NVARCHAR(100))`
          : `CAST('-' AS NVARCHAR(100))`;

        aggBranches.push(
          `SELECT ${estExpr} AS est_val, ${tipoExpr} AS tipo_val, COUNT_BIG(*) AS cnt FROM dbo.${escBracket(tbl)} WITH (NOLOCK) ${whereSql} GROUP BY ${estExpr}, ${tipoExpr}`
        );
      }

      if (aggBranches.length > 0) {
        const aggReq = pool.request();
        bindFilterInputs(aggReq, filterOpts);
        const aggRes = await aggReq.query(aggBranches.join('\nUNION ALL\n'));

        for (const r of aggRes.recordset || []) {
          const cnt = Number(r.cnt || 0);
          if (cnt <= 0) continue;
          const rawEst = String(r.est_val ?? '').trim().toLowerCase();
          const rawTipo = String(r.tipo_val ?? '').trim().toLowerCase();
          const eKey = rawEst || 'sin_estado';
          const tKey = rawTipo || '-';
          unifiedTotal += cnt;
          estadoMap.set(eKey, (estadoMap.get(eKey) || 0) + cnt);
          tipoMap.set(tKey, (tipoMap.get(tKey) || 0) + cnt);
        }
      }
    }

    const payload = {
      ok: true,
      server: process.env.TELEGRAM_SQL_SERVER || 'telegram-server-insta.database.windows.net',
      database: process.env.TELEGRAM_SQL_DATABASE || 'telegram-bot-db_Copiar',
      unifiedTotal,
      unifiedColumns: [
        { name: 'ORIGEN_TABLA', dataType: 'nvarchar' },
        ...schema.unifiedColumns.map((c) => ({ name: c.name, dataType: c.displayType })),
      ],
      tables: allExistingTables.map((tbl) => ({
        table: tbl,
        exists: true,
        total: 0,
        columnsCount: schema.schemasByTable.get(tbl)?.actualColByLower.size || 0,
      })),
      byEstado: Array.from(estadoMap.entries())
        .map(([label, total]) => ({ label, total }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 10),
      byTipoSolicitud: Array.from(tipoMap.entries())
        .map(([label, total]) => ({ label, total }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 10),
    };

    queryCache.set(cacheKey, payload, hasScopeFilter ? 90 : 180);
    return payload;
  })();

  inFlightRequests.set(cacheKey, runPromise);
  try {
    return await runPromise;
  } finally {
    if (inFlightRequests.get(cacheKey) === runPromise) {
      inFlightRequests.delete(cacheKey);
    }
  }
}

// === SEGMENTO: CONSULTA PAGINADA UNIFICADA ===
export async function queryTelegramUnifiedRows(params: {
  origen: TelegramOriginFilter;
  page: number;
  pageSize: number;
  q: string;
  estado: string;
  tipoSolicitud: string;
  service?: string;
  asesor?: string;
  asesorRawList?: string[];
  cargo?: string;
  cargoFilterSpec?: CargoFilterSqlSpec;
  homologateAsesor?: (raw: string) => string;
  homologateCargo?: (raw: string) => string;
  cacheVersion?: number;
  hora?: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset?: number;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
}) {
  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(false);

  const page = Math.max(1, params.page);
  const pageSize = Math.min(100, Math.max(10, params.pageSize));
  const offset = (page - 1) * pageSize;

  const filterOpts: FilterOptions = {
    q: params.q,
    estado: params.estado,
    tipoSolicitud: params.tipoSolicitud,
    service: params.service || 'Todos los servicios',
    asesor: params.asesor || 'TODOS',
    asesorRawList: params.asesorRawList,
    cargoFilterSpec: params.cargoFilterSpec,
    hora: params.hora ?? null,
    intervalMinutes: params.intervalMinutes ?? 60,
    onlyAuto: Boolean(params.onlyAuto),
    tzOffset: params.tzOffset ?? -5,
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates,
  };

  const targetServices = parseCanonicalServicesFilter(filterOpts.service);
  const qClean = cleanSearchToken(params.q);
  const tzOffset = filterOpts.tzOffset ?? -5;
  const intervalMinutes =
    filterOpts.intervalMinutes === 15 || filterOpts.intervalMinutes === 30
      ? filterOpts.intervalMinutes
      : 60;

  let pageRows: any[] = [];
  let total = 0;
  const rowServiceByKey = new Map<string, string>();

  if (targetServices) {
    const idxItems = await fetchTelegramServiceIndex({
      pool,
      schema,
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
      qClean,
      tzOffset,
      origen: params.origen,
      forceRefresh: false,
    });

    const estadoTarget =
      params.estado && params.estado !== 'TODOS' ? params.estado.trim().toLowerCase() : null;
    const tipoTarget =
      params.tipoSolicitud && params.tipoSolicitud !== 'TODOS'
        ? params.tipoSolicitud.trim().toLowerCase()
        : null;
    const rawCargoLow = String(params.cargo || 'TODOS').trim().toLowerCase();
    const cargoTarget =
      rawCargoLow === 'supervisor' ? 'Supervisor' : rawCargoLow === 'asesor' ? 'Asesor' : null;
    const asesorVal = params.asesor || 'TODOS';
    const asesorTargetLower =
      asesorVal !== 'TODOS' && asesorVal !== 'SIN_ASESOR'
        ? asesorVal.trim().toLowerCase()
        : null;
    const asesorRawLowerSet = new Set(
      (params.asesorRawList || []).map((x) => x.trim().toLowerCase()).filter(Boolean)
    );

    const resolverAdapter =
      params.homologateAsesor || params.homologateCargo
        ? (raw: string) => ({
            nombreCorto: params.homologateAsesor ? params.homologateAsesor(raw) : raw,
            cargo: params.homologateCargo ? params.homologateCargo(raw) : 'Asesor',
          })
        : undefined;

    const matched = idxItems.filter((item) =>
      matchesIndexItemFilters(item, {
        targetServices,
        estadoTarget,
        tipoTarget,
        asesor: asesorVal,
        asesorTargetLower,
        asesorRawLowerSet,
        resolver: resolverAdapter,
        cargoTarget,
        hora: filterOpts.hora ?? null,
        intervalMinutes,
        onlyAuto: Boolean(filterOpts.onlyAuto),
        tzOffset,
      })
    );

    total = matched.length;
    const pageSlice = matched.slice(offset, offset + pageSize);

    if (pageSlice.length > 0) {
      const idsByTable = new Map<TelegramTableName, (string | number)[]>();
      for (const item of pageSlice) {
        rowServiceByKey.set(`${item.table}:${item.rowId}`, item.servicioWin);
        const list = idsByTable.get(item.table) || [];
        list.push(item.rowId);
        idsByTable.set(item.table, list);
      }

      const pkReq = pool.request();
      const pkBranches: string[] = [];
      let paramIdx = 0;

      for (const [tbl, ids] of idsByTable.entries()) {
        const tblSchema = schema.schemasByTable.get(tbl);
        if (!tblSchema || !tblSchema.idColActual || ids.length === 0) continue;

        const idColMeta = tblSchema.actualColByLower.get(tblSchema.idColActual.toLowerCase());
        const isNumericId =
          idColMeta &&
          ['int', 'bigint', 'smallint', 'tinyint', 'numeric', 'decimal'].includes(
            idColMeta.dataType
          );

        const placeholders: string[] = [];
        for (const idVal of ids) {
          const pName = `pk_${paramIdx++}`;
          if (isNumericId) {
            pkReq.input(pName, sql.BigInt, String(idVal));
          } else {
            pkReq.input(pName, sql.NVarChar(100), String(idVal));
          }
          placeholders.push(`@${pName}`);
        }

        const selectCols: string[] = [`CAST('${tbl}' AS NVARCHAR(30)) AS [ORIGEN_TABLA]`];
        for (const uCol of schema.unifiedColumns) {
          const actual = tblSchema.actualColByLower.get(uCol.name.toLowerCase());
          if (actual) {
            const colBr = escBracket(actual.actualName);
            if (uCol.isMaxLob && (actual.dataType === 'nvarchar' || actual.dataType === 'varchar')) {
              selectCols.push(`CAST(${colBr} AS NVARCHAR(MAX)) AS ${escBracket(uCol.name)}`);
            } else {
              selectCols.push(`TRY_CAST(${colBr} AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
            }
          } else {
            selectCols.push(`CAST(NULL AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
          }
        }

        pkBranches.push(`
          SELECT ${selectCols.join(', ')}
          FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
          WHERE ${escBracket(tblSchema.idColActual)} IN (${placeholders.join(', ')})
        `);
      }

      if (pkBranches.length > 0) {
        const pkRes = await pkReq.query(pkBranches.join('\nUNION ALL\n'));
        const rowByCompositeKey = new Map<string, any>();
        for (const row of pkRes.recordset || []) {
          const tName = String(row.ORIGEN_TABLA || '').toLowerCase();
          const idVal = row[schema.primaryIdCol];
          rowByCompositeKey.set(`${tName}:${idVal}`, row);
        }

        pageRows = pageSlice
          .map((item) => rowByCompositeKey.get(`${item.table}:${item.rowId}`))
          .filter(Boolean);
      }
    }
  } else {
    const activeTables: TelegramTableName[] = resolveActiveTablesForFilters(
      schema,
      filterOpts,
      params.origen
    );

    const fetchLimit = pageSize + 1;
    const branchTopLimit = offset + fetchLimit <= 5000 ? offset + fetchLimit : null;

    const dataBranches = activeTables.map((table) =>
      buildDataBranchSql(table, schema, filterOpts, branchTopLimit)
    );

    const outerOrderCols: string[] = [];
    if (schema.primaryDateCol) outerOrderCols.push(`${escBracket(schema.primaryDateCol)} DESC`);
    outerOrderCols.push(`${escBracket(schema.primaryIdCol)} DESC`);

    const rowsReq = pool.request();
    bindFilterInputs(rowsReq, filterOpts);
    rowsReq.input('offset', sql.Int, offset);
    rowsReq.input('fetchLimit', sql.Int, fetchLimit);

    const rowsRes = await rowsReq.query(`
      WITH unified AS (
        ${dataBranches.join('\nUNION ALL\n')}
      )
      SELECT *
      FROM unified
      ORDER BY ${outerOrderCols.join(', ')}
      OFFSET @offset ROWS FETCH NEXT @fetchLimit ROWS ONLY
    `);

    const fetchedRows: any[] = rowsRes.recordset || [];
    const hasMorePages = fetchedRows.length > pageSize;
    pageRows = hasMorePages ? fetchedRows.slice(0, pageSize) : fetchedRows;

    if (!hasMorePages && (page === 1 || pageRows.length > 0)) {
      total = offset + pageRows.length;
    } else {
      const cntKey = `tg_cnt_v9_h${params.cacheVersion || 1}_${params.origen}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${qClean}_${params.estado}_${params.tipoSolicitud}_${filterOpts.asesor}_${params.cargo || 'TODOS'}_${filterOpts.hora}_${filterOpts.intervalMinutes}_${filterOpts.onlyAuto}_${filterOpts.tzOffset}`;
      const cachedTotal = queryCache.get<number>(cntKey);

      if (typeof cachedTotal === 'number') {
        total = cachedTotal;
      } else {
        const subCounts = activeTables.map((tbl) => {
          const tblSchema = schema.schemasByTable.get(tbl)!;
          const whereSql = buildTableWhereSql(tblSchema, filterOpts);
          return `(SELECT COUNT_BIG(*) FROM dbo.${escBracket(tbl)} WITH (NOLOCK) ${whereSql})`;
        });

        const cntReq = pool.request();
        bindFilterInputs(cntReq, filterOpts);
        const cntRes = await cntReq.query(`SELECT (${subCounts.join(' + ')}) AS total`);
        total = Number(cntRes.recordset?.[0]?.total || 0);
        queryCache.set(cntKey, total, 60);
      }
    }

    // Hidratar SERVICIO_WIN en las 50 filas de la página actual desde BD_Phoenix (~5ms)
    const ctxColName =
      schema.unifiedColumns.find((c) => c.name.toLowerCase() === 'contexto')?.name || null;
    if (ctxColName && pageRows.length > 0) {
      const pageOids: number[] = [];
      const rowParsed = pageRows.map((r) => {
        const rawCtx = String(r[ctxColName] ?? '').trim();
        let obj: Record<string, any> | null = null;
        if (rawCtx.startsWith('{')) {
          try {
            obj = JSON.parse(rawCtx);
          } catch {
            obj = null;
          }
        }
        const oid = extractOrdenIdFromContextText(rawCtx);
        if (oid !== null) pageOids.push(oid);
        return { oid, obj };
      });

      const srvByOid = await resolveOrderServiceMap(Array.from(new Set(pageOids)));
      pageRows.forEach((r, idx) => {
        const { oid, obj } = rowParsed[idx];
        const fromPhoenix = oid !== null ? srvByOid.get(oid) : undefined;
        const srv =
          fromPhoenix && fromPhoenix !== 'OTROS' ? fromPhoenix : inferServiceFromContextObj(obj);
        const tName = String(r.ORIGEN_TABLA || '').toLowerCase();
        const idVal = r[schema.primaryIdCol];
        rowServiceByKey.set(`${tName}:${idVal}`, srv);
      });
    }
  }

  const asesorColName =
    schema.unifiedColumns.find((c) => c.name.toLowerCase() === 'asesor_nombre')?.name || null;

  const outColumns: { name: string; dataType: string }[] = [
    { name: 'ORIGEN_TABLA', dataType: 'nvarchar' },
    { name: 'SERVICIO_WIN', dataType: 'nvarchar' },
  ];
  for (const c of schema.unifiedColumns) {
    if (asesorColName && c.name === asesorColName && params.homologateAsesor) {
      outColumns.push({ name: 'ASESOR_HOMOLOGADO', dataType: 'nvarchar' });
      if (params.homologateCargo) {
        outColumns.push({ name: 'CARGO_HOMOLOGADO', dataType: 'nvarchar' });
      }
    }
    outColumns.push({ name: c.name, dataType: c.displayType });
  }

  const enrichedRows = pageRows.map((r) => {
    const tName = String(r.ORIGEN_TABLA || '').toLowerCase();
    const idVal = r[schema.primaryIdCol];
    const srv = rowServiceByKey.get(`${tName}:${idVal}`) || '-';
    const rawVal = asesorColName ? String(r[asesorColName] ?? '') : '';

    return {
      ...r,
      SERVICIO_WIN: srv,
      ...(asesorColName && params.homologateAsesor
        ? {
            ASESOR_HOMOLOGADO: params.homologateAsesor(rawVal),
            ...(params.homologateCargo ? { CARGO_HOMOLOGADO: params.homologateCargo(rawVal) } : {}),
          }
        : {}),
    };
  });

  return {
    ok: true,
    origen: params.origen,
    columns: outColumns,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    rows: enrichedRows,
  };
}

// === SEGMENTO: HISTORIAL DE SOLICITUDES TELEGRAM ASOCIADAS A UN ORDEN_ID ===
export async function queryTelegramRequestsByOrderId(ordenId: number) {
  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(false);
  const needle = String(ordenId);

  const activeTables = TELEGRAM_TABLES.filter(
    (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
  );

  const branches: string[] = [];

  for (const table of activeTables) {
    const tblSchema = schema.schemasByTable.get(table)!;
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    if (!ctxCol) continue;

    const selectCols: string[] = [`CAST('${table}' AS NVARCHAR(30)) AS [ORIGEN_TABLA]`];
    for (const uCol of schema.unifiedColumns) {
      const actual = tblSchema.actualColByLower.get(uCol.name.toLowerCase());
      if (actual) {
        const colBr = escBracket(actual.actualName);
        if (uCol.isMaxLob && (actual.dataType === 'nvarchar' || actual.dataType === 'varchar')) {
          selectCols.push(`CAST(${colBr} AS NVARCHAR(MAX)) AS ${escBracket(uCol.name)}`);
        } else {
          selectCols.push(`TRY_CAST(${colBr} AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
        }
      } else {
        selectCols.push(`CAST(NULL AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
      }
    }

    const orderCols: string[] = [];
    if (tblSchema.dateColActual) orderCols.push(`${escBracket(tblSchema.dateColActual)} DESC`);
    if (tblSchema.idColActual) orderCols.push(`${escBracket(tblSchema.idColActual)} DESC`);

    branches.push(`SELECT * FROM (
      SELECT TOP (25) ${selectCols.join(', ')}
      FROM dbo.${escBracket(table)} WITH (NOLOCK)
      WHERE CHARINDEX(@needle, ${escBracket(ctxCol.actualName)}) > 0
      ${orderCols.length > 0 ? `ORDER BY ${orderCols.join(', ')}` : ''}
    ) AS sub_ord_${table}`);
  }

  if (branches.length === 0) {
    return { ok: true, ordenId, rows: [] };
  }

  const outerOrder: string[] = [];
  if (schema.primaryDateCol) outerOrder.push(`${escBracket(schema.primaryDateCol)} DESC`);
  outerOrder.push(`${escBracket(schema.primaryIdCol)} DESC`);

  const req = pool.request();
  req.input('needle', sql.NVarChar(32), needle);

  const res = await req.query(`
    SELECT TOP (40) *
    FROM (${branches.join('\nUNION ALL\n')}) AS u_ord
    ORDER BY ${outerOrder.join(', ')}
  `);

  const exactRows = (res.recordset || []).filter((r: any) => {
    const rawCtx = String(r.CONTEXTO ?? r.contexto ?? '');
    if (!rawCtx.includes(needle)) return false;
    try {
      const parsed = JSON.parse(rawCtx);
      const idVal = String(
        parsed?.orden_id ?? parsed?.ordenId ?? parsed?.OrdenId ?? parsed?.orden ?? ''
      ).trim();
      return idVal === needle;
    } catch {
      return true;
    }
  });

  return {
    ok: true,
    ordenId,
    rows: exactRows,
  };
}