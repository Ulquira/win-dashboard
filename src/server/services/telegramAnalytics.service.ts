import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { inFlightRequests, queryCache } from '../config/cache';
import {
  TELEGRAM_TABLES,
  bindFilterInputs,
  buildTableWhereSql,
  cleanSearchToken,
  escBracket,
  fetchTelegramServiceIndex,
  getUnifiedTelegramSchema,
  matchesIndexItemFilters,
  parseCanonicalServicesFilter,
  resolveActiveTablesForFilters,
  type ActualColumnInfo,
  type CachedSchemaBundle,
  type CargoFilterSqlSpec,
  type FilterOptions,
  type TelegramServiceIndexItem,
  type TelegramTableName,
} from './telegramUnified.service';
import {
  getHomologacionCacheVersion,
  getHomologacionResolver,
  type HomologacionCargo,
} from './telegramHomologacion.service';

// === SEGMENTO: FORMATO DINÁMICO DE TRAMOS (60M / 30M / 15M) ===
export type TelegramIntervalMinutes = 60 | 30 | 15;

export interface BaseCubeRow {
  slot_15m_utc: number | null;
  asesor_raw: string | null;
  estado_clean: string;
  tipo_clean: string;
  auto_flag: number;
  total_rows: number;
  con_respuesta: number;
  sum_resp_sec: number;
  min_resp_sec: number | null;
  max_resp_sec: number | null;
  dentro_5m: number;
  alertas_15m: number;
}

interface BaseCubeBundle {
  rows: BaseCubeRow[];
  summary: {
    ok: true;
    server: string;
    database: string;
    unifiedTotal: number;
    unifiedColumns: { name: string; dataType: string }[];
    tables: {
      table: TelegramTableName;
      exists: boolean;
      total: number;
      columnsCount: number;
    }[];
    byEstado: { label: string; total: number }[];
    byTipoSolicitud: { label: string; total: number }[];
  };
}

export function normalizeIntervalMinutes(raw?: number): TelegramIntervalMinutes {
  if (raw === 15 || raw === 30) return raw;
  return 60;
}

export function shiftUtcSlot15m(slot15Utc: number | null, tzOffsetHours: number): number | null {
  if (slot15Utc === null || slot15Utc < 0 || slot15Utc > 1439) return null;
  const shifted = (slot15Utc + tzOffsetHours * 60) % 1440;
  return shifted < 0 ? shifted + 1440 : shifted;
}

function formatSlotRangeLabel(slotMin: number, intervalMinutes: TelegramIntervalMinutes): string {
  const startH = String(Math.floor(slotMin / 60)).padStart(2, '0');
  const startM = String(slotMin % 60).padStart(2, '0');
  const endTotal = Math.min(1439, slotMin + intervalMinutes - 1);
  const endH = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const endM = String(endTotal % 60).padStart(2, '0');
  return `${startH}:${startM} - ${endH}:${endM}`;
}

