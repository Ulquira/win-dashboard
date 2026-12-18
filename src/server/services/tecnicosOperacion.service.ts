import { pool } from '../config/db';
import {
  buildStrictOrderTypeSql,
  cleanPartnerName,
  getVirtualTipoOperacionSql,
} from '../domain/index';
import { getServicioToTipoMap } from './matFunnel.sync';

// === SEGMENTO: METADATOS DINÁMICOS DE COLUMNAS DE HORARIOS Y TRAMOS ===
interface ScheduleColumnsMeta {
  mfTramoCols: string[];
  mfVisitaCols: string[];
  mfArrivalCols: string[];
  mfEndCols: string[];
  wTramoCols: string[];
  wVisitaCols: string[];
  wArrivalCols: string[];
  wEndCols: string[];
  wHistCol: string | null;
  wObsCol: string | null;
}

export type EstadoCategory = 'FIN' | 'CURSO' | 'PEND' | 'REGESTION' | 'CANCEL';

let cachedSchemaMeta: ScheduleColumnsMeta | null = null;

function classifyTableScheduleCols(cols: string[]) {
  const tramoCols: string[] = [];
  const visitaCols: string[] = [];
  const arrivalCols: string[] = [];
  const endCols: string[] = [];
  let histCol: string | null = null;
  let obsCol: string | null = null;

  for (const col of cols) {
    const clean = col
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');

    if (
      clean === 'fecha_solicitud_dia' ||
      clean.includes('solicitud') ||
      clean.includes('nacimiento') ||
      clean.includes('created') ||
      clean.includes('synced')
    ) {
      continue;
    }

    if (/historial.*estado/.test(clean) && !histCol) {
      histCol = col;
      continue;
    }
    if (/observacion.*tarea/.test(clean) && !obsCol) {
      obsCol = col;
      continue;
    }
    if (
      /llegada|arribo|en[_\s]*sitio|hora[_\s]*inicio|fecha[_\s]*inicio|fec[_\s]*inicio|^f[_\s]*inicio|inicio[_\s]*(visita|ot|atenc)|ops[_\s]*inicio/.test(
        clean
      )
    ) {
      arrivalCols.push(col);
      continue;
    }
    if (
      /fecha[_\s]*(fin|cierre|finaliz)|fec[_\s]*(fin|cierre)|^f[_\s]*(fin|cierre)|hora[_\s]*(fin|cierre)|fin[_\s]*(visita|ot|atenc)|ops[_\s]*fin/.test(
        clean
      )
    ) {
      endCols.push(col);
      continue;
    }
    if (
      /tramo|^rango$|rango[_\s]*(hor|visit|atenc|cita|vt|ot)|franja|bloque[_\s]*(hor|visit)?|ventana[_\s]*(hor|visit|aten)|timeslot|^horario$|horario[_\s]*(visit|atenc|cita)|^ops_horario$|^turno$|turno[_\s]*visit|^ops_turno$|^h(ora)?[_\s]*(visita|prog|cita|agenda)/.test(
        clean
      )
    ) {
      tramoCols.push(col);
      continue;
    }
    if (
      /^f[_\s]*visita$|^ops_fvisita$|fecha[_\s]*visita|fec[_\s]*visita|fecha[_\s]*(prog|agenda|cita)|^f[_\s]*(prog|agenda|cita)/.test(
        clean
      )
    ) {
      visitaCols.push(col);
    }
  }

  return { tramoCols, visitaCols, arrivalCols, endCols, histCol, obsCol };
}

async function getScheduleColumnsMeta(): Promise<ScheduleColumnsMeta> {
  if (cachedSchemaMeta) return cachedSchemaMeta;

  const [mfColsRes, wColsRes]: any = await Promise.all([
    pool.query(`SHOW COLUMNS FROM mat_funnel_casos_360`).catch(() => [[]]),
    pool.query(`SHOW COLUMNS FROM vw_winordetraba`).catch(() => [[]]),
  ]);

  const mf = classifyTableScheduleCols((mfColsRes?.[0] || []).map((r: any) => String(r.Field || '')));
  const w = classifyTableScheduleCols((wColsRes?.[0] || []).map((r: any) => String(r.Field || '')));

  cachedSchemaMeta = {
    mfTramoCols: mf.tramoCols,
    mfVisitaCols: mf.visitaCols,
    mfArrivalCols: mf.arrivalCols,
    mfEndCols: mf.endCols,
    wTramoCols: w.tramoCols,
    wVisitaCols: w.visitaCols,
    wArrivalCols: w.arrivalCols,
    wEndCols: w.endCols,
    wHistCol: w.histCol,
    wObsCol: w.obsCol,
  };
  return cachedSchemaMeta;
}

// === SEGMENTO: UTILIDADES DE ZONA HORARIA PERÚ Y CLASIFICACIÓN DE ESTADOS ===
function getLimaNow(): { todayYmd: string; nowMinutes: number; nowHm: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());

  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hh = Number(get('hour')) % 24;
  const mm = Number(get('minute'));
  return {
    todayYmd: `${get('year')}-${get('month')}-${get('day')}`,
    nowMinutes: hh * 60 + mm,
    nowHm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

function cleanVal(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const up = s.toUpperCase();
  if (
    up === 'NULL' ||
    up === 'NONE' ||
    up === '-' ||
    up === 'N/A' ||
    up === '0' ||
    up === '00:00' ||
    up === '00:00:00' ||
    up === '00:00 - 00:00'
  ) {
    return '';
  }
  return s;
}

function classifyEstadoCategory(estRaw: string): EstadoCategory {
  const lower = String(estRaw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  if (
    lower.includes('finaliz') ||
    lower.includes('atendid') ||
    lower.includes('complet') ||
    lower.includes('cerrad') ||
    lower.includes('instalad') ||
    lower.includes('liquidad') ||
    lower === 'ok'
  ) {
    return 'FIN';
  }
  if (
    lower.includes('iniciad') ||
    lower.includes('camino') ||
    lower.includes('ruta') ||
    lower.includes('ejecuc') ||
    lower.includes('proceso') ||
    lower.includes('sitio')
  ) {
    return 'CURSO';
  }
  if (
    lower.includes('regesti') ||
    lower.includes('reprogram') ||
    lower.includes('derivad') ||
    lower.includes('suspend') ||
    lower.includes('suspens') ||
    lower.includes('observad')
  ) {
    return 'REGESTION';
  }
  if (
    lower.includes('cancel') ||
    lower.includes('anul') ||
    lower.includes('rechaz') ||
    lower.includes('quiebre') ||
    lower.includes('baja') ||
    lower.includes('desist')
  ) {
    return 'CANCEL';
  }
  return 'PEND';
}

function parseHmToMinutes(raw: string): { minutes: number; hm: string } | null {
  if (!raw) return null;
  const timeMatch =
    raw.match(/(?:T|\s|^)(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i) ||
    raw.match(/(\d{1,2}):(\d{2})/);
  if (!timeMatch) return null;

  let hh = Number(timeMatch[1]);
  const mm = Number(timeMatch[2]);
  const mer = (timeMatch[3] || '').toUpperCase();
  if (mer === 'PM' && hh < 12) hh += 12;
  if (mer === 'AM' && hh === 12) hh = 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  if (hh === 0 && mm === 0 && !raw.includes('00:00')) return null;

  return {
    minutes: hh * 60 + mm,
    hm: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

function mapHourToHomologatedTramo(hour: number): {
  label: string;
  startMin: number;
  endMin: number;
  isFirstTramo: boolean;
} {
  if (hour < 12) {
    return { label: '08:00 - 12:00', startMin: 480, endMin: 720, isFirstTramo: true };
  }
  if (hour < 16) {
    return { label: '12:00 - 16:00', startMin: 720, endMin: 960, isFirstTramo: false };
  }
  return { label: '16:00 - 20:00', startMin: 960, endMin: 1200, isFirstTramo: false };
}

function parseTramoWindow(
  rawTramo: string,
  rawVisita: string,
  rawObs: string
): {
  label: string | null;
  startMin: number | null;
  endMin: number | null;
  isFirstTramo: boolean;
} {
  const combined = [rawTramo, rawVisita, rawObs].filter(Boolean).join(' | ');
  if (!combined) {
    return { label: null, startMin: null, endMin: null, isFirstTramo: false };
  }

  const upper = combined.toUpperCase();
  if (/TRAMO\s*1|1ER\s*TRAMO|PRIMER\s*TRAMO/.test(upper)) {
    return { label: '08:00 - 12:00', startMin: 480, endMin: 720, isFirstTramo: true };
  }
  if (/TRAMO\s*2|2DO\s*TRAMO|SEGUNDO\s*TRAMO/.test(upper)) {
    return { label: '12:00 - 16:00', startMin: 720, endMin: 960, isFirstTramo: false };
  }
  if (/TRAMO\s*3|3ER\s*TRAMO|TERCER\s*TRAMO/.test(upper)) {
    return { label: '16:00 - 20:00', startMin: 960, endMin: 1200, isFirstTramo: false };
  }

  const rangeMatch =
    rawTramo.match(/(\d{1,2})(?::(\d{2}))?\s*(?:-|–|a|al|hasta)\s*(\d{1,2})(?::(\d{2}))?/i) ||
    rawVisita.match(/(\d{1,2}):(\d{2})\s*(?:-|–|a|al)\s*(\d{1,2}):(\d{2})/i) ||
    rawObs.match(/\b(\d{1,2}):(\d{2})\s*(?:-|–|a)\s*(\d{1,2}):(\d{2})\b/i);

  if (rangeMatch) {
    const h1 = Number(rangeMatch[1]);
    if (h1 >= 6 && h1 <= 22) {
      return mapHourToHomologatedTramo(h1);
    }
  }

  if (/\b(MAÑANA|MANANA|TURNO\s*MAÑANA|TURNO\s*AM)\b/.test(upper)) {
    return { label: '08:00 - 12:00', startMin: 480, endMin: 720, isFirstTramo: true };
  }
  if (/\b(TARDE|TURNO\s*TARDE|TURNO\s*PM)\b/.test(upper)) {
    return { label: '12:00 - 16:00', startMin: 720, endMin: 960, isFirstTramo: false };
  }

  if (rawVisita) {
    const hm = parseHmToMinutes(rawVisita);
    if (hm && hm.minutes >= 360 && hm.minutes <= 1320) {
      return mapHourToHomologatedTramo(Math.floor(hm.minutes / 60));
    }
  }

  return { label: null, startMin: null, endMin: null, isFirstTramo: false };
}

function extractTimestampsFromHistory(rawHist: string): {
  arrival: { minutes: number; hm: string } | null;
  end: { minutes: number; hm: string } | null;
  lastChange: { minutes: number; hm: string } | null;
} {
  if (!rawHist) return { arrival: null, end: null, lastChange: null };

  const segments = rawHist.split(/[;\n|]+/).map((s) => s.trim()).filter(Boolean);
  let arrival: { minutes: number; hm: string } | null = null;
  let end: { minutes: number; hm: string } | null = null;
  let lastChange: { minutes: number; hm: string } | null = null;

  for (const seg of segments) {
    const hm = parseHmToMinutes(seg);
    if (!hm) continue;
    lastChange = hm;
    const up = seg.toUpperCase();
    if (!arrival && /INICIAD|PROCESO|EN\s*SITIO|LLEGAD|EJECUC|CAMINO|RUTA/.test(up)) {
      arrival = hm;
    }
    if (/FINALIZ|ATENDID|COMPLET|CERRAD|LIQUIDAD/.test(up)) {
      end = hm;
    }
  }

  return { arrival, end, lastChange };
}

// === SEGMENTO: MOTOR PRINCIPAL DE PRODUCTIVIDAD TÉCNICOS Y SECTORES (TODOS LOS ESTADOS, CERO WSP) ===
export async function queryTecnicosOperacion(
  startDate: string,
  endDate: string,
  service: string,
  searchQ: string,
  ignoreDates: string
) {
  const { todayYmd, nowMinutes, nowHm } = getLimaNow();
  const meta = await getScheduleColumnsMeta();

  let effStart = startDate;
  let effEnd = endDate;
  let rangeClamped = false;

  if (ignoreDates === 'true') {
    const d = new Date(`${todayYmd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 29);
    effStart = d.toISOString().slice(0, 10);
    effEnd = todayYmd;
    rangeClamped = true;
  }

  const whereClauses: string[] = [`v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?`];
  const params: any[] = [effStart, effEnd];

  const srvFilter = buildStrictOrderTypeSql(service, getServicioToTipoMap(), 'v.tipo_operacion');
  if (srvFilter.params.length > 0) {
    whereClauses.push(srvFilter.sql);
    params.push(...srvFilter.params);
  }

  if (searchQ) {
    const likeQ = `%${searchQ}%`;
    whereClauses.push(`(
      CAST(v.orden_id AS CHAR) LIKE ? OR
      v.ticket LIKE ? OR
      v.cliente LIKE ? OR
      v.ops_cuadrilla LIKE ? OR
      v.cuadrilla LIKE ? OR
      v.ops_partner LIKE ? OR
      v.partner LIKE ? OR
      v.sector_operativo LIKE ? OR
      v.ops_zona LIKE ?
    )`);
    params.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
  }

  const mfExtras: string[] = [];
  meta.mfTramoCols.forEach((c, i) => mfExtras.push(`CAST(v.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _mft_${i}`));
  meta.mfVisitaCols.forEach((c, i) => mfExtras.push(`CAST(v.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _mfv_${i}`));
  meta.mfArrivalCols.forEach((c, i) => mfExtras.push(`CAST(v.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _mfa_${i}`));
  meta.mfEndCols.forEach((c, i) => mfExtras.push(`CAST(v.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _mfe_${i}`));

  const virtualTipoSql = getVirtualTipoOperacionSql('v');

  const [baseRowsRes]: any = await pool.query(
    `
    SELECT
      v.orden_id,
      v.ticket,
      v.cliente,
      DATE_FORMAT(v.fecha_solicitud_dia, '%Y-%m-%d') AS fecha_sol,
      ${virtualTipoSql} AS servicio,
      COALESCE(NULLIF(TRIM(v.ops_estado), ''), NULLIF(TRIM(v.estado_ot), ''), 'SIN ESTADO') AS estado_raw,
      COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
      COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla_raw,
      COALESCE(NULLIF(TRIM(v.sector_operativo), ''), NULLIF(TRIM(v.ops_zona), ''), 'SIN SECTOR') AS sector_raw,
      v.distrito,
      v.ops_motivo_fin AS motivo_fin
      ${mfExtras.length > 0 ? `, ${mfExtras.join(', ')}` : ''}
    FROM mat_funnel_casos_360 v
    WHERE ${whereClauses.join(' AND ')}
    ORDER BY v.orden_id DESC
    LIMIT 40000
    `,
    params
  );

  const baseOrders: any[] = baseRowsRes || [];
  const orderIds = baseOrders.map((o) => Number(o.orden_id)).filter(Boolean);

  // Enriquecimiento por lotes indexados de tramos y horas de llegada (para volúmenes tácticos)
  const winMap = new Map<number, any>();
  const mobileLogMap = new Map<number, { minHm: string | null; maxHm: string | null }>();

  if (orderIds.length > 0 && orderIds.length <= 12000) {
    const wSelects: string[] = ['w.OrdenId AS _oid'];
    meta.wTramoCols.forEach((c, i) => wSelects.push(`CAST(w.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _wt_${i}`));
    meta.wVisitaCols.forEach((c, i) => wSelects.push(`CAST(w.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _wv_${i}`));
    meta.wArrivalCols.forEach((c, i) => wSelects.push(`CAST(w.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _wa_${i}`));
    meta.wEndCols.forEach((c, i) => wSelects.push(`CAST(w.\`${c.replace(/`/g, '``')}\` AS CHAR) AS _we_${i}`));
    if (meta.wHistCol) wSelects.push(`CAST(w.\`${meta.wHistCol.replace(/`/g, '``')}\` AS CHAR) AS _whist`);
    if (meta.wObsCol) wSelects.push(`CAST(w.\`${meta.wObsCol.replace(/`/g, '``')}\` AS CHAR) AS _wobs`);

    // === SEGMENTO: ENRIQUECIMIENTO EN OLEADAS PARALELAS ACOTADAS (CONCURRENCIA 3) ===
    const CHUNK = 1500;
    const CONCURRENCY = 3;
    const slices: number[][] = [];
    for (let i = 0; i < orderIds.length; i += CHUNK) {
      slices.push(orderIds.slice(i, i + CHUNK));
    }

    for (let w = 0; w < slices.length; w += CONCURRENCY) {
      const wave = slices.slice(w, w + CONCURRENCY);
      await Promise.all(
        wave.map(async (slice) => {
          const ph = slice.map(() => '?').join(',');
          await Promise.all([
            wSelects.length > 1
              ? pool
                  .query(
                    `SELECT ${wSelects.join(', ')} FROM vw_winordetraba w WHERE w.OrdenId IN (${ph})`,
                    slice
                  )
                  .then(([wRows]: any) => {
                    for (const wr of wRows || []) {
                      const oid = Number(wr._oid);
                      if (!winMap.has(oid)) winMap.set(oid, wr);
                    }
                  })
                  .catch(() => {
                    // Continuar si vista externa omite algún campo opcional
                  })
              : Promise.resolve(),
            pool
              .query(
                `
                SELECT
                  OrdenId AS oid,
                  TIME_FORMAT(MIN(updated_at), '%H:%i') AS min_hm,
                  TIME_FORMAT(MAX(updated_at), '%H:%i') AS max_hm
                FROM orden_tareas_fotos
                WHERE OrdenId IN (${ph})
                GROUP BY OrdenId
                `,
                slice
              )
              .then(([tRows]: any) => {
                for (const tr of tRows || []) {
                  mobileLogMap.set(Number(tr.oid), {
                    minHm: tr.min_hm || null,
                    maxHm: tr.max_hm || null,
                  });
                }
              })
              .catch(() => {
                // Tabla opcional
              }),
          ]);
        })
      );
    }
  }

  // === SEGMENTO: AGREGACIÓN COMPLETA DE ESTADOS POR UNIVERSO, SECTOR Y TÉCNICO ===
  const canonicalStateLabels = new Map<string, string>();
  const globalStatesMap = new Map<
    string,
    { estado: string; category: EstadoCategory; total: number; crewsSet: Set<string> }
  >();
  const sectorMap = new Map<
    string,
    {
      sector: string;
      crewsSet: Set<string>;
      total: number;
      sin_asignar: number;
      finalizadas: number;
      en_curso: number;
      pendientes: number;
      regestion: number;
      canceladas: number;
      estados: Record<string, number>;
    }
  >();
  const crewMap = new Map<string, any>();
  const tramoAggMap = new Map<
    string,
    {
      tramo: string;
      startMin: number;
      isFirstTramo: boolean;
      total: number;
      en_tramo: number;
      fuera_tramo: number;
      vencidas: number;
      en_ventana: number;
    }
  >();

  let ordenesSinCuadrilla = 0;
  let timestampVerifiedCount = 0;

  let globalTotalOrdenes = 0;
  let globalFinalizadas = 0;
  let globalEnCurso = 0;
  let globalPendientes = 0;
  let globalRegestion = 0;
  let globalCanceladas = 0;

  for (const o of baseOrders) {
    globalTotalOrdenes++;

    // Normalizar etiqueta del estado sin perder ni fusionar estados distintos
    const rawEstClean = String(o.estado_raw || '').trim().replace(/\s+/g, ' ') || 'SIN ESTADO';
    const estUpperKey = rawEstClean.toUpperCase();
    if (!canonicalStateLabels.has(estUpperKey)) {
      canonicalStateLabels.set(estUpperKey, rawEstClean);
    }
    const estadoLabel = canonicalStateLabels.get(estUpperKey)!;
    const category = classifyEstadoCategory(estadoLabel);

    if (category === 'FIN') globalFinalizadas++;
    else if (category === 'CURSO') globalEnCurso++;
    else if (category === 'REGESTION') globalRegestion++;
    else if (category === 'CANCEL') globalCanceladas++;
    else globalPendientes++;

    const rawCrew = String(o.cuadrilla_raw || '').trim();
    const upperCrew = rawCrew.toUpperCase();
    const isUnassigned =
      !rawCrew ||
      upperCrew === 'SIN ASIGNAR' ||
      upperCrew === 'SIN CUADRILLA' ||
      upperCrew === 'NO ASIGNADO' ||
      upperCrew === '-';

    const crewKey = isUnassigned ? 'SIN CUADRILLA ASIGNADA' : rawCrew;
    if (isUnassigned) ordenesSinCuadrilla++;

    const sectorClean = String(o.sector_raw || 'SIN SECTOR').trim().toUpperCase() || 'SIN SECTOR';
    const partnerClean = isUnassigned ? 'SIN ASIGNAR' : cleanPartnerName(o.partner_raw);

    // 1. Acumular Estado Global
    let stGlobal = globalStatesMap.get(estadoLabel);
    if (!stGlobal) {
      stGlobal = { estado: estadoLabel, category, total: 0, crewsSet: new Set() };
      globalStatesMap.set(estadoLabel, stGlobal);
    }
    stGlobal.total++;
    if (!isUnassigned) stGlobal.crewsSet.add(crewKey);

    // 2. Acumular Sector Operativo con TODOS los estados
    let secNode = sectorMap.get(sectorClean);
    if (!secNode) {
      secNode = {
        sector: sectorClean,
        crewsSet: new Set(),
        total: 0,
        sin_asignar: 0,
        finalizadas: 0,
        en_curso: 0,
        pendientes: 0,
        regestion: 0,
        canceladas: 0,
        estados: {},
      };
      sectorMap.set(sectorClean, secNode);
    }
    secNode.total++;
    if (isUnassigned) secNode.sin_asignar++;
    else secNode.crewsSet.add(crewKey);

    if (category === 'FIN') secNode.finalizadas++;
    else if (category === 'CURSO') secNode.en_curso++;
    else if (category === 'REGESTION') secNode.regestion++;
    else if (category === 'CANCEL') secNode.canceladas++;
    else secNode.pendientes++;
    secNode.estados[estadoLabel] = (secNode.estados[estadoLabel] || 0) + 1;

    // 3. Evaluar Horarios y Tramos
    const oid = Number(o.orden_id);
    const wRow = winMap.get(oid) || null;
    const mobRow = mobileLogMap.get(oid) || null;

    let rawTramo = '';
    for (let i = 0; i < meta.mfTramoCols.length; i++) {
      const v = cleanVal(o[`_mft_${i}`]);
      if (v) { rawTramo = v; break; }
    }
    if (!rawTramo && wRow) {
      for (let i = 0; i < meta.wTramoCols.length; i++) {
        const v = cleanVal(wRow[`_wt_${i}`]);
        if (v) { rawTramo = v; break; }
      }
    }

    let rawVisita = '';
    for (let i = 0; i < meta.mfVisitaCols.length; i++) {
      const v = cleanVal(o[`_mfv_${i}`]);
      if (v) { rawVisita = v; break; }
    }
    if (!rawVisita && wRow) {
      for (let i = 0; i < meta.wVisitaCols.length; i++) {
        const v = cleanVal(wRow[`_wv_${i}`]);
        if (v) { rawVisita = v; break; }
      }
    }

    let rawArr = '';
    for (let i = 0; i < meta.mfArrivalCols.length; i++) {
      const v = cleanVal(o[`_mfa_${i}`]);
      if (v) { rawArr = v; break; }
    }
    if (!rawArr && wRow) {
      for (let i = 0; i < meta.wArrivalCols.length; i++) {
        const v = cleanVal(wRow[`_wa_${i}`]);
        if (v) { rawArr = v; break; }
      }
    }

    let rawEnd = '';
    for (let i = 0; i < meta.mfEndCols.length; i++) {
      const v = cleanVal(o[`_mfe_${i}`]);
      if (v) { rawEnd = v; break; }
    }
    if (!rawEnd && wRow) {
      for (let i = 0; i < meta.wEndCols.length; i++) {
        const v = cleanVal(wRow[`_we_${i}`]);
        if (v) { rawEnd = v; break; }
      }
    }

    const histParsed = extractTimestampsFromHistory(cleanVal(wRow?._whist));
    const arrivalObj =
      parseHmToMinutes(rawArr) ||
      histParsed.arrival ||
      (mobRow?.minHm ? parseHmToMinutes(mobRow.minHm) : null);

    const endObj =
      parseHmToMinutes(rawEnd) ||
      histParsed.end ||
      (category === 'FIN' && mobRow?.maxHm ? parseHmToMinutes(mobRow.maxHm) : null);

    const lastActObj = endObj || histParsed.lastChange || arrivalObj;
    const tramoWin = parseTramoWindow(rawTramo, rawVisita, cleanVal(wRow?._wobs));

    let slaStatus:
      | 'EN_TRAMO'
      | 'FUERA_TRAMO'
      | 'SIN_LLEGADA_VENCIDA'
      | 'EN_VENTANA'
      | 'SIN_TRAMO' = 'SIN_TRAMO';
    let desvioMin: number | null = null;

    if (!isUnassigned && tramoWin.label && tramoWin.endMin !== null) {
      const isPastDay = o.fecha_sol < todayYmd;
      const isTodayExpired = o.fecha_sol === todayYmd && nowMinutes > tramoWin.endMin;

      if (arrivalObj) {
        timestampVerifiedCount++;
        if (arrivalObj.minutes <= tramoWin.endMin) {
          slaStatus = 'EN_TRAMO';
          desvioMin = 0;
        } else {
          slaStatus = 'FUERA_TRAMO';
          desvioMin = arrivalObj.minutes - tramoWin.endMin;
        }
      } else if (endObj && endObj.minutes <= tramoWin.endMin + 15) {
        timestampVerifiedCount++;
        slaStatus = 'EN_TRAMO';
        desvioMin = 0;
      } else if (category === 'FIN' || category === 'CURSO') {
        slaStatus = 'EN_TRAMO';
        desvioMin = 0;
      } else if (isPastDay || isTodayExpired || category === 'CANCEL' || category === 'REGESTION') {
        slaStatus = 'SIN_LLEGADA_VENCIDA';
      } else {
        slaStatus = 'EN_VENTANA';
      }

      let tNode = tramoAggMap.get(tramoWin.label);
      if (!tNode) {
        tNode = {
          tramo: tramoWin.label,
          startMin: tramoWin.startMin ?? 999,
          isFirstTramo: tramoWin.isFirstTramo,
          total: 0,
          en_tramo: 0,
          fuera_tramo: 0,
          vencidas: 0,
          en_ventana: 0,
        };
        tramoAggMap.set(tramoWin.label, tNode);
      }
      tNode.total++;
      if (slaStatus === 'EN_TRAMO') tNode.en_tramo++;
      else if (slaStatus === 'FUERA_TRAMO') tNode.fuera_tramo++;
      else if (slaStatus === 'SIN_LLEGADA_VENCIDA') tNode.vencidas++;
      else if (slaStatus === 'EN_VENTANA') tNode.en_ventana++;
    }

    // 4. Acumular Técnico / Cuadrilla con TODOS sus estados actuales
    let cNode = crewMap.get(crewKey);
    if (!cNode) {
      cNode = {
        cuadrilla: crewKey,
        is_unassigned: isUnassigned,
        partner: partnerClean,
        sectoresCounts: new Map<string, number>(),
        serviciosSet: new Set<string>(),
        total: 0,
        finalizadas: 0,
        en_curso: 0,
        agendadas: 0,
        regestion: 0,
        canceladas: 0,
        estados: {} as Record<string, number>,
        minStartMin: null as number | null,
        minStartHm: null as string | null,
        maxActMin: null as number | null,
        maxActHm: null as string | null,
        activeStartMin: null as number | null,
        activeOrderId: null as number | null,
        minDueTramoStartMin: null as number | null,
        duePendientesHoy: 0,
        futurePendientesHoy: 0,
        minFutureTramoStartMin: null as number | null,
        minFutureTramoLabel: null as string | null,
        primer_tramo_total: 0,
        primer_tramo_cumple: 0,
        primer_tramo_atraso: 0,
        primer_tramo_vencido: 0,
        tramo_evaluables: 0,
        tramo_cumple: 0,
        tramo_fuera: 0,
        tramo_vencido: 0,
        ordenes: [] as any[],
      };
      crewMap.set(crewKey, cNode);
    }

    cNode.total++;
    cNode.serviciosSet.add(o.servicio);
    cNode.sectoresCounts.set(sectorClean, (cNode.sectoresCounts.get(sectorClean) || 0) + 1);
    cNode.estados[estadoLabel] = (cNode.estados[estadoLabel] || 0) + 1;

    // === SEGMENTO: SEPARAR PENDIENTES YA EXIGIBLES VS PENDIENTES DE TRAMO FUTURO ===
    if (category === 'FIN') {
      cNode.finalizadas++;
    } else if (category === 'CURSO') {
      cNode.en_curso++;
    } else if (category === 'REGESTION') {
      cNode.regestion++;
    } else if (category === 'CANCEL') {
      cNode.canceladas++;
    } else {
      cNode.agendadas++;
      if (!isUnassigned) {
        const isFutureDay = o.fecha_sol > todayYmd;
        const isFutureSlotToday =
          o.fecha_sol === todayYmd &&
          tramoWin.startMin !== null &&
          nowMinutes < tramoWin.startMin - 15;

        if (isFutureDay || isFutureSlotToday) {
          cNode.futurePendientesHoy++;
          if (
            tramoWin.startMin !== null &&
            (cNode.minFutureTramoStartMin === null ||
              tramoWin.startMin < cNode.minFutureTramoStartMin)
          ) {
            cNode.minFutureTramoStartMin = tramoWin.startMin;
            cNode.minFutureTramoLabel = tramoWin.label;
          }
        } else {
          cNode.duePendientesHoy++;
          const dueStartMin = o.fecha_sol < todayYmd ? 480 : (tramoWin.startMin ?? 480);
          if (cNode.minDueTramoStartMin === null || dueStartMin < cNode.minDueTramoStartMin) {
            cNode.minDueTramoStartMin = dueStartMin;
          }
        }
      }
    }

    if (!isUnassigned) {
      if (arrivalObj && (cNode.minStartMin === null || arrivalObj.minutes < cNode.minStartMin)) {
        cNode.minStartMin = arrivalObj.minutes;
        cNode.minStartHm = arrivalObj.hm;
      }
      if (lastActObj && (cNode.maxActMin === null || lastActObj.minutes > cNode.maxActMin)) {
        cNode.maxActMin = lastActObj.minutes;
        cNode.maxActHm = lastActObj.hm;
      }
      if (category === 'CURSO') {
        cNode.activeOrderId = oid;
        const cursoRef = arrivalObj?.minutes ?? histParsed.lastChange?.minutes ?? null;
        if (
          cursoRef !== null &&
          (cNode.activeStartMin === null || cursoRef > cNode.activeStartMin)
        ) {
          cNode.activeStartMin = cursoRef;
        }
      }

      if (tramoWin.isFirstTramo) {
        cNode.primer_tramo_total++;
        if (slaStatus === 'EN_TRAMO') cNode.primer_tramo_cumple++;
        else if (slaStatus === 'FUERA_TRAMO') cNode.primer_tramo_atraso++;
        else if (slaStatus === 'SIN_LLEGADA_VENCIDA') cNode.primer_tramo_vencido++;
      }

      if (
        slaStatus === 'EN_TRAMO' ||
        slaStatus === 'FUERA_TRAMO' ||
        slaStatus === 'SIN_LLEGADA_VENCIDA'
      ) {
        cNode.tramo_evaluables++;
        if (slaStatus === 'EN_TRAMO') cNode.tramo_cumple++;
        else if (slaStatus === 'FUERA_TRAMO') cNode.tramo_fuera++;
        else cNode.tramo_vencido++;
      }
    }

    if (cNode.ordenes.length < 80) {
      cNode.ordenes.push({
        orden_id: oid,
        ticket: o.ticket || '-',
        cliente: o.cliente || 'Cliente WIN',
        fecha_sol: o.fecha_sol,
        servicio: o.servicio,
        sector: sectorClean,
        distrito: o.distrito || '-',
        estado_ot: estadoLabel,
        category,
        motivo_fin: cleanVal(o.motivo_fin) || null,
        tramo: tramoWin.label,
        is_first_tramo: tramoWin.isFirstTramo,
        tramo_start_min: tramoWin.startMin ?? 9999,
        hora_llegada: arrivalObj?.hm || null,
        hora_fin: endObj?.hm || null,
        sla_status: slaStatus,
        desvio_min: desvioMin,
      });
    }
  }

  // Ordenar columnas dinámicas de Estados (primero Finalizadas/En Curso/Pendientes/Regestión/Canceladas y por volumen)
  const categoryOrder: Record<EstadoCategory, number> = {
    FIN: 1,
    CURSO: 2,
    PEND: 3,
    REGESTION: 4,
    CANCEL: 5,
  };

  const allStates = Array.from(globalStatesMap.values())
    .map((s) => ({
      estado: s.estado,
      category: s.category,
      total: s.total,
      pct: globalTotalOrdenes > 0 ? Number(((s.total / globalTotalOrdenes) * 100).toFixed(1)) : 0,
      tecnicos_involucrados: s.crewsSet.size,
    }))
    .sort(
      (a, b) =>
        categoryOrder[a.category] - categoryOrder[b.category] || b.total - a.total
    );

  // Construir Matriz por Sector Operativo
  const bySector = Array.from(sectorMap.values())
    .map((sec) => {
      const tecActivos = sec.crewsSet.size;
      const ordenesConTec = sec.total - sec.sin_asignar;
      return {
        sector: sec.sector,
        tecnicos_activos: tecActivos,
        total: sec.total,
        sin_asignar: sec.sin_asignar,
        finalizadas: sec.finalizadas,
        en_curso: sec.en_curso,
        pendientes: sec.pendientes,
        regestion: sec.regestion,
        canceladas: sec.canceladas,
        ots_por_tecnico: tecActivos > 0 ? Number((ordenesConTec / tecActivos).toFixed(1)) : 0,
        fin_por_tecnico: tecActivos > 0 ? Number((sec.finalizadas / tecActivos).toFixed(1)) : 0,
        efectividad_pct: sec.total > 0 ? Number(((sec.finalizadas / sec.total) * 100).toFixed(1)) : 0,
        estados: sec.estados,
      };
    })
    .sort((a, b) => b.total - a.total);

  // Construir Matriz de Productividad de Técnicos / Cuadrillas
  const isLiveToday = effEnd >= todayYmd;
  const crewsList: any[] = [];
  const partnerMap = new Map<string, any>();
  const allPartnersSet = new Set<string>();

  let totalRealCrews = 0;
  let kpiAsistencia = 0;
  let kpiSinMovimiento = 0;
  let kpiOrdenesRetenidasSinMov = 0;
  let kpiParadas = 0;
  let kpiProgramadas = 0;
  let kpiEnEjecucion = 0;
  let kpiCompletadas = 0;
  let kpiSoloQuiebres = 0;

  let globalPrimerTramoEval = 0;
  let globalPrimerTramoCumple = 0;
  let globalTramoEval = 0;
  let globalTramoCumple = 0;
  let globalTramoFuera = 0;
  let globalTramoVencido = 0;

  for (const c of crewMap.values()) {
    let mainSector = 'SIN SECTOR';
    let maxSecCnt = 0;
    c.sectoresCounts.forEach((cnt: number, secName: string) => {
      if (cnt > maxSecCnt) {
        maxSecCnt = cnt;
        mainSector = secName;
      }
    });

    const sectoresList = Array.from(c.sectoresCounts.keys());

    let estadoOperativo:
      | 'SIN_MOVIMIENTO'
      | 'PARADA'
      | 'PROGRAMADA'
      | 'EN_EJECUCION'
      | 'COMPLETADA'
      | 'SOLO_QUIEBRES'
      | 'SIN_ASIGNAR' = 'EN_EJECUCION';
    let motivoParada: string | null = null;
    let minutosInactividad: number | null = null;
    let minutosEnEstado: number | null = null;
    let tiempoEstadoLabel: string | null = null;
    let tieneAsistencia = false;

    const fmtElapsed = (mins: number): string => {
      if (mins < 60) return `${mins}m`;
      const h = Math.floor(mins / 60);
      const m = mins % 60;
      return m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
    };

    // === SEGMENTO: CLASIFICACIÓN OPERATIVA Y CÁLCULO DE TIEMPO EN ESTADO ===
    if (c.is_unassigned) {
      estadoOperativo = 'SIN_ASIGNAR';
      motivoParada = `${c.total} órdenes en bolsa sin técnico asignado`;
    } else {
      totalRealCrews++;
      allPartnersSet.add(c.partner);
      const salioACampo = c.finalizadas > 0 || c.en_curso > 0 || c.minStartMin !== null;
      const soloTieneTramoFuturo =
        c.agendadas > 0 && c.duePendientesHoy === 0 && c.futurePendientesHoy > 0;

      tieneAsistencia = salioACampo || soloTieneTramoFuturo;

      if (!salioACampo) {
        if (soloTieneTramoFuturo) {
          estadoOperativo = 'PROGRAMADA';
          const waitMin =
            isLiveToday && c.minFutureTramoStartMin !== null
              ? Math.max(0, c.minFutureTramoStartMin - nowMinutes)
              : null;
          minutosEnEstado = waitMin;
          tiempoEstadoLabel =
            waitMin !== null && waitMin > 0
              ? `En ${fmtElapsed(waitMin)}`
              : c.minFutureTramoLabel || 'Próx. tramo';
          motivoParada = `Agenda programada para tramo ${c.minFutureTramoLabel || 'posterior'} (${c.futurePendientesHoy} OTs)`;
          kpiAsistencia++;
          kpiProgramadas++;
        } else if (c.duePendientesHoy > 0) {
          estadoOperativo = 'SIN_MOVIMIENTO';
          const refDueStart = c.minDueTramoStartMin ?? 480;
          if (isLiveToday && nowMinutes >= refDueStart) {
            minutosEnEstado = Math.max(1, nowMinutes - refDueStart);
            tiempoEstadoLabel = fmtElapsed(minutosEnEstado);
          }
          motivoParada = `Sin salida a campo (${c.duePendientesHoy} ${
            c.duePendientesHoy === 1 ? 'pendiente exigible' : 'pendientes exigibles'
          })`;
          kpiSinMovimiento++;
          kpiOrdenesRetenidasSinMov += c.duePendientesHoy;
        } else {
          estadoOperativo = 'SOLO_QUIEBRES';
          motivoParada =
            c.regestion > 0 && c.canceladas === 0
              ? `Sin pendientes por gestionar (${c.regestion} en Regestión)`
              : `Sin pendientes por gestionar (${c.regestion + c.canceladas} regest./cancel.)`;
          kpiSoloQuiebres++;
        }
      } else {
        kpiAsistencia++;
        const refLastAct = c.maxActMin ?? c.minStartMin;
        const idleSinceLastMin =
          isLiveToday && c.en_curso === 0 && refLastAct !== null
            ? Math.max(1, nowMinutes - refLastAct)
            : null;

        if (c.en_curso > 0) {
          estadoOperativo = 'EN_EJECUCION';
          const refCurso = c.activeStartMin ?? c.maxActMin ?? c.minStartMin;
          if (isLiveToday && refCurso !== null && nowMinutes >= refCurso) {
            minutosEnEstado = Math.max(1, nowMinutes - refCurso);
            tiempoEstadoLabel = fmtElapsed(minutosEnEstado);
          }
          kpiEnEjecucion++;
        } else if (c.duePendientesHoy > 0) {
          estadoOperativo = 'PARADA';
          minutosInactividad = idleSinceLastMin;
          minutosEnEstado = idleSinceLastMin;
          if (idleSinceLastMin !== null) {
            tiempoEstadoLabel = fmtElapsed(idleSinceLastMin);
          }
          motivoParada =
            idleSinceLastMin !== null && idleSinceLastMin > 0
              ? `Detenida hace ${fmtElapsed(idleSinceLastMin)} (${c.duePendientesHoy} pendientes)`
              : `Con ${c.duePendientesHoy} OT pendientes exigibles sin activar en ruta`;
          kpiParadas++;
        } else if (c.futurePendientesHoy > 0) {
          estadoOperativo = 'PROGRAMADA';
          const waitMin =
            isLiveToday && c.minFutureTramoStartMin !== null
              ? Math.max(0, c.minFutureTramoStartMin - nowMinutes)
              : null;
          minutosEnEstado = idleSinceLastMin ?? waitMin;
          tiempoEstadoLabel =
            waitMin !== null && waitMin > 0
              ? `En ${fmtElapsed(waitMin)}`
              : idleSinceLastMin !== null
                ? fmtElapsed(idleSinceLastMin)
                : null;
          motivoParada = `En espera de tramo ${c.minFutureTramoLabel || ''} (${c.futurePendientesHoy} OTs)`;
          kpiProgramadas++;
        } else {
          estadoOperativo = 'COMPLETADA';
          minutosEnEstado = idleSinceLastMin;
          if (idleSinceLastMin !== null) {
            tiempoEstadoLabel = `Hace ${fmtElapsed(idleSinceLastMin)}`;
          } else if (c.maxActHm) {
            tiempoEstadoLabel = c.maxActHm;
          }
          kpiCompletadas++;
        }
      }
    }

    const cerradas = c.finalizadas + c.canceladas + c.regestion;
    const avancePct = c.total > 0 ? Number(((cerradas / c.total) * 100).toFixed(1)) : 0;
    const efectividadPct = c.total > 0 ? Number(((c.finalizadas / c.total) * 100).toFixed(1)) : 0;

    const ptEval = c.primer_tramo_cumple + c.primer_tramo_atraso + c.primer_tramo_vencido;
    const primerTramoPct =
      ptEval > 0 ? Number(((c.primer_tramo_cumple / ptEval) * 100).toFixed(1)) : null;

    const tramoPct =
      c.tramo_evaluables > 0
        ? Number(((c.tramo_cumple / c.tramo_evaluables) * 100).toFixed(1))
        : null;

    if (!c.is_unassigned) {
      globalPrimerTramoEval += ptEval;
      globalPrimerTramoCumple += c.primer_tramo_cumple;
      globalTramoEval += c.tramo_evaluables;
      globalTramoCumple += c.tramo_cumple;
      globalTramoFuera += c.tramo_fuera;
      globalTramoVencido += c.tramo_vencido;

      let pNode = partnerMap.get(c.partner);
      if (!pNode) {
        pNode = {
          partner: c.partner,
          cuadrillas_carga: 0,
          asistencia: 0,
          sin_movimiento: 0,
          paradas: 0,
          en_ejecucion: 0,
          completadas: 0,
          total_ordenes: 0,
          finalizadas: 0,
          pt_eval: 0,
          pt_cumple: 0,
          tramo_eval: 0,
          tramo_cumple: 0,
        };
        partnerMap.set(c.partner, pNode);
      }
      pNode.cuadrillas_carga++;
      if (tieneAsistencia) pNode.asistencia++;
      if (estadoOperativo === 'SIN_MOVIMIENTO') pNode.sin_movimiento++;
      if (estadoOperativo === 'PARADA') pNode.paradas++;
      if (estadoOperativo === 'EN_EJECUCION') pNode.en_ejecucion++;
      if (estadoOperativo === 'COMPLETADA') pNode.completadas++;
      pNode.total_ordenes += c.total;
      pNode.finalizadas += c.finalizadas;
      pNode.pt_eval += ptEval;
      pNode.pt_cumple += c.primer_tramo_cumple;
      pNode.tramo_eval += c.tramo_evaluables;
      pNode.tramo_cumple += c.tramo_cumple;
    }

    c.ordenes.sort(
      (a: any, b: any) => a.tramo_start_min - b.tramo_start_min || b.orden_id - a.orden_id
    );

    crewsList.push({
      cuadrilla: c.cuadrilla,
      is_unassigned: c.is_unassigned,
      partner: c.partner,
      zona: mainSector,
      sectores: sectoresList,
      servicios: Array.from(c.serviciosSet),
      tiene_asistencia: tieneAsistencia,
      estado_operativo: estadoOperativo,
      motivo_parada: motivoParada,
      minutos_inactividad: minutosInactividad,
      minutos_en_estado: minutosEnEstado,
      tiempo_estado_label: tiempoEstadoLabel,
      primer_inicio_hm: c.minStartHm,
      ultima_actividad_hm: c.maxActHm,
      total: c.total,
      finalizadas: c.finalizadas,
      en_curso: c.en_curso,
      agendadas: c.agendadas,
      regestion: c.regestion,
      canceladas: c.canceladas,
      estados: c.estados,
      avance_pct: avancePct,
      efectividad_pct: efectividadPct,
      primer_tramo_total: c.primer_tramo_total,
      primer_tramo_cumple: c.primer_tramo_cumple,
      primer_tramo_pct: primerTramoPct,
      tramo_evaluables: c.tramo_evaluables,
      tramo_cumple: c.tramo_cumple,
      tramo_fuera: c.tramo_fuera,
      tramo_vencido: c.tramo_vencido,
      tramo_pct: tramoPct,
      ordenes: c.ordenes,
    });
  }

  // Ordenar técnicos por productividad/volumen (dejando la bolsa sin asignar al final)
  crewsList.sort((a, b) => {
    if (a.is_unassigned !== b.is_unassigned) return a.is_unassigned ? 1 : -1;
    return b.finalizadas - a.finalizadas || b.total - a.total;
  });

  const ordenesAsignadas = globalTotalOrdenes - ordenesSinCuadrilla;

  return {
    ok: true,
    meta: {
      effectiveStartDate: effStart,
      effectiveEndDate: effEnd,
      rangeClamped,
      limaHoraCorte: nowHm,
      ordenesSinCuadrilla,
      timestampVerifiedCount,
    },
    kpis: {
      total_ordenes: globalTotalOrdenes,
      ordenes_asignadas: ordenesAsignadas,
      ordenes_sin_asignar: ordenesSinCuadrilla,
      cuadrillas_con_carga: totalRealCrews,
      cuadrillas_asistencia: kpiAsistencia,
      asistencia_pct:
        totalRealCrews > 0 ? Number(((kpiAsistencia / totalRealCrews) * 100).toFixed(1)) : 0,
      partners_activos: allPartnersSet.size,
      sectores_activos: bySector.length,
      cuadrillas_sin_movimiento: kpiSinMovimiento,
      ordenes_retenidas_sin_mov: kpiOrdenesRetenidasSinMov,
      cuadrillas_paradas: kpiParadas,
      cuadrillas_programadas: kpiProgramadas,
      cuadrillas_en_ejecucion: kpiEnEjecucion,
      cuadrillas_completadas: kpiCompletadas,
      cuadrillas_solo_quiebres: kpiSoloQuiebres,
      total_finalizadas: globalFinalizadas,
      total_en_curso: globalEnCurso,
      total_agendadas: globalPendientes,
      total_regestion: globalRegestion,
      total_canceladas: globalCanceladas,
      efectividad_global_pct:
        globalTotalOrdenes > 0
          ? Number(((globalFinalizadas / globalTotalOrdenes) * 100).toFixed(1))
          : 0,
      avance_global_pct:
        globalTotalOrdenes > 0
          ? Number(
              (((globalFinalizadas + globalCanceladas + globalRegestion) / globalTotalOrdenes) * 100).toFixed(1)
            )
          : 0,
      prod_carga_por_tecnico:
        totalRealCrews > 0 ? Number((ordenesAsignadas / totalRealCrews).toFixed(1)) : 0,
      prod_fin_por_tecnico:
        totalRealCrews > 0 ? Number((globalFinalizadas / totalRealCrews).toFixed(1)) : 0,
      primer_tramo_eval: globalPrimerTramoEval,
      primer_tramo_cumple: globalPrimerTramoCumple,
      primer_tramo_pct:
        globalPrimerTramoEval > 0
          ? Number(((globalPrimerTramoCumple / globalPrimerTramoEval) * 100).toFixed(1))
          : 0,
      tramo_eval: globalTramoEval,
      tramo_cumple: globalTramoCumple,
      tramo_fuera: globalTramoFuera,
      tramo_vencido: globalTramoVencido,
      cumplimiento_tramo_pct:
        globalTramoEval > 0
          ? Number(((globalTramoCumple / globalTramoEval) * 100).toFixed(1))
          : 0,
    },
    allStates,
    bySector,
    byTramo: Array.from(tramoAggMap.values())
      .map((t) => {
        const evalCnt = t.en_tramo + t.fuera_tramo + t.vencidas;
        return {
          ...t,
          cumplimiento_pct: evalCnt > 0 ? Number(((t.en_tramo / evalCnt) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => a.startMin - b.startMin),
    byPartner: Array.from(partnerMap.values())
      .map((p) => ({
        partner: p.partner,
        cuadrillas_carga: p.cuadrillas_carga,
        asistencia: p.asistencia,
        asistencia_pct:
          p.cuadrillas_carga > 0 ? Number(((p.asistencia / p.cuadrillas_carga) * 100).toFixed(1)) : 0,
        sin_movimiento: p.sin_movimiento,
        paradas: p.paradas,
        en_ejecucion: p.en_ejecucion,
        completadas: p.completadas,
        total_ordenes: p.total_ordenes,
        finalizadas: p.finalizadas,
        ots_por_tecnico:
          p.cuadrillas_carga > 0 ? Number((p.total_ordenes / p.cuadrillas_carga).toFixed(1)) : 0,
        fin_por_tecnico:
          p.cuadrillas_carga > 0 ? Number((p.finalizadas / p.cuadrillas_carga).toFixed(1)) : 0,
        avance_pct:
          p.total_ordenes > 0 ? Number(((p.finalizadas / p.total_ordenes) * 100).toFixed(1)) : 0,
        primer_tramo_pct:
          p.pt_eval > 0 ? Number(((p.pt_cumple / p.pt_eval) * 100).toFixed(1)) : 0,
        cumplimiento_tramo_pct:
          p.tramo_eval > 0 ? Number(((p.tramo_cumple / p.tramo_eval) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.total_ordenes - a.total_ordenes),
    crews: crewsList,
  };
}