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
import {
  getHomologacionCacheVersion,
  getHomologacionResolver,
} from './telegramHomologacion.service';

// === SEGMENTO: FORMATO DINÁMICO DE TRAMOS (60M / 30M / 15M) ===
export type TelegramIntervalMinutes = 60 | 30 | 15;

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

// === SEGMENTO: PROYECCIÓN ANALÍTICA HOMOLOGADA ENTRE LAS 3 TABLAS ===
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

    const shiftedDate = dateCol ? `DATEADD(HOUR, @tzOffset, ${escBracket(dateCol)})` : '';
    const horaExpr = dateCol
      ? `(DATEPART(HOUR, ${shiftedDate}) * 60 + (DATEPART(MINUTE, ${shiftedDate}) / @intervalMinutes) * @intervalMinutes)`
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
      FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

// === SEGMENTO: CONSULTA DEDICADA Y PRE-FILTRADA PARA VALIDACIÓN DE TOKEN (CERO IMPACTO EN GRÁFICOS) ===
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
    const tokenPreFilter = `CHARINDEX('Pin_token', ${cBr}) > 0 AND CHARINDEX('token_cl', ${cBr}) > 0`;
    const whereSql = baseWhere
      ? `${baseWhere} AND ${tokenPreFilter}`
      : `WHERE ${tokenPreFilter}`;

    branches.push(`
      SELECT
        NULLIF(LTRIM(RTRIM(CASE WHEN ISJSON(${cBr}) = 1 THEN COALESCE(JSON_VALUE(${cBr}, '$.Pin_token'), JSON_VALUE(${cBr}, '$.pin_token')) ELSE NULL END)), '') AS pin_token,
        NULLIF(LTRIM(RTRIM(CASE WHEN ISJSON(${cBr}) = 1 THEN COALESCE(JSON_VALUE(${cBr}, '$.token_cl'), JSON_VALUE(${cBr}, '$.TOKEN_CL')) ELSE NULL END)), '') AS token_cl,
        NULLIF(LTRIM(RTRIM(CASE WHEN ISJSON(${cBr}) = 1 THEN JSON_VALUE(${cBr}, '$.cuadrilla') ELSE NULL END)), '') AS cuadrilla_clean,
        NULLIF(LTRIM(RTRIM(CASE WHEN ISJSON(${cBr}) = 1 THEN JSON_VALUE(${cBr}, '$.partner') ELSE NULL END)), '') AS partner_clean
      FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
      ${whereSql}
    `);
  }

  return branches.join('\nUNION ALL\n');
}

// === SEGMENTO: CÁLCULO DE KPIS, RANKING CONSOLIDADO POR ASESOR HOMOLOGADO Y HORAS PICO ===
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
  const hVer = getHomologacionCacheVersion();
  const cacheKey = `tg_analytics_v6_h${hVer}_${params.ignoreDates ? 'ALL' : `${params.startDate}_${params.endDate}`}_${qClean}_${params.estado}_${params.tipoSolicitud}_${params.asesor}_${params.hora}_${intervalMinutes}_${onlyAuto}_${tzOffset}`;
  if (!params.forceRefresh) {
    const cached = queryCache.get<any>(cacheKey);
    if (cached) return cached;
  }

  const [pool, schema, resolver] = await Promise.all([
    getTelegramSqlPool(),
    getUnifiedTelegramSchema(Boolean(params.forceRefresh)),
    getHomologacionResolver(Boolean(params.forceRefresh)),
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

  const asesoresFilters: FilterOptions = {
    ...fullFilters,
    asesor: 'TODOS',
    asesorRawList: undefined,
  };
  const horasFilters: FilterOptions = { ...fullFilters, hora: null, onlyAuto: false };

  const kpiUnion = buildAnalyticsUnionSql(activeTables, schema, fullFilters);
  const asesoresUnion = buildAnalyticsUnionSql(activeTables, schema, asesoresFilters);
  const horasUnion = buildAnalyticsUnionSql(activeTables, schema, horasFilters);
  const tokenUnion = buildTokenValidationUnionSql(activeTables, schema, fullFilters);

  const kpiReq = pool.request();
  bindFilterInputs(kpiReq, fullFilters);

  const asesoresReq = pool.request();
  bindFilterInputs(asesoresReq, asesoresFilters);

  const horasReq = pool.request();
  bindFilterInputs(horasReq, horasFilters);

  const tokenReq = pool.request();
  bindFilterInputs(tokenReq, fullFilters);

  const [kpiByRawRes, asesoresRes, horasByRawRes, tokenByTecRes] = await Promise.all([
    kpiReq.query(`
      SELECT
        asesor_clean AS asesor_raw,
        COUNT_BIG(*) AS total_solicitudes,
        SUM(CASE WHEN auto_flag = 1 THEN 1 ELSE 0 END) AS autoaprobadas,
        SUM(CASE WHEN asesor_clean IS NULL AND auto_flag = 0 THEN 1 ELSE 0 END) AS sin_asesor,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL THEN 1 ELSE 0 END) AS con_respuesta,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL THEN resp_sec ELSE 0 END) AS sum_resp_sec,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
        SUM(CASE WHEN (asesor_clean IS NOT NULL AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS alertas_15m
      FROM (${kpiUnion}) AS k
      GROUP BY asesor_clean
    `),
    asesoresReq.query(`
      SELECT
        asesor_clean AS asesor_raw,
        COUNT_BIG(*) AS total_casos,
        SUM(CASE WHEN estado_clean LIKE '%aprobad%' OR estado_clean LIKE '%finaliz%' THEN 1 ELSE 0 END) AS aprobados,
        SUM(CASE WHEN estado_clean LIKE '%pendient%' THEN 1 ELSE 0 END) AS pendientes,
        COUNT_BIG(resp_sec) AS con_respuesta,
        SUM(COALESCE(resp_sec, 0)) AS sum_resp_sec,
        MIN(resp_sec) AS min_resp_sec,
        MAX(resp_sec) AS max_resp_sec,
        SUM(CASE WHEN resp_sec IS NOT NULL AND resp_sec <= 300 THEN 1 ELSE 0 END) AS dentro_5m,
        SUM(CASE WHEN (resp_sec IS NOT NULL AND resp_sec > 900) OR alerta15_flag = 1 THEN 1 ELSE 0 END) AS mayor_15m
      FROM (${asesoresUnion}) AS a
      WHERE asesor_clean IS NOT NULL
      GROUP BY asesor_clean
    `),
    horasReq.query(`
      SELECT
        hora_slot AS hora,
        asesor_clean AS asesor_raw,
        COUNT_BIG(*) AS total,
        SUM(CASE WHEN auto_flag = 1 THEN 1 ELSE 0 END) AS autoaprobadas,
        SUM(CASE WHEN estado_clean LIKE '%pendient%' THEN 1 ELSE 0 END) AS pendientes,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL THEN 1 ELSE 0 END) AS con_respuesta,
        SUM(CASE WHEN asesor_clean IS NOT NULL AND resp_sec IS NOT NULL THEN resp_sec ELSE 0 END) AS sum_resp_sec
      FROM (${horasUnion}) AS h
      WHERE hora_slot IS NOT NULL AND hora_slot BETWEEN 0 AND 1439
      GROUP BY hora_slot, asesor_clean
    `),
    tokenUnion
      ? tokenReq.query(`
          SELECT
            COALESCE(cuadrilla_clean, 'SIN CUADRILLA') AS cuadrilla,
            MAX(COALESCE(partner_clean, 'SIN PARTNER')) AS partner,
            COUNT_BIG(*) AS total_evaluables,
            SUM(CASE WHEN pin_token = token_cl THEN 1 ELSE 0 END) AS correctos,
            SUM(CASE WHEN pin_token <> token_cl THEN 1 ELSE 0 END) AS incorrectos,
            0 AS sin_token_cl
          FROM (${tokenUnion}) AS t
          WHERE pin_token IS NOT NULL AND token_cl IS NOT NULL
          GROUP BY COALESCE(cuadrilla_clean, 'SIN CUADRILLA')
        `)
      : Promise.resolve({ recordset: [] }),
  ]);

  // === SEGMENTO: AGREGACIÓN GLOBAL DE KPIS CON CONTEO ÚNICO DE ASESORES HOMOLOGADOS ===
  let totalSol = 0;
  let atendidasGlobal = 0;
  let totalAuto = 0;
  let sinAsesorGlobal = 0;
  let conRespGlobal = 0;
  let sumRespGlobal = 0;
  let dentro5mGlobal = 0;
  let alertas15mGlobal = 0;
  const activeHomologatedSet = new Set<string>();

  for (const r of kpiByRawRes.recordset || []) {
    const cnt = Number(r.total_solicitudes || 0);
    totalSol += cnt;
    totalAuto += Number(r.autoaprobadas || 0);
    sinAsesorGlobal += Number(r.sin_asesor || 0);
    conRespGlobal += Number(r.con_respuesta || 0);
    sumRespGlobal += Number(r.sum_resp_sec || 0);
    dentro5mGlobal += Number(r.dentro_5m || 0);
    alertas15mGlobal += Number(r.alertas_15m || 0);

    if (r.asesor_raw !== null && r.asesor_raw !== undefined) {
      atendidasGlobal += cnt;
      const hom = resolver(String(r.asesor_raw));
      activeHomologatedSet.add(hom.nombreCorto);
    }
  }

  // === SEGMENTO: FUSIÓN DE MÉTRICAS POR NOMBRE CORTO HOMOLOGADO ===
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

  for (const r of asesoresRes.recordset || []) {
    const rawName = String(r.asesor_raw || '').trim();
    if (!rawName) continue;

    const hom = resolver(rawName);
    const groupKey = hom.nombreCorto.toLowerCase();
    const casos = Number(r.total_casos || 0);
    totalAtendidasAllAsesores += casos;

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

    acc.aliases.add(rawName);
    acc.allHomologado = acc.allHomologado && hom.isHomologado;
    acc.totalCasos += casos;
    acc.aprobados += Number(r.aprobados || 0);
    acc.pendientes += Number(r.pendientes || 0);
    acc.conRespuesta += Number(r.con_respuesta || 0);
    acc.sumRespSec += Number(r.sum_resp_sec || 0);
    acc.dentro5Min += Number(r.dentro_5m || 0);
    acc.mayor15Min += Number(r.mayor_15m || 0);

    if (r.min_resp_sec !== null && r.min_resp_sec !== undefined) {
      const minV = Number(r.min_resp_sec);
      acc.minRespSec = acc.minRespSec === null ? minV : Math.min(acc.minRespSec, minV);
    }
    if (r.max_resp_sec !== null && r.max_resp_sec !== undefined) {
      const maxV = Number(r.max_resp_sec);
      acc.maxRespSec = acc.maxRespSec === null ? maxV : Math.max(acc.maxRespSec, maxV);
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

  // === SEGMENTO: MATRIZ HORARIA (00H-23H) CON ASESORES ACTIVOS HOMOLOGADOS ===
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

  for (const hr of horasByRawRes.recordset || []) {
    const hNum = Number(hr.hora);
    let hAcc = hourAccMap.get(hNum);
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
      hourAccMap.set(hNum, hAcc);
    }

    const cnt = Number(hr.total || 0);
    totalHourlyTraffic += cnt;
    hAcc.total += cnt;
    hAcc.autoaprobadas += Number(hr.autoaprobadas || 0);
    hAcc.pendientes += Number(hr.pendientes || 0);
    hAcc.conResp += Number(hr.con_respuesta || 0);
    hAcc.sumRespSec += Number(hr.sum_resp_sec || 0);

    if (hr.asesor_raw !== null && hr.asesor_raw !== undefined) {
      hAcc.atendidas += cnt;
      hAcc.homologatedAdvisors.add(resolver(String(hr.asesor_raw)).nombreCorto);
    }
  }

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

  let tokEvaluables = 0;
  let tokCorrectos = 0;
  let tokIncorrectos = 0;
  let tokSinIngresar = 0;
  let tecnicos100Pct = 0;
  let tecnicosConError = 0;

  const byTecnicoToken = (tokenByTecRes.recordset || [])
    .map((r: any) => {
      const total = Number(r.total_evaluables || 0);
      const correctos = Number(r.correctos || 0);
      const incorrectos = Number(r.incorrectos || 0);
      const sinToken = Number(r.sin_token_cl || 0);
      const precisionPct = total > 0 ? Number(((correctos / total) * 100).toFixed(1)) : 0;

      tokEvaluables += total;
      tokCorrectos += correctos;
      tokIncorrectos += incorrectos;
      tokSinIngresar += sinToken;

      if (total > 0 && correctos === total) tecnicos100Pct++;
      if (incorrectos > 0) tecnicosConError++;

      return {
        cuadrilla: String(r.cuadrilla || 'SIN CUADRILLA'),
        partner: String(r.partner || 'SIN PARTNER'),
        total,
        correctos,
        incorrectos,
        sinToken,
        precisionPct,
      };
    })
    .sort((a: any, b: any) => b.incorrectos - a.incorrectos || b.total - a.total);

  const tokenStats = {
    totalEvaluables: tokEvaluables,
    correctos: tokCorrectos,
    incorrectos: tokIncorrectos,
    sinToken: tokSinIngresar,
    precisionPct:
      tokEvaluables > 0 ? Number(((tokCorrectos / tokEvaluables) * 100).toFixed(1)) : 0,
    tecnicosEvaluados: byTecnicoToken.length,
    tecnicos100Pct,
    tecnicosConError,
    byTecnico: byTecnicoToken,
  };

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
    tokenStats,
  };

  queryCache.set(cacheKey, payload, 60);
  return payload;
}