import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { inFlightRequests, queryCache } from '../config/cache';
import {
  TELEGRAM_TABLES,
  bindFilterInputs,
  buildTableWhereSql,
  cleanSearchToken,
  escBracket,
  getUnifiedTelegramSchema,
  type CachedSchemaBundle,
  type FilterOptions,
  type TelegramTableName,
} from './telegramUnified.service';
import {
  getHomologacionCacheVersion,
  getHomologacionResolver,
} from './telegramHomologacion.service';

// === SEGMENTO: FORMATO DINÁMICO DE TRAMOS (60M / 30M / 15M) ===
export type TelegramIntervalMinutes = 60 | 30 | 15;

interface BaseGroupedRow {
  slot_15m: number | null;
  asesor_raw: string | null;
  auto_flag: number;
  total_rows: number;
  aprobados: number;
  pendientes: number;
  con_respuesta: number;
  sum_resp_sec: number;
  min_resp_sec: number | null;
  max_resp_sec: number | null;
  dentro_5m: number;
  alertas_15m: number;
}

export function normalizeIntervalMinutes(raw?: number): TelegramIntervalMinutes {
  if (raw === 15 || raw === 30) return raw;
  return 60;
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

// === SEGMENTO: ESCANEO SQL ÚNICO EN BLOQUES DE 15 MIN CON SHORT-CIRCUIT DE LOB ===
function buildBaseAnalyticsUnionSql(
  activeTables: TelegramTableName[],
  schema: CachedSchemaBundle,
  baseFilters: FilterOptions
): string {
  const branches: string[] = [];

  for (const tbl of activeTables) {
    const tblSchema = schema.schemasByTable.get(tbl)!;
    const whereSql = buildTableWhereSql(tblSchema, baseFilters);

    const dateCol = tblSchema.dateColActual;
    const respCol = tblSchema.actualColByLower.get('fecha_respuesta');
    const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
    const estCol = tblSchema.actualColByLower.get('estado');
    const autoCol = tblSchema.actualColByLower.get('autoaprobado');
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    const alertaCol = tblSchema.actualColByLower.get('alerta_15min_enviada');

    const shiftedDate = dateCol ? `DATEADD(HOUR, @tzOffset, ${escBracket(dateCol)})` : '';
    const slot15Expr = dateCol
      ? `(DATEPART(HOUR, ${shiftedDate}) * 60 + (DATEPART(MINUTE, ${shiftedDate}) / 15) * 15)`
      : `CAST(NULL AS INT)`;

    const asesorExpr = asesorCol
      ? `CASE
           WHEN ${escBracket(asesorCol.actualName)} IS NULL THEN NULL
           WHEN LTRIM(RTRIM(CAST(${escBracket(asesorCol.actualName)} AS NVARCHAR(180)))) IN ('', '-') THEN NULL
           ELSE LTRIM(RTRIM(CAST(${escBracket(asesorCol.actualName)} AS NVARCHAR(180))))
         END`
      : `CAST(NULL AS NVARCHAR(180))`;

    const estadoExpr = estCol
      ? `LOWER(LTRIM(RTRIM(COALESCE(CAST(${escBracket(estCol.actualName)} AS NVARCHAR(60)), ''))))`
      : `CAST('' AS NVARCHAR(60))`;

    let autoExpr = '0';
    if (autoCol && ctxCol) {
      const aBr = escBracket(autoCol.actualName);
      const cBr = escBracket(ctxCol.actualName);
      autoExpr = `CASE
        WHEN TRY_CAST(${aBr} AS BIT) = 1 THEN 1
        WHEN CHARINDEX('"aprobado_automaticamente": true', ${cBr}) > 0 THEN 1
        WHEN CHARINDEX('"aprobado_automaticamente":true', ${cBr}) > 0 THEN 1
        ELSE 0
      END`;
    } else if (autoCol) {
      autoExpr = `CASE WHEN TRY_CAST(${escBracket(autoCol.actualName)} AS BIT) = 1 THEN 1 ELSE 0 END`;
    } else if (ctxCol) {
      const cBr = escBracket(ctxCol.actualName);
      autoExpr = `CASE
        WHEN CHARINDEX('"aprobado_automaticamente": true', ${cBr}) > 0 THEN 1
        WHEN CHARINDEX('"aprobado_automaticamente":true', ${cBr}) > 0 THEN 1
        ELSE 0
      END`;
    }

    const alertaExpr = alertaCol
      ? `CASE WHEN TRY_CAST(${escBracket(alertaCol.actualName)} AS BIT) = 1 THEN 1 ELSE 0 END`
      : `0`;

    let respSecExpr = `CAST(NULL AS BIGINT)`;
    if (dateCol && respCol) {
      const cBr = escBracket(dateCol);
      const rBr = escBracket(respCol.actualName);
      respSecExpr = `CASE
        WHEN ${rBr} IS NOT NULL
         AND ${cBr} IS NOT NULL
         AND TRY_CAST(${rBr} AS DATETIME2) >= TRY_CAST(${cBr} AS DATETIME2)
         AND DATEDIFF_BIG(SECOND, TRY_CAST(${cBr} AS DATETIME2), TRY_CAST(${rBr} AS DATETIME2)) <= 43200
        THEN CAST(DATEDIFF_BIG(SECOND, TRY_CAST(${cBr} AS DATETIME2), TRY_CAST(${rBr} AS DATETIME2)) AS BIGINT)
        ELSE NULL
      END`;
    }

    branches.push(`
      SELECT
        ${slot15Expr} AS slot_15m,
        ${asesorExpr} AS asesor_clean,
        ${estadoExpr} AS estado_clean,
        ${autoExpr} AS auto_flag,
        ${alertaExpr} AS alerta15_flag,
        ${respSecExpr} AS resp_sec
      FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

async function fetchBaseAnalyticsGroups(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  qClean: string;
  estado: string;
  tipoSolicitud: string;
  tzOffset: number;
  forceRefresh: boolean;
}): Promise<BaseGroupedRow[]> {
  const baseKey = `tg_base_grp_v1_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${params.qClean}_${params.estado}_${params.tipoSolicitud}_${params.tzOffset}`;

  return runSingleFlightCached(baseKey, 90, params.forceRefresh, async () => {
    const [pool, schema] = await Promise.all([
      getTelegramSqlPool(),
      getUnifiedTelegramSchema(false),
    ]);

    const activeTables = TELEGRAM_TABLES.filter(
      (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
    );
    if (activeTables.length === 0) return [];

    const baseFilters: FilterOptions = {
      q: params.qClean,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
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

    const baseUnion = buildBaseAnalyticsUnionSql(activeTables, schema, baseFilters);
    const req = pool.request();
    bindFilterInputs(req, baseFilters);

    const res = await req.query(`
      SELECT
        slot_15m,
        asesor_clean AS asesor_raw,
        auto_flag,
        COUNT_BIG(*) AS total_rows,
        SUM(CASE WHEN estado_clean LIKE '%aprobad%' OR estado_clean LIKE '%finaliz%' THEN 1 ELSE 0 END) AS aprobados,
        SUM(CASE WHEN estado_clean LIKE '%pendient%' THEN 1 ELSE 0 END) AS pendientes,
        COUNT_BIG(resp_sec) AS con_respuesta,
        SUM(COALESCE(resp_sec, 0)) AS sum_resp_sec,
        MIN(resp_sec) AS min_resp_sec,
        MAX(resp_sec) AS max_resp_sec,
        SUM(CASE WHEN resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
        SUM(CASE WHEN (asesor_clean IS NOT NULL AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS alertas_15m
      FROM (${baseUnion}) AS b
      GROUP BY slot_15m, asesor_clean, auto_flag
    `);

    return (res.recordset || []).map((r: any) => ({
      slot_15m:
        r.slot_15m !== null && r.slot_15m !== undefined ? Number(r.slot_15m) : null,
      asesor_raw:
        r.asesor_raw !== null && r.asesor_raw !== undefined
          ? String(r.asesor_raw).trim() || null
          : null,
      auto_flag: Number(r.auto_flag || 0),
      total_rows: Number(r.total_rows || 0),
      aprobados: Number(r.aprobados || 0),
      pendientes: Number(r.pendientes || 0),
      con_respuesta: Number(r.con_respuesta || 0),
      sum_resp_sec: Number(r.sum_resp_sec || 0),
      min_resp_sec:
        r.min_resp_sec !== null && r.min_resp_sec !== undefined ? Number(r.min_resp_sec) : null,
      max_resp_sec:
        r.max_resp_sec !== null && r.max_resp_sec !== undefined ? Number(r.max_resp_sec) : null,
      dentro_5m: Number(r.dentro_5m || 0),
      alertas_15m: Number(r.alertas_15m || 0),
    }));
  });
}

// === SEGMENTO: CÁLCULO DE KPIS, ASESORES Y HORAS PICO DESDE UN SOLO ESCANEO ===
export async function getTelegramAnalytics(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  asesorRawList?: string[];
  hora: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset: number;
  forceRefresh?: boolean;
}) {
  const qClean = cleanSearchToken(params.q);
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const intervalMinutes = normalizeIntervalMinutes(params.intervalMinutes);
  const onlyAuto = Boolean(params.onlyAuto);
  const forceRefresh = Boolean(params.forceRefresh);
  const hVer = getHomologacionCacheVersion();

  const outCacheKey = `tg_analytics_v7_h${hVer}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${params.hora}_${intervalMinutes}_${onlyAuto}_${tzOffset}`;
  if (!forceRefresh) {
    const cached = queryCache.get<any>(outCacheKey);
    if (cached) return cached;
  }

  const [baseRows, resolver] = await Promise.all([
    fetchBaseAnalyticsGroups({
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
      qClean,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
      tzOffset,
      forceRefresh,
    }),
    getHomologacionResolver(false),
  ]);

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

  interface AsesorAcc {
    nombreCorto: string;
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

  for (const r of baseRows) {
    const slot =
      r.slot_15m !== null && r.slot_15m >= 0 && r.slot_15m <= 1439
        ? Math.floor(r.slot_15m / intervalMinutes) * intervalMinutes
        : null;

    const hom = r.asesor_raw ? resolver(r.asesor_raw) : null;

    let matchesAsesor = true;
    if (params.asesor === 'SIN_ASESOR') {
      matchesAsesor = r.asesor_raw === null;
    } else if (asesorTargetLower) {
      matchesAsesor =
        r.asesor_raw !== null &&
        (hom!.nombreCorto.trim().toLowerCase() === asesorTargetLower ||
          asesorRawLowerSet.has(r.asesor_raw.toLowerCase()));
    }

    const matchesHora = params.hora === null || (slot !== null && slot === params.hora);
    const matchesAuto = !onlyAuto || r.auto_flag === 1;

    // 1. Acumulación de KPIs globales (aplica todos los filtros activos)
    if (matchesAsesor && matchesHora && matchesAuto) {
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

    // 2. Acumulación de Ranking de Asesores (ignora asesorFilter para mantener visible la lista)
    if (matchesHora && matchesAuto && r.asesor_raw !== null && hom) {
      const groupKey = hom.nombreCorto.toLowerCase();
      totalAtendidasAllAsesores += r.total_rows;

      let acc = groupedAsesores.get(groupKey);
      if (!acc) {
        acc = {
          nombreCorto: hom.nombreCorto,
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

      acc.aliases.add(r.asesor_raw);
      acc.allHomologado = acc.allHomologado && hom.isHomologado;
      acc.totalCasos += r.total_rows;
      acc.aprobados += r.aprobados;
      acc.pendientes += r.pendientes;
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

    // 3. Acumulación de Matriz Horaria (ignora horaFilter y onlyAuto para mostrar toda la curva)
    if (matchesAsesor && slot !== null) {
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
      hAcc.pendientes += r.pendientes;

      if (r.asesor_raw !== null && hom) {
        hAcc.atendidas += r.total_rows;
        hAcc.conResp += r.con_respuesta;
        hAcc.sumRespSec += r.sum_resp_sec;
        hAcc.homologatedAdvisors.add(hom.nombreCorto);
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

  const payload = {
    ok: true,
    tzOffset,
    intervalMinutes,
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
  };

  queryCache.set(outCacheKey, payload, 60);
  return payload;
}

// === SEGMENTO: ENDPOINT DESACOPLADO DE VALIDACIÓN DE TOKEN CON OPENJSON (1 SOLO PARSEO POR FILA) ===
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
    const tokenPreFilter = `(CHARINDEX('Pin_token', ${cBr}) > 0 OR CHARINDEX('pin_token', ${cBr}) > 0) AND (CHARINDEX('token_cl', ${cBr}) > 0 OR CHARINDEX('TOKEN_CL', ${cBr}) > 0)`;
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
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  asesorRawList?: string[];
  hora: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset: number;
  forceRefresh?: boolean;
}) {
  const qClean = cleanSearchToken(params.q);
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const intervalMinutes = normalizeIntervalMinutes(params.intervalMinutes);
  const onlyAuto = Boolean(params.onlyAuto);
  const forceRefresh = Boolean(params.forceRefresh);

  const cacheKey = `tg_token_stats_v2_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${params.hora}_${intervalMinutes}_${onlyAuto}_${tzOffset}`;

  return runSingleFlightCached(cacheKey, 120, forceRefresh, async () => {
    const [pool, schema] = await Promise.all([
      getTelegramSqlPool(),
      getUnifiedTelegramSchema(false),
    ]);

    const activeTables = TELEGRAM_TABLES.filter(
      (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
    );

    const fullFilters: FilterOptions = {
      q: qClean,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
      asesor: params.asesor,
      asesorRawList: params.asesorRawList,
      hora: params.hora,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
    };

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