function formatSlotShortLabel(slotMin: number, intervalMinutes: TelegramIntervalMinutes): string {
  const hh = String(Math.floor(slotMin / 60)).padStart(2, '0');
  if (intervalMinutes === 60) return `${hh}h`;
  const mm = String(slotMin % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

async function runSingleFlightCached<T>(
  key: string,
  ttlSeconds: number,
  forceRefresh: boolean,
  computeFn: () => Promise<T>
): Promise<T> {
  if (!forceRefresh) {
    const cached = queryCache.get<T>(key);
    if (cached !== undefined) return cached;
  }

  const inFlight = inFlightRequests.get(key);
  if (inFlight && !forceRefresh) {
    return inFlight as Promise<T>;
  }

  const promise = computeFn()
    .then((res) => {
      queryCache.set(key, res, ttlSeconds);
      return res;
    })
    .finally(() => {
      if (inFlightRequests.get(key) === promise) {
        inFlightRequests.delete(key);
      }
    });

  inFlightRequests.set(key, promise);
  return promise;
}

function isNativeDateTimeType(col?: ActualColumnInfo | null): boolean {
  if (!col) return false;
  const dt = col.dataType.toLowerCase();
  return dt.includes('date') || dt.includes('time');
}

function isNativeNumericFlagType(col?: ActualColumnInfo | null): boolean {
  if (!col) return false;
  const dt = col.dataType.toLowerCase();
  return dt === 'bit' || dt === 'tinyint' || dt === 'smallint' || dt === 'int' || dt === 'bigint';
}

function isLobStringCol(col?: ActualColumnInfo | null): boolean {
  if (!col) return false;
  return col.maxLen === -1 || col.dataType === 'text' || col.dataType === 'ntext';
}

// === SEGMENTO: ESCANEO SQL ÚNICO CON PODA DE TABLAS Y VERDADERO GUARD DE LOB ===
export function buildBaseCubeUnionSql(
  activeTables: TelegramTableName[],
  schema: CachedSchemaBundle,
  baseFilters: FilterOptions
): string {
  const branches: string[] = [];

  for (const tbl of activeTables) {
    const tblSchema = schema.schemasByTable.get(tbl)!;
    const whereSql = buildTableWhereSql(tblSchema, baseFilters);

    const dateColName = tblSchema.dateColActual;
    const dateColMeta = dateColName
      ? tblSchema.actualColByLower.get(dateColName.toLowerCase()) || null
      : null;
    const respCol = tblSchema.actualColByLower.get('fecha_respuesta');
    const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
    const estCol = tblSchema.actualColByLower.get('estado');
    const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');
    const autoCol = tblSchema.actualColByLower.get('autoaprobado');
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    const alertaCol = tblSchema.actualColByLower.get('alerta_15min_enviada');

    let slot15UtcExpr = `CAST(NULL AS INT)`;
    if (dateColName) {
      const dBr = escBracket(dateColName);
      const dtExpr = isNativeDateTimeType(dateColMeta) ? dBr : `TRY_CAST(${dBr} AS DATETIME2)`;
      slot15UtcExpr = `(DATEPART(HOUR, ${dtExpr}) * 60 + (DATEPART(MINUTE, ${dtExpr}) / 15) * 15)`;
    }

    const asesorExpr = asesorCol
      ? `CAST(${escBracket(asesorCol.actualName)} AS NVARCHAR(180))`
      : `CAST(NULL AS NVARCHAR(180))`;

    const estadoExpr = estCol
      ? `CAST(${escBracket(estCol.actualName)} AS NVARCHAR(60))`
      : `CAST('' AS NVARCHAR(60))`;

    const tipoExpr = tipoCol
      ? `CAST(${escBracket(tipoCol.actualName)} AS NVARCHAR(80))`
      : `CAST('-' AS NVARCHAR(80))`;

    const autoBranches: string[] = [];
    if (autoCol) {
      const aBr = escBracket(autoCol.actualName);
      const bitCond = isNativeNumericFlagType(autoCol)
        ? `${aBr} = 1`
        : `TRY_CAST(${aBr} AS BIT) = 1`;
      autoBranches.push(`WHEN ${bitCond} THEN 1`);
    }

    if (ctxCol) {
      const cBr = escBracket(ctxCol.actualName);
      if (estCol) {
        const eBr = escBracket(estCol.actualName);
        autoBranches.push(
          `WHEN ${eBr} IS NULL OR NOT (${eBr} LIKE 'aprobad%' OR ${eBr} LIKE 'finaliz%') THEN 0`
        );
      }
      if (asesorCol && !isLobStringCol(asesorCol)) {
        const asBr = escBracket(asesorCol.actualName);
        autoBranches.push(
          `WHEN ${asBr} IS NOT NULL AND CHARINDEX('@', ${asBr}) > 0 THEN 0`
        );
      }
      autoBranches.push(`WHEN CHARINDEX('aprobado_automaticamente', ${cBr}) = 0 THEN 0`);
      autoBranches.push(
        `WHEN CHARINDEX('"aprobado_automaticamente": true', ${cBr}) > 0 OR CHARINDEX('"aprobado_automaticamente":true', ${cBr}) > 0 THEN 1`
      );
    }

    const autoExpr =
      autoBranches.length > 0 ? `CASE ${autoBranches.join(' ')} ELSE 0 END` : `0`;

    let alertaExpr = `0`;
    if (alertaCol) {
      const alBr = escBracket(alertaCol.actualName);
      alertaExpr = isNativeNumericFlagType(alertaCol)
        ? `CASE WHEN ${alBr} = 1 THEN 1 ELSE 0 END`
        : `CASE WHEN TRY_CAST(${alBr} AS BIT) = 1 THEN 1 ELSE 0 END`;
    }

    let respSecExpr = `CAST(NULL AS BIGINT)`;
    if (dateColName && respCol) {
      const cRaw = escBracket(dateColName);
      const rRaw = escBracket(respCol.actualName);
      const cDt = isNativeDateTimeType(dateColMeta) ? cRaw : `TRY_CAST(${cRaw} AS DATETIME2)`;
      const rDt = isNativeDateTimeType(respCol) ? rRaw : `TRY_CAST(${rRaw} AS DATETIME2)`;
      respSecExpr = `CASE
        WHEN ${rRaw} IS NOT NULL
         AND ${cRaw} IS NOT NULL
         AND ${rDt} >= ${cDt}
         AND DATEDIFF_BIG(SECOND, ${cDt}, ${rDt}) <= 43200
        THEN CAST(DATEDIFF_BIG(SECOND, ${cDt}, ${rDt}) AS BIGINT)
        ELSE NULL
      END`;
    }

    const hasAsesorExpr = asesorCol
      ? `CASE WHEN ${escBracket(asesorCol.actualName)} IS NOT NULL AND ${escBracket(asesorCol.actualName)} NOT IN ('', '-') THEN 1 ELSE 0 END`
      : `0`;

    branches.push(`
      SELECT
        ${slot15UtcExpr} AS slot_15m_utc,
        ${asesorExpr} AS asesor_raw,
        ${estadoExpr} AS estado_raw,
        ${tipoExpr} AS tipo_raw,
        ${autoExpr} AS auto_flag,
        ${hasAsesorExpr} AS has_asesor,
        ${alertaExpr} AS alerta15_flag,
        ${respSecExpr} AS resp_sec
      FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

async function fetchBaseTelegramCube(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  qClean: string;
  serviceClean: string;
  tzOffset: number;
  forceRefresh: boolean;
}): Promise<BaseCubeBundle> {
  const scopeTag = params.ignoreDates
    ? 'ALL'
    : `${params.startDate}_${params.endDate}_tz${params.tzOffset}`;
  const targetServices = parseCanonicalServicesFilter(params.serviceClean);
  const srvCacheTag = targetServices ? Array.from(targetServices).sort().join(',') : 'ALL_SRV';
  const cubeKey = `tg_base_cube_v6_${scopeTag}_${srvCacheTag}_${params.qClean}`;

  return runSingleFlightCached(cubeKey, 90, params.forceRefresh, async () => {
    const [pool, schema] = await Promise.all([
      getTelegramSqlPool(),
      getUnifiedTelegramSchema(false),
    ]);

    const allExistingTables = TELEGRAM_TABLES.filter(
      (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
    );

    const warmIdx = !params.forceRefresh
      ? queryCache.get<TelegramServiceIndexItem[]>(`tg_srv_idx_v2_ALL_${scopeTag}_${params.qClean}`)
      : undefined;

    const rows: BaseCubeRow[] = [];
    let unifiedTotal = 0;
    const estadoMap = new Map<string, number>();
    const tipoMap = new Map<string, number>();

    if (targetServices || warmIdx) {
      const idxItems =
        warmIdx ||
        (await fetchTelegramServiceIndex({
          pool,
          schema,
          startDate: params.startDate,
          endDate: params.endDate,
          ignoreDates: params.ignoreDates,
          qClean: params.qClean,
          tzOffset: params.tzOffset,
          origen: 'ALL',
          forceRefresh: params.forceRefresh,
        }));

      const bucketMap = new Map<string, BaseCubeRow>();
      for (const item of idxItems) {
        if (targetServices && !targetServices.has(item.servicioWin)) continue;

        const estadoClean = item.estadoClean;
        const tipoClean = item.tipoClean || '-';
        unifiedTotal += 1;
        const estSummaryKey = estadoClean || 'sin_estado';
        estadoMap.set(estSummaryKey, (estadoMap.get(estSummaryKey) || 0) + 1);
        tipoMap.set(tipoClean, (tipoMap.get(tipoClean) || 0) + 1);

        const bKey = `${item.slot15mUtc ?? 'N'}|${item.asesorRaw ?? ''}|${estadoClean}|${tipoClean}|${item.autoFlag}`;
        let bucket = bucketMap.get(bKey);
        if (!bucket) {
          bucket = {
            slot_15m_utc: item.slot15mUtc,
            asesor_raw: item.asesorRaw,
            estado_clean: estadoClean,
            tipo_clean: tipoClean,
            auto_flag: item.autoFlag,
            total_rows: 0,
            con_respuesta: 0,
            sum_resp_sec: 0,
            min_resp_sec: null,
            max_resp_sec: null,
            dentro_5m: 0,
            alertas_15m: 0,
          };
          bucketMap.set(bKey, bucket);
        }

        bucket.total_rows += 1;
        if (item.respSec !== null) {
          bucket.con_respuesta += 1;
          bucket.sum_resp_sec += item.respSec;
          bucket.min_resp_sec =
            bucket.min_resp_sec === null
              ? item.respSec
              : Math.min(bucket.min_resp_sec, item.respSec);
          bucket.max_resp_sec =
            bucket.max_resp_sec === null
              ? item.respSec
              : Math.max(bucket.max_resp_sec, item.respSec);
          if (item.respSec <= 300) bucket.dentro_5m += 1;
        }
        if ((item.asesorRaw !== null && item.respSec !== null && item.respSec > 900) || item.alerta15Flag === 1) {
          bucket.alertas_15m += 1;
        }
      }

      rows.push(...bucketMap.values());
    } else {
      const baseFilters: FilterOptions = {
        q: params.qClean,
        estado: 'TODOS',
        tipoSolicitud: 'TODOS',
        service: params.serviceClean,
        asesor: 'TODOS',
        asesorRawList: undefined,
        hora: null,
        intervalMinutes: 15,
        onlyAuto: false,
        tzOffset: params.tzOffset,
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
      };

      const activeTables = resolveActiveTablesForFilters(schema, baseFilters, 'ALL');

      if (activeTables.length > 0) {
        const unionSql = buildBaseCubeUnionSql(activeTables, schema, baseFilters);
        const req = pool.request();
        bindFilterInputs(req, baseFilters);
        const res = await req.query(`
          SELECT
            slot_15m_utc,
            asesor_raw,
            estado_raw,
            tipo_raw,
            auto_flag,
            COUNT_BIG(*) AS total_rows,
            COUNT_BIG(resp_sec) AS con_respuesta,
            SUM(COALESCE(resp_sec, 0)) AS sum_resp_sec,
            MIN(resp_sec) AS min_resp_sec,
            MAX(resp_sec) AS max_resp_sec,
            SUM(CASE WHEN resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
            SUM(CASE WHEN (has_asesor = 1 AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS alertas_15m
          FROM (${unionSql}) AS b
          GROUP BY
            slot_15m_utc,
            asesor_raw,
            estado_raw,
            tipo_raw,
            auto_flag
        `);

        for (const r of res.recordset || []) {
          const totalRows = Number(r.total_rows || 0);
          if (totalRows <= 0) continue;

          const rawAsesor =
            r.asesor_raw !== null && r.asesor_raw !== undefined
              ? String(r.asesor_raw).trim()
              : '';
          const cleanAsesor = rawAsesor && rawAsesor !== '-' ? rawAsesor : null;

          const estadoClean = String(r.estado_raw ?? '').trim().toLowerCase();
          const tipoClean = String(r.tipo_raw ?? '').trim().toLowerCase() || '-';

          unifiedTotal += totalRows;
          const estSummaryKey = estadoClean || 'sin_estado';
          estadoMap.set(estSummaryKey, (estadoMap.get(estSummaryKey) || 0) + totalRows);
          tipoMap.set(tipoClean, (tipoMap.get(tipoClean) || 0) + totalRows);

          rows.push({
            slot_15m_utc:
              r.slot_15m_utc !== null && r.slot_15m_utc !== undefined
                ? Number(r.slot_15m_utc)
                : null,
            asesor_raw: cleanAsesor,
            estado_clean: estadoClean,
            tipo_clean: tipoClean,
            auto_flag: Number(r.auto_flag || 0),
            total_rows: totalRows,
            con_respuesta: Number(r.con_respuesta || 0),
            sum_resp_sec: Number(r.sum_resp_sec || 0),
            min_resp_sec:
              r.min_resp_sec !== null && r.min_resp_sec !== undefined
                ? Number(r.min_resp_sec)
                : null,
            max_resp_sec:
              r.max_resp_sec !== null && r.max_resp_sec !== undefined
                ? Number(r.max_resp_sec)
                : null,
            dentro_5m: Number(r.dentro_5m || 0),
            alertas_15m: Number(r.alertas_15m || 0),
          });
        }
      }
    }

    const summary = {
      ok: true as const,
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

    const sumCacheKey = `tg_sum_v9_${scopeTag}_${params.serviceClean}_${params.qClean}`;
    const hasScopeFilter =
      (!params.ignoreDates && Boolean(params.startDate && params.endDate)) ||
      Boolean(params.qClean) ||
      Boolean(targetServices);
    queryCache.set(sumCacheKey, summary, hasScopeFilter ? 90 : 180);

    return { rows, summary };
  });
}

// === SEGMENTO: CÁLCULO REACTIVO EN MEMORIA CON FILTRO DE CARGO (0MS SQL) ===
export async function getTelegramAnalytics(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  service?: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  asesorRawList?: string[];
  cargo?: string;
  hora: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset: number;
  forceRefresh?: boolean;
}) {
  const qClean = cleanSearchToken(params.q);
  const serviceClean = (params.service || 'Todos los servicios').trim();
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const intervalMinutes = normalizeIntervalMinutes(params.intervalMinutes);
  const onlyAuto = Boolean(params.onlyAuto);
  const forceRefresh = Boolean(params.forceRefresh);
  const hVer = getHomologacionCacheVersion();

  const rawCargoLow = String(params.cargo || 'TODOS').trim().toLowerCase();
  const cargoTarget: HomologacionCargo | null =
    rawCargoLow === 'supervisor'
      ? 'Supervisor'
      : rawCargoLow === 'asesor'
        ? 'Asesor'
        : null;
  const cargoCacheTag = cargoTarget || 'TODOS';

  const outCacheKey = `tg_analytics_v13_h${hVer}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${serviceClean}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${cargoCacheTag}_${params.hora}_${intervalMinutes}_${onlyAuto}_${tzOffset}`;
  if (!forceRefresh) {
    const cached = queryCache.get<any>(outCacheKey);
    if (cached) return cached;
  }

  const [cube, resolver] = await Promise.all([
    fetchBaseTelegramCube({
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
      qClean,
      serviceClean,
      tzOffset,
      forceRefresh,
    }),
    getHomologacionResolver(false),
  ]);

  const estadoTarget =
    params.estado && params.estado !== 'TODOS' ? params.estado.trim().toLowerCase() : null;
  const tipoTarget =
    params.tipoSolicitud && params.tipoSolicitud !== 'TODOS'
      ? params.tipoSolicitud.trim().toLowerCase()
      : null;

  const asesorTargetLower =
    params.asesor && params.asesor !== 'TODOS' && params.asesor !== 'SIN_ASESOR'
      ? params.asesor.trim().toLowerCase()
      : null;
  const asesorRawLowerSet = new Set(
    (params.asesorRawList || []).map((x) => x.trim().toLowerCase()).filter(Boolean)
  );

  let totalSol = 0;
  let atendidasGlobal = 0;
  let totalAuto = 0;
  let sinAsesorGlobal = 0;
  let conRespGlobal = 0;
  let sumRespGlobal = 0;
  let dentro5mGlobal = 0;
  let alertas15mGlobal = 0;
  const activeHomologatedSet = new Set<string>();

  let asesoresCasosCount = 0;
  let supervisoresCasosCount = 0;
  const asesoresPersonasSet = new Set<string>();
  const supervisoresPersonasSet = new Set<string>();

  interface AsesorAcc {
    nombreCorto: string;
    cargo: HomologacionCargo;
    aliases: Set<string>;
    allHomologado: boolean;
    totalCasos: number;
    aprobados: number;
    pendientes: number;
    conRespuesta: number;
    sumRespSec: number;
    minRespSec: number | null;
    maxRespSec: number | null;
    dentro5Min: number;
    mayor15Min: number;
  }

  const groupedAsesores = new Map<string, AsesorAcc>();
  let totalAtendidasAllAsesores = 0;

  interface HourAcc {
    total: number;
    atendidas: number;
    autoaprobadas: number;
    pendientes: number;
    conResp: number;
    sumRespSec: number;
    homologatedAdvisors: Set<string>;
  }

  const hourAccMap = new Map<number, HourAcc>();
  let totalHourlyTraffic = 0;

  // === SEGMENTO: ACUMULADOR DE LÍNEA DE CALOR HORIZONTAL POR ASESOR ===
  interface HeatmapAcc {
    nombreCorto: string;
    cargo: HomologacionCargo;
    isHomologado: boolean;
    totalDia: number;
    peakSlotCount: number;
    slots: Record<number, number>;
  }

  const heatmapMap = new Map<string, HeatmapAcc>();

  for (const r of cube.rows) {
    if (estadoTarget && (r.estado_clean || 'sin_estado') !== estadoTarget) continue;
    if (tipoTarget && r.tipo_clean !== tipoTarget) continue;

    const shifted15m = shiftUtcSlot15m(r.slot_15m_utc, tzOffset);
    const slot =
      shifted15m !== null
        ? Math.floor(shifted15m / intervalMinutes) * intervalMinutes
        : null;

    const hom = r.asesor_raw ? resolver(r.asesor_raw) : null;
    const isApprovedRow =
      r.estado_clean.includes('aprobad') || r.estado_clean.includes('finaliz');
    const isPendingRow = r.estado_clean.includes('pendient');

    const matchesHora = params.hora === null || (slot !== null && slot === params.hora);
    const matchesAuto = !onlyAuto || r.auto_flag === 1;

    // Conteo resumen por Cargo en la ventana activa (independiente de cargoFilter y asesorFilter)
    if (matchesHora && matchesAuto && r.asesor_raw !== null && hom) {
      if (hom.cargo === 'Supervisor') {
        supervisoresCasosCount += r.total_rows;
        supervisoresPersonasSet.add(hom.nombreCorto);
      } else {
        asesoresCasosCount += r.total_rows;
        asesoresPersonasSet.add(hom.nombreCorto);
      }
    }

    const matchesCargo =
      !cargoTarget || (r.asesor_raw !== null && hom !== null && hom.cargo === cargoTarget);

    let matchesAsesor = true;
    if (params.asesor === 'SIN_ASESOR') {
      matchesAsesor = r.asesor_raw === null;
    } else if (asesorTargetLower) {
      matchesAsesor =
        r.asesor_raw !== null &&
        (hom!.nombreCorto.trim().toLowerCase() === asesorTargetLower ||
          asesorRawLowerSet.has(r.asesor_raw.toLowerCase()));
    }

    // 1. Acumulación de KPIs globales (aplica todos los filtros activos, incluido Cargo)
    if (matchesCargo && matchesAsesor && matchesHora && matchesAuto) {
      totalSol += r.total_rows;
      if (r.auto_flag === 1) totalAuto += r.total_rows;
      if (r.asesor_raw === null && r.auto_flag === 0) sinAsesorGlobal += r.total_rows;
      alertas15mGlobal += r.alertas_15m;

      if (r.asesor_raw !== null && hom) {
        atendidasGlobal += r.total_rows;
        conRespGlobal += r.con_respuesta;
        sumRespGlobal += r.sum_resp_sec;
        dentro5mGlobal += r.dentro_5m;
        activeHomologatedSet.add(hom.nombreCorto);
      }
    }

    // 2. Acumulación de Ranking por Persona (respeta cargoFilter e ignora asesorFilter)
    if (matchesCargo && matchesHora && matchesAuto && r.asesor_raw !== null && hom) {
      const groupKey = hom.nombreCorto.toLowerCase();
      totalAtendidasAllAsesores += r.total_rows;

      let acc = groupedAsesores.get(groupKey);
      if (!acc) {
        acc = {
          nombreCorto: hom.nombreCorto,
          cargo: hom.cargo,
          aliases: new Set<string>(),
          allHomologado: hom.isHomologado,
          totalCasos: 0,
          aprobados: 0,
          pendientes: 0,
          conRespuesta: 0,
          sumRespSec: 0,
          minRespSec: null,
          maxRespSec: null,
          dentro5Min: 0,
          mayor15Min: 0,
        };
        groupedAsesores.set(groupKey, acc);
      }

      if (hom.cargo === 'Supervisor') acc.cargo = 'Supervisor';
      acc.aliases.add(r.asesor_raw);
      acc.allHomologado = acc.allHomologado && hom.isHomologado;
      acc.totalCasos += r.total_rows;
      if (isApprovedRow) acc.aprobados += r.total_rows;
      if (isPendingRow) acc.pendientes += r.total_rows;
      acc.conRespuesta += r.con_respuesta;
      acc.sumRespSec += r.sum_resp_sec;
      acc.dentro5Min += r.dentro_5m;
      acc.mayor15Min += r.alertas_15m;

      if (r.min_resp_sec !== null) {
        acc.minRespSec =
          acc.minRespSec === null ? r.min_resp_sec : Math.min(acc.minRespSec, r.min_resp_sec);
      }
      if (r.max_resp_sec !== null) {
        acc.maxRespSec =
          acc.maxRespSec === null ? r.max_resp_sec : Math.max(acc.maxRespSec, r.max_resp_sec);
      }
    }

    // 3. Acumulación de Matriz Horaria (respeta cargoFilter y asesorFilter)
    if (matchesCargo && matchesAsesor && slot !== null) {
      let hAcc = hourAccMap.get(slot);
      if (!hAcc) {
        hAcc = {
          total: 0,
          atendidas: 0,
          autoaprobadas: 0,
          pendientes: 0,
          conResp: 0,
          sumRespSec: 0,
          homologatedAdvisors: new Set<string>(),
        };
        hourAccMap.set(slot, hAcc);
      }

      totalHourlyTraffic += r.total_rows;
      hAcc.total += r.total_rows;
      if (r.auto_flag === 1) hAcc.autoaprobadas += r.total_rows;
      if (isPendingRow) hAcc.pendientes += r.total_rows;

      if (r.asesor_raw !== null && hom) {
        hAcc.atendidas += r.total_rows;
        hAcc.conResp += r.con_respuesta;
        hAcc.sumRespSec += r.sum_resp_sec;
        hAcc.homologatedAdvisors.add(hom.nombreCorto);
      }
    }

    // 4. Acumulación de Línea de Calor por Asesor y Tramo (1h / 30m / 15m)
    if (matchesCargo && matchesAuto && r.asesor_raw !== null && hom && slot !== null) {
      const hKey = hom.nombreCorto.toLowerCase();
      let hmAcc = heatmapMap.get(hKey);
      if (!hmAcc) {
        hmAcc = {
          nombreCorto: hom.nombreCorto,
          cargo: hom.cargo,
          isHomologado: hom.isHomologado,
          totalDia: 0,
          peakSlotCount: 0,
          slots: {},
        };
        heatmapMap.set(hKey, hmAcc);
      }
      if (hom.cargo === 'Supervisor') hmAcc.cargo = 'Supervisor';
      hmAcc.isHomologado = hmAcc.isHomologado && hom.isHomologado;
      hmAcc.totalDia += r.total_rows;
      const nextSlotVal = (hmAcc.slots[slot] || 0) + r.total_rows;
      hmAcc.slots[slot] = nextSlotVal;
      if (nextSlotVal > hmAcc.peakSlotCount) {
        hmAcc.peakSlotCount = nextSlotVal;
      }
    }
  }

  const byAsesor = Array.from(groupedAsesores.values())
    .sort((a, b) => b.totalCasos - a.totalCasos)
    .map((acc) => {
      const aliasesList = Array.from(acc.aliases);
      return {
        asesorRaw: acc.nombreCorto,
        asesorNombre: acc.nombreCorto,
        cargo: acc.cargo,
        asesorHandle: aliasesList.length > 1 ? `${aliasesList.length} alias` : null,
        aliases: aliasesList,
        isHomologado: acc.allHomologado,
        totalCasos: acc.totalCasos,
        sharePct:
          totalAtendidasAllAsesores > 0
            ? Number(((acc.totalCasos / totalAtendidasAllAsesores) * 100).toFixed(1))
            : 0,
        aprobados: acc.aprobados,
        pendientes: acc.pendientes,
        conRespuesta: acc.conRespuesta,
        avgRespuestaSeg:
          acc.conRespuesta > 0 ? Math.round(acc.sumRespSec / acc.conRespuesta) : null,
        minRespuestaSeg: acc.minRespSec,
        maxRespuestaSeg: acc.maxRespSec,
        dentro5Min: acc.dentro5Min,
        mayor15Min: acc.mayor15Min,
        sla5MinPct:
          acc.conRespuesta > 0
            ? Number(((acc.dentro5Min / acc.conRespuesta) * 100).toFixed(1))
            : 0,
      };
    });

  const rankedHours = Array.from(hourAccMap.entries())
    .filter(([, v]) => v.total > 0)
    .sort((a, b) => b[1].total - a[1].total);

  const peakRankMap = new Map<number, number>();
  rankedHours.slice(0, 3).forEach(([hNum], idx) => {
    peakRankMap.set(hNum, idx + 1);
  });

  const totalSlots = Math.floor((24 * 60) / intervalMinutes);

  const byHora = Array.from({ length: totalSlots }, (_, idx) => {
    const slotMin = idx * intervalMinutes;
    const hAcc = hourAccMap.get(slotMin);
    const total = hAcc?.total || 0;
    const atendidas = hAcc?.atendidas || 0;
    const autoaprobadas = hAcc?.autoaprobadas || 0;
    const asesoresAct = hAcc ? hAcc.homologatedAdvisors.size : 0;

    return {
      hora: slotMin,
      shortLabel: formatSlotShortLabel(slotMin, intervalMinutes),
      label: formatSlotRangeLabel(slotMin, intervalMinutes),
      total,
      pct: totalHourlyTraffic > 0 ? Number(((total / totalHourlyTraffic) * 100).toFixed(1)) : 0,
      atendidasAsesor: atendidas,
      autoaprobadas,
      autoaprobacionPct: total > 0 ? Number(((autoaprobadas / total) * 100).toFixed(1)) : 0,
      pendientes: hAcc?.pendientes || 0,
      sinAsesor: Math.max(0, total - atendidas - autoaprobadas),
      asesoresActivos: asesoresAct,
      cargaPorAsesor: asesoresAct > 0 ? Number((atendidas / asesoresAct).toFixed(1)) : 0,
      avgRespuestaSeg:
        hAcc && hAcc.conResp > 0 ? Math.round(hAcc.sumRespSec / hAcc.conResp) : null,
      peakRank: peakRankMap.get(slotMin) || null,
    };
  });

  const topPeak =
    rankedHours.length > 0
      ? byHora.find((slot) => slot.hora === rankedHours[0][0]) || null
      : null;

  const heatmapByAsesor = Array.from(heatmapMap.values())
    .sort((a, b) => b.totalDia - a.totalDia)
    .map((item) => ({
      asesorRaw: item.nombreCorto,
      asesorNombre: item.nombreCorto,
      cargo: item.cargo,
      isHomologado: item.isHomologado,
      totalDia: item.totalDia,
      peakSlotCount: item.peakSlotCount,
      slots: item.slots,
    }));

  const payload = {
    ok: true,
    tzOffset,
    intervalMinutes,
    summary: cube.summary,
    byCargo: {
      Asesor: {
        personas: asesoresPersonasSet.size,
        casos: asesoresCasosCount,
      },
      Supervisor: {
        personas: supervisoresPersonasSet.size,
        casos: supervisoresCasosCount,
      },
    },
    kpis: {
      totalSolicitudes: totalSol,
      atendidasAsesor: atendidasGlobal,
      autoaprobadas: totalAuto,
      autoaprobacionPct: totalSol > 0 ? Number(((totalAuto / totalSol) * 100).toFixed(1)) : 0,
      sinAsesor: sinAsesorGlobal,
      asesoresActivos: activeHomologatedSet.size,
      avgRespuestaSeg: conRespGlobal > 0 ? Math.round(sumRespGlobal / conRespGlobal) : null,
      sla5MinPct:
        conRespGlobal > 0 ? Number(((dentro5mGlobal / conRespGlobal) * 100).toFixed(1)) : 0,
      alertas15Min: alertas15mGlobal,
      peakHour: topPeak
        ? {
            hora: topPeak.hora,
            shortLabel: topPeak.shortLabel,
            label: topPeak.label,
            total: topPeak.total,
            pct: topPeak.pct,
          }
        : null,
    },
    byAsesor,
    byHora,
    heatmapByAsesor,
  };

  queryCache.set(outCacheKey, payload, 60);
  return payload;
}

// === SEGMENTO: ENDPOINT DESACOPLADO DE VALIDACIÓN DE TOKEN CON PODA Y SOPORTE DE CARGO ===
function buildTokenValidationUnionSql(
  activeTables: TelegramTableName[],
  schema: CachedSchemaBundle,
  filters: FilterOptions
): string {
  const branches: string[] = [];

  for (const tbl of activeTables) {
    const tblSchema = schema.schemasByTable.get(tbl)!;
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    if (!ctxCol) continue;

    const cBr = escBracket(ctxCol.actualName);
    const baseWhere = buildTableWhereSql(tblSchema, filters);
    const tokenPreFilter = `CHARINDEX('pin_token', ${cBr}) > 0 AND CHARINDEX('token_cl', ${cBr}) > 0`;
    const whereSql = baseWhere
      ? `${baseWhere} AND ${tokenPreFilter}`
      : `WHERE ${tokenPreFilter}`;

    branches.push(`
      SELECT
        NULLIF(LTRIM(RTRIM(COALESCE(j.Pin_token, j.pin_token_low))), '') AS pin_token,
        NULLIF(LTRIM(RTRIM(COALESCE(j.token_cl, j.token_cl_up))), '') AS token_cl,
        NULLIF(LTRIM(RTRIM(j.cuadrilla)), '') AS cuadrilla_clean,
        NULLIF(LTRIM(RTRIM(j.partner)), '') AS partner_clean
      FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
      CROSS APPLY OPENJSON(CASE WHEN ISJSON(${cBr}) = 1 THEN ${cBr} END) WITH (
        Pin_token NVARCHAR(60) '$.Pin_token',
        pin_token_low NVARCHAR(60) '$.pin_token',
        token_cl NVARCHAR(60) '$.token_cl',
        token_cl_up NVARCHAR(60) '$.TOKEN_CL',
        cuadrilla NVARCHAR(200) '$.cuadrilla',
        partner NVARCHAR(120) '$.partner'
      ) AS j
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

export async function getTelegramTokenStats(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  service?: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  asesorRawList?: string[];
  cargo?: string;
  cargoFilterSpec?: CargoFilterSqlSpec;
  hora: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset: number;
  forceRefresh?: boolean;
}) {
  const qClean = cleanSearchToken(params.q);
  const serviceClean = (params.service || 'Todos los servicios').trim();
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const intervalMinutes = normalizeIntervalMinutes(params.intervalMinutes);
  const onlyAuto = Boolean(params.onlyAuto);
  const forceRefresh = Boolean(params.forceRefresh);
  const hVer = getHomologacionCacheVersion();
  const cargoTag = params.cargo || 'TODOS';

  const effectiveIntervalKey = params.hora !== null ? intervalMinutes : 0;
  const effectiveTzKey = params.hora !== null ? tzOffset : 0;
  const cacheKey = `tg_token_stats_v7_h${hVer}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${serviceClean}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${cargoTag}_${params.hora}_${effectiveIntervalKey}_${onlyAuto}_${effectiveTzKey}`;

  return runSingleFlightCached(cacheKey, 120, forceRefresh, async () => {
    const [pool, schema] = await Promise.all([
      getTelegramSqlPool(),
      getUnifiedTelegramSchema(false),
    ]);

    const targetServices = parseCanonicalServicesFilter(serviceClean);
    const scopeTag = params.ignoreDates
      ? 'ALL'
      : `${params.startDate}_${params.endDate}_tz${tzOffset}`;
    const warmIdx = !forceRefresh
      ? queryCache.get<TelegramServiceIndexItem[]>(`tg_srv_idx_v2_ALL_${scopeTag}_${qClean}`)
      : undefined;

    if (targetServices || warmIdx) {
      const [idxItems, resolver] = await Promise.all([
        warmIdx
          ? Promise.resolve(warmIdx)
          : fetchTelegramServiceIndex({
              pool,
              schema,
              startDate: params.startDate,
              endDate: params.endDate,
              ignoreDates: params.ignoreDates,
              qClean,
              tzOffset,
              origen: 'ALL',
              forceRefresh,
            }),
        getHomologacionResolver(false),
      ]);

      const estadoTarget =
        params.estado && params.estado !== 'TODOS' ? params.estado.trim().toLowerCase() : null;
      const tipoTarget =
        params.tipoSolicitud && params.tipoSolicitud !== 'TODOS'
          ? params.tipoSolicitud.trim().toLowerCase()
          : null;
      const rawCargoLow = String(params.cargo || 'TODOS').trim().toLowerCase();
      const cargoTarget =
        rawCargoLow === 'supervisor' ? 'Supervisor' : rawCargoLow === 'asesor' ? 'Asesor' : null;
      const asesorTargetLower =
        params.asesor && params.asesor !== 'TODOS' && params.asesor !== 'SIN_ASESOR'
          ? params.asesor.trim().toLowerCase()
          : null;
      const asesorRawLowerSet = new Set(
        (params.asesorRawList || []).map((x) => x.trim().toLowerCase()).filter(Boolean)
      );

      const byCuadMap = new Map<
        string,
        { partner: string; total: number; correctos: number; incorrectos: number }
      >();

      for (const item of idxItems) {
        if (!item.pinToken || !item.tokenCl) continue;
        if (
          !matchesIndexItemFilters(item, {
            targetServices,
            estadoTarget,
            tipoTarget,
            asesor: params.asesor,
            asesorTargetLower,
            asesorRawLowerSet,
            resolver,
            cargoTarget,
            hora: params.hora,
            intervalMinutes,
            onlyAuto,
            tzOffset,
          })
        ) {
          continue;
        }

        const cuad = item.cuadrilla || 'SIN CUADRILLA';
        const part = item.partner || 'SIN PARTNER';
        let entry = byCuadMap.get(cuad);
        if (!entry) {
          entry = { partner: part, total: 0, correctos: 0, incorrectos: 0 };
          byCuadMap.set(cuad, entry);
        } else if (entry.partner === 'SIN PARTNER' && part !== 'SIN PARTNER') {
          entry.partner = part;
        }

        entry.total += 1;
        if (item.pinToken === item.tokenCl) entry.correctos += 1;
        else entry.incorrectos += 1;
      }

      let tokEvaluables = 0;
      let tokCorrectos = 0;
      let tokIncorrectos = 0;
      let tecnicos100Pct = 0;
      let tecnicosConError = 0;

      const byTecnico = Array.from(byCuadMap.entries())
        .map(([cuadrilla, info]) => {
          const precisionPct =
            info.total > 0 ? Number(((info.correctos / info.total) * 100).toFixed(1)) : 0;
          tokEvaluables += info.total;
          tokCorrectos += info.correctos;
          tokIncorrectos += info.incorrectos;
          if (info.total > 0 && info.correctos === info.total) tecnicos100Pct++;
          if (info.incorrectos > 0) tecnicosConError++;

          return {
            cuadrilla,
            partner: info.partner,
            total: info.total,
            correctos: info.correctos,
            incorrectos: info.incorrectos,
            precisionPct,
          };
        })
        .sort((a, b) => b.incorrectos - a.incorrectos || b.total - a.total);

      return {
        ok: true,
        tokenStats: {
          totalEvaluables: tokEvaluables,
          correctos: tokCorrectos,
          incorrectos: tokIncorrectos,
          precisionPct:
            tokEvaluables > 0 ? Number(((tokCorrectos / tokEvaluables) * 100).toFixed(1)) : 0,
          tecnicosEvaluados: byTecnico.length,
          tecnicos100Pct,
          tecnicosConError,
          byTecnico,
        },
      };
    }

    const fullFilters: FilterOptions = {
      q: qClean,
      service: serviceClean,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
      asesor: params.asesor,
      asesorRawList: params.asesorRawList,
      cargoFilterSpec: params.cargoFilterSpec,
      hora: params.hora,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
    };

    const activeTables = resolveActiveTablesForFilters(schema, fullFilters, 'ALL');
    const tokenUnion = buildTokenValidationUnionSql(activeTables, schema, fullFilters);
    if (!tokenUnion) {
      return {
        ok: true,
        tokenStats: {
          totalEvaluables: 0,
          correctos: 0,
          incorrectos: 0,
          precisionPct: 0,
          tecnicosEvaluados: 0,
          tecnicos100Pct: 0,
          tecnicosConError: 0,
          byTecnico: [],
        },
      };
    }

    const req = pool.request();
    bindFilterInputs(req, fullFilters);

    const res = await req.query(`
      SELECT
        COALESCE(cuadrilla_clean, 'SIN CUADRILLA') AS cuadrilla,
        MAX(COALESCE(partner_clean, 'SIN PARTNER')) AS partner,
        COUNT_BIG(*) AS total_evaluables,
        SUM(CASE WHEN pin_token = token_cl THEN 1 ELSE 0 END) AS correctos,
        SUM(CASE WHEN pin_token <> token_cl THEN 1 ELSE 0 END) AS incorrectos
      FROM (${tokenUnion}) AS t
      WHERE pin_token IS NOT NULL AND token_cl IS NOT NULL
      GROUP BY COALESCE(cuadrilla_clean, 'SIN CUADRILLA')
    `);

    let tokEvaluables = 0;
    let tokCorrectos = 0;
    let tokIncorrectos = 0;
    let tecnicos100Pct = 0;
    let tecnicosConError = 0;

    const byTecnico = (res.recordset || [])
      .map((r: any) => {
        const total = Number(r.total_evaluables || 0);
        const correctos = Number(r.correctos || 0);
        const incorrectos = Number(r.incorrectos || 0);
        const precisionPct = total > 0 ? Number(((correctos / total) * 100).toFixed(1)) : 0;

        tokEvaluables += total;
        tokCorrectos += correctos;
        tokIncorrectos += incorrectos;

        if (total > 0 && correctos === total) tecnicos100Pct++;
        if (incorrectos > 0) tecnicosConError++;

        return {
          cuadrilla: String(r.cuadrilla || 'SIN CUADRILLA'),
          partner: String(r.partner || 'SIN PARTNER'),
          total,
          correctos,
          incorrectos,
          precisionPct,
        };
      })
      .sort((a: any, b: any) => b.incorrectos - a.incorrectos || b.total - a.total);

    return {
      ok: true,
      tokenStats: {
        totalEvaluables: tokEvaluables,
        correctos: tokCorrectos,
        incorrectos: tokIncorrectos,
        precisionPct:
          tokEvaluables > 0 ? Number(((tokCorrectos / tokEvaluables) * 100).toFixed(1)) : 0,
        tecnicosEvaluados: byTecnico.length,
        tecnicos100Pct,
        tecnicosConError,
        byTecnico,
      },
    };
  });
}