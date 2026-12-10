import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { queryCache } from '../config/cache';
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

// === SEGMENTO: SEPARACIÓN DE NOMBRE E IDENTIFICADOR (@HANDLE) DEL ASESOR ===
function parseAsesorDisplay(raw: string): { nombre: string; handle: string | null } {
  const trimmed = String(raw || '').trim();
  const match = trimmed.match(/^(.+?)\s*\((@[^)]+)\)$/);
  if (match) {
    return { nombre: match[1].trim(), handle: match[2].trim() };
  }
  return { nombre: trimmed, handle: null };
}

function formatHourRangeLabel(hour: number): string {
  const hh = String(hour).padStart(2, '0');
  return `${hh}:00 - ${hh}:59`;
}

// === SEGMENTO: PROYECCIÓN ANALÍTICA CON DETECCIÓN DE AUTOAPROBACIÓN SQL + CONTEXTO ===
function buildAnalyticsUnionSql(
  activeTables: TelegramTableName[],
  schema: CachedSchemaBundle,
  filters: FilterOptions
): string {
  const branches: string[] = [];

  for (const tbl of activeTables) {
    const tblSchema = schema.schemasByTable.get(tbl)!;
    const whereSql = buildTableWhereSql(tblSchema, filters);

    const dateCol = tblSchema.dateColActual;
    const respCol = tblSchema.actualColByLower.get('fecha_respuesta');
    const asesorCol = tblSchema.actualColByLower.get('asesor_nombre');
    const estCol = tblSchema.actualColByLower.get('estado');
    const autoCol = tblSchema.actualColByLower.get('autoaprobado');
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    const alertaCol = tblSchema.actualColByLower.get('alerta_15min_enviada');

    const horaExpr = dateCol
      ? `DATEPART(HOUR, DATEADD(HOUR, @tzOffset, ${escBracket(dateCol)}))`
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

    const autoConds: string[] = [];
    if (autoCol) {
      autoConds.push(`TRY_CAST(${escBracket(autoCol.actualName)} AS BIT) = 1`);
    }
    if (ctxCol) {
      const cBr = escBracket(ctxCol.actualName);
      autoConds.push(`CHARINDEX('"aprobado_automaticamente": true', ${cBr}) > 0`);
      autoConds.push(`CHARINDEX('"aprobado_automaticamente":true', ${cBr}) > 0`);
    }
    const autoExpr =
      autoConds.length > 0 ? `CASE WHEN ${autoConds.join(' OR ')} THEN 1 ELSE 0 END` : `0`;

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
        ${horaExpr} AS hora_slot,
        ${asesorExpr} AS asesor_clean,
        ${estadoExpr} AS estado_clean,
        ${autoExpr} AS auto_flag,
        ${alertaExpr} AS alerta15_flag,
        ${respSecExpr} AS resp_sec
      FROM dbo.${escBracket(tbl)}
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

// === SEGMENTO: CÁLCULO DE KPIS, RANKING DE ASESORES, HORAS PICO Y AUTOAPROBACIÓN ===
export async function getTelegramAnalytics(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  hora: number | null;
  onlyAuto?: boolean;
  tzOffset: number;
  forceRefresh?: boolean;
}) {
  const qClean = cleanSearchToken(params.q);
  const tzOffset = Number.isInteger(params.tzOffset) ? params.tzOffset : -5;
  const onlyAuto = Boolean(params.onlyAuto);
  const cacheKey = `tg_analytics_v2_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${params.hora}_${onlyAuto}_${tzOffset}`;

  if (!params.forceRefresh) {
    const cached = queryCache.get<any>(cacheKey);
    if (cached) return cached;
  }

  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(Boolean(params.forceRefresh));
  const activeTables = TELEGRAM_TABLES.filter(
    (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
  );

  const fullFilters: FilterOptions = {
    q: qClean,
    estado: params.estado,
    tipoSolicitud: params.tipoSolicitud,
    asesor: params.asesor,
    hora: params.hora,
    onlyAuto,
    tzOffset,
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates,
  };

  const asesoresFilters: FilterOptions = { ...fullFilters, asesor: 'TODOS' };
  const horasFilters: FilterOptions = { ...fullFilters, hora: null, onlyAuto: false };

  const kpiUnion = buildAnalyticsUnionSql(activeTables, schema, fullFilters);
  const asesoresUnion = buildAnalyticsUnionSql(activeTables, schema, asesoresFilters);
  const horasUnion = buildAnalyticsUnionSql(activeTables, schema, horasFilters);

  const kpiReq = pool.request();
  bindFilterInputs(kpiReq, fullFilters);

  const asesoresReq = pool.request();
  bindFilterInputs(asesoresReq, asesoresFilters);

  const horasReq = pool.request();
  bindFilterInputs(horasReq, horasFilters);

  const [kpiRes, asesoresRes, horasRes] = await Promise.all([
    kpiReq.query(`
      SELECT
        COUNT_BIG(*) AS total_solicitudes,
        SUM(CASE WHEN asesor_clean IS NOT NULL THEN 1 ELSE 0 END) AS atendidas_asesor,
        SUM(CASE WHEN auto_flag = 1 THEN 1 ELSE 0 END) AS autoaprobadas,
        SUM(CASE WHEN asesor_clean IS NULL AND auto_flag = 0 THEN 1 ELSE 0 END) AS sin_asesor,
        COUNT(DISTINCT asesor_clean) AS asesores_activos,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL THEN 1 ELSE 0 END) AS con_respuesta,
        AVG(CASE WHEN asesor_clean IS NOT NULL THEN CAST(resp_sec AS FLOAT) ELSE NULL END) AS avg_resp_sec,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
        SUM(CASE WHEN (asesor_clean IS NOT NULL AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS alertas_15m
      FROM (${kpiUnion}) AS k
    `),
    asesoresReq.query(`
      SELECT
        asesor_clean AS asesor_raw,
        COUNT_BIG(*) AS total_casos,
        SUM(CASE WHEN estado_clean LIKE '%aprobad%' OR estado_clean LIKE '%finaliz%' THEN 1 ELSE 0 END) AS aprobados,
        SUM(CASE WHEN estado_clean LIKE '%pendient%' THEN 1 ELSE 0 END) AS pendientes,
        COUNT_BIG(resp_sec) AS con_respuesta,
        AVG(CAST(resp_sec AS FLOAT)) AS avg_resp_sec,
        MIN(resp_sec) AS min_resp_sec,
        MAX(resp_sec) AS max_resp_sec,
        SUM(CASE WHEN resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
        SUM(CASE WHEN (resp_sec IS NOT NULL AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS mayor_15m
      FROM (${asesoresUnion}) AS a
      WHERE asesor_clean IS NOT NULL
      GROUP BY asesor_clean
      ORDER BY total_casos DESC
    `),
    horasReq.query(`
      SELECT
        hora_slot AS hora,
        COUNT_BIG(*) AS total,
        SUM(CASE WHEN asesor_clean IS NOT NULL THEN 1 ELSE 0 END) AS atendidas_asesor,
        SUM(CASE WHEN auto_flag = 1 THEN 1 ELSE 0 END) AS autoaprobadas,
        SUM(CASE WHEN estado_clean LIKE '%pendient%' THEN 1 ELSE 0 END) AS pendientes,
        COUNT(DISTINCT asesor_clean) AS asesores_activos,
        AVG(CASE WHEN asesor_clean IS NOT NULL THEN CAST(resp_sec AS FLOAT) ELSE NULL END) AS avg_resp_sec
      FROM (${horasUnion}) AS h
      WHERE hora_slot IS NOT NULL AND hora_slot BETWEEN 0 AND 23
      GROUP BY hora_slot
      ORDER BY hora_slot ASC
    `),
  ]);

  const rawKpi = kpiRes.recordset?.[0] || {};
  const totalAtendidasAllAsesores = (asesoresRes.recordset || []).reduce(
    (acc: number, r: any) => acc + Number(r.total_casos || 0),
    0
  );

  const byAsesor = (asesoresRes.recordset || []).map((r: any) => {
    const rawName = String(r.asesor_raw || '');
    const { nombre, handle } = parseAsesorDisplay(rawName);
    const totalCasos = Number(r.total_casos || 0);
    const conResp = Number(r.con_respuesta || 0);
    const dentro5m = Number(r.dentro_5m || 0);

    return {
      asesorRaw: rawName,
      asesorNombre: nombre,
      asesorHandle: handle,
      totalCasos,
      sharePct:
        totalAtendidasAllAsesores > 0
          ? Number(((totalCasos / totalAtendidasAllAsesores) * 100).toFixed(1))
          : 0,
      aprobados: Number(r.aprobados || 0),
      pendientes: Number(r.pendientes || 0),
      conRespuesta: conResp,
      avgRespuestaSeg:
        r.avg_resp_sec !== null && r.avg_resp_sec !== undefined
          ? Math.round(Number(r.avg_resp_sec))
          : null,
      minRespuestaSeg:
        r.min_resp_sec !== null && r.min_resp_sec !== undefined ? Number(r.min_resp_sec) : null,
      maxRespuestaSeg:
        r.max_resp_sec !== null && r.max_resp_sec !== undefined ? Number(r.max_resp_sec) : null,
      dentro5Min: dentro5m,
      mayor15Min: Number(r.mayor_15m || 0),
      sla5MinPct: conResp > 0 ? Number(((dentro5m / conResp) * 100).toFixed(1)) : 0,
    };
  });

  const rawHourMap = new Map<number, any>();
  let totalHourlyTraffic = 0;
  for (const hr of horasRes.recordset || []) {
    const hNum = Number(hr.hora);
    const cnt = Number(hr.total || 0);
    totalHourlyTraffic += cnt;
    rawHourMap.set(hNum, hr);
  }

  const rankedHours = Array.from(rawHourMap.entries())
    .filter(([, v]) => Number(v.total || 0) > 0)
    .sort((a, b) => Number(b[1].total || 0) - Number(a[1].total || 0));

  const peakRankMap = new Map<number, number>();
  rankedHours.slice(0, 3).forEach(([hNum], idx) => {
    peakRankMap.set(hNum, idx + 1);
  });

  const byHora = Array.from({ length: 24 }, (_, h) => {
    const row = rawHourMap.get(h);
    const total = Number(row?.total || 0);
    const atendidas = Number(row?.atendidas_asesor || 0);
    const autoaprobadas = Number(row?.autoaprobadas || 0);
    const asesoresAct = Number(row?.asesores_activos || 0);

    return {
      hora: h,
      label: formatHourRangeLabel(h),
      total,
      pct: totalHourlyTraffic > 0 ? Number(((total / totalHourlyTraffic) * 100).toFixed(1)) : 0,
      atendidasAsesor: atendidas,
      autoaprobadas,
      autoaprobacionPct: total > 0 ? Number(((autoaprobadas / total) * 100).toFixed(1)) : 0,
      pendientes: Number(row?.pendientes || 0),
      sinAsesor: Math.max(0, total - atendidas - autoaprobadas),
      asesoresActivos: asesoresAct,
      cargaPorAsesor: asesoresAct > 0 ? Number((atendidas / asesoresAct).toFixed(1)) : 0,
      avgRespuestaSeg:
        row?.avg_resp_sec !== null && row?.avg_resp_sec !== undefined
          ? Math.round(Number(row.avg_resp_sec))
          : null,
      peakRank: peakRankMap.get(h) || null,
    };
  });

  const topPeak = rankedHours.length > 0 ? byHora[rankedHours[0][0]] : null;
  const conRespGlobal = Number(rawKpi.con_respuesta || 0);
  const dentro5mGlobal = Number(rawKpi.dentro_5m || 0);
  const totalSol = Number(rawKpi.total_solicitudes || 0);
  const totalAuto = Number(rawKpi.autoaprobadas || 0);

  const payload = {
    ok: true,
    tzOffset,
    kpis: {
      totalSolicitudes: totalSol,
      atendidasAsesor: Number(rawKpi.atendidas_asesor || 0),
      autoaprobadas: totalAuto,
      autoaprobacionPct: totalSol > 0 ? Number(((totalAuto / totalSol) * 100).toFixed(1)) : 0,
      sinAsesor: Number(rawKpi.sin_asesor || 0),
      asesoresActivos: Number(rawKpi.asesores_activos || 0),
      avgRespuestaSeg:
        rawKpi.avg_resp_sec !== null && rawKpi.avg_resp_sec !== undefined
          ? Math.round(Number(rawKpi.avg_resp_sec))
          : null,
      sla5MinPct:
        conRespGlobal > 0 ? Number(((dentro5mGlobal / conRespGlobal) * 100).toFixed(1)) : 0,
      alertas15Min: Number(rawKpi.alertas_15m || 0),
      peakHour: topPeak
        ? {
            hora: topPeak.hora,
            label: topPeak.label,
            total: topPeak.total,
            pct: topPeak.pct,
          }
        : null,
    },
    byAsesor,
    byHora,
  };

  queryCache.set(cacheKey, payload, 60);
  return payload;
}