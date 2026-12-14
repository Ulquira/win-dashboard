import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { inFlightRequests, queryCache } from '../config/cache';
import { SERVICIOS_PERMITIDOS, homologarTipoServicio } from '../domain/index';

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

// === SEGMENTO: SEGMENTACIÓN SQL POR SERVICIO (TRABAJO + COORDENADAS / DISTRITO LIMA-PROV) ===
function buildServiceWhereClause(tblSchema: TableSchemaMap, rawService?: string): string | null {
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

  const ctxCol = tblSchema.actualColByLower.get('contexto');
  if (!ctxCol) return '1 = 0';

  const cBr = escBracket(ctxCol.actualName);
  const trabExpr = `UPPER(COALESCE(JSON_VALUE(${cBr}, '$.trabajo'), JSON_VALUE(${cBr}, '$.tipo_trabajo'), ''))`;
  const distExpr = `UPPER(COALESCE(JSON_VALUE(${cBr}, '$.distrito'), JSON_VALUE(${cBr}, '$.provincia'), ''))`;
  const latExpr = `TRY_CAST(JSON_VALUE(${cBr}, '$.lat_pedido') AS FLOAT)`;
  const lonExpr = `TRY_CAST(JSON_VALUE(${cBr}, '$.lon_pedido') AS FLOAT)`;

  const isLimaSql = `(
    ${trabExpr} NOT LIKE '%PROV%' AND ${trabExpr} NOT LIKE '%PRV%'
    AND (
      ${trabExpr} LIKE '%LIMA%'
      OR (${latExpr} BETWEEN -12.55 AND -11.52 AND ${lonExpr} BETWEEN -77.25 AND -76.60)
      OR (
        ${latExpr} IS NULL AND (
          ${distExpr} LIKE '%LIMA%' OR ${distExpr} LIKE '%CALLAO%' OR ${distExpr} LIKE '%LURIGANCHO%'
          OR ${distExpr} LIKE '%PORRES%' OR ${distExpr} LIKE '%COMAS%' OR ${distExpr} LIKE '%ATE%'
          OR ${distExpr} LIKE '%SALVADOR%' OR ${distExpr} LIKE '%TRIUNFO%' OR ${distExpr} LIKE '%MIRAFLORES%'
          OR ${distExpr} LIKE '%OLIVOS%' OR ${distExpr} LIKE '%SURCO%' OR ${distExpr} LIKE '%CHORRILLOS%'
          OR ${distExpr} LIKE '%VENTANILLA%' OR ${distExpr} LIKE '%PIEDRA%' OR ${distExpr} LIKE '%CARABAYLLO%'
          OR ${distExpr} LIKE '%INDEPENDENCIA%' OR ${distExpr} LIKE '%AGUSTINO%' OR ${distExpr} LIKE '%ANITA%'
          OR ${distExpr} LIKE '%MOLINA%' OR ${distExpr} LIKE '%ISIDRO%' OR ${distExpr} LIKE '%BORJA%'
          OR ${distExpr} LIKE '%SURQUILLO%' OR ${distExpr} LIKE '%BARRANCO%' OR ${distExpr} LIKE '%LINCE%'
          OR ${distExpr} LIKE '%MAGDALENA%' OR ${distExpr} LIKE '%MIGUEL%' OR ${distExpr} LIKE '%RIMAC%'
          OR ${distExpr} LIKE '%VICTORIA%' OR ${distExpr} LIKE '%LURIN%' OR ${distExpr} LIKE '%PACHACAMAC%'
        )
      )
    )
  )`;

  const virtualSrvSql = `CASE
    WHEN ISJSON(${cBr}) <> 1 THEN 'OTROS'
    WHEN ${trabExpr} LIKE '%GARANTI%' THEN 'GARANTIA'
    WHEN ${trabExpr} LIKE '%REITERAD%' THEN 'REITERADA'
    WHEN ${trabExpr} LIKE '%POST%' OR ${trabExpr} LIKE '%TRASLAD%' OR ${trabExpr} LIKE '%MIGRAC%' OR ${trabExpr} LIKE '%MESH%' THEN 'POSTVENTA'
    WHEN ${trabExpr} LIKE '%AVER%' OR ${trabExpr} LIKE '%VISITA%' THEN
      CASE WHEN ${isLimaSql} THEN 'AVER - LIMA' ELSE 'AVER - PROV' END
    ELSE
      CASE WHEN ${isLimaSql} THEN 'INSTA - LIMA' ELSE 'INSTA - PROV' END
  END`;

  const allowedListSql = canonical.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ');
  return `(ISJSON(${cBr}) = 1 AND (${virtualSrvSql}) IN (${allowedListSql}))`;
}

export function buildTableWhereSql(tblSchema: TableSchemaMap, filters: FilterOptions): string {
  const whereParts: string[] = [];

  const serviceClause = buildServiceWhereClause(tblSchema, filters.service);
  if (serviceClause) {
    whereParts.push(serviceClause);
  }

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

  const cacheKey = `tg_sum_v7_${ignoreDates ? 'ALL' : `${startDate}_${endDate}_tz${tzOffset}`}_${serviceClean}_${qClean}`;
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

    const allExistingTables = TELEGRAM_TABLES.filter(
      (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
    );
    const activeTables = resolveActiveTablesForFilters(schema, filterOpts, 'ALL');

    let unifiedTotal = 0;
    const estadoMap = new Map<string, number>();
    const tipoMap = new Map<string, number>();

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
  const pageRows = hasMorePages ? fetchedRows.slice(0, pageSize) : fetchedRows;

  let total = 0;
  if (!hasMorePages && (page === 1 || pageRows.length > 0)) {
    total = offset + pageRows.length;
  } else {
    const cntKey = `tg_cnt_v8_h${params.cacheVersion || 1}_${params.origen}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${filterOpts.service}_${cleanSearchToken(params.q)}_${params.estado}_${params.tipoSolicitud}_${filterOpts.asesor}_${params.cargo || 'TODOS'}_${filterOpts.hora}_${filterOpts.intervalMinutes}_${filterOpts.onlyAuto}_${filterOpts.tzOffset}`;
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

  const asesorColName =
    schema.unifiedColumns.find((c) => c.name.toLowerCase() === 'asesor_nombre')?.name || null;

  const outColumns: { name: string; dataType: string }[] = [
    { name: 'ORIGEN_TABLA', dataType: 'nvarchar' },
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

  const enrichedRows =
    asesorColName && params.homologateAsesor
      ? pageRows.map((r) => {
          const rawVal = String(r[asesorColName] ?? '');
          return {
            ...r,
            ASESOR_HOMOLOGADO: params.homologateAsesor!(rawVal),
            ...(params.homologateCargo ? { CARGO_HOMOLOGADO: params.homologateCargo(rawVal) } : {}),
          };
        })
      : pageRows;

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