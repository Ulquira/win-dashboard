import { pool } from '../config/db';
import {
  buildStrictOrderTypeSql,
  classifyOrderServiceType,
  cleanPartnerName,
} from '../domain/index';
import { getServicioToTipoMap, loadTipoServicioCacheIfNeeded } from './matFunnel.sync';
import { parseChronologicalMessages } from '../routes/efficiency';

// === SEGMENTO: TIPOS DEL ASISTENTE CONVERSACIONAL DE CHATS ===
export interface AssistantHistoryItem {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssistantOrderCitation {
  orden_id: number;
  ticket: string;
  cod_segui?: string;
  documento_dni?: string;
  cliente: string;
  telefono: string;
  fecha_fmt: string;
  tipo_operacion: string;
  sector_operativo: string;
  distrito: string;
  partner: string;
  cuadrilla: string;
  estado_ot: string;
  gravedad: string | null;
  motivo_homologado: string | null;
  responsable_quiebre: string | null;
  accion_recomendada: string | null;
  resumen_ejecutivo: string | null;
  es_sos: boolean;
  num_mensajes: number;
  snippet: string;
}

export interface AssistantQueryInput {
  message: string;
  history: AssistantHistoryItem[];
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  serviceScope: string;
}

export interface AssistantQueryOutput {
  ok: true;
  answer: string;
  citations: AssistantOrderCitation[];
  toolsUsed: string[];
}

const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (
  process.env.GEMINI_ASSISTANT_MODEL ||
  process.env.GEMINI_MODEL ||
  'gemini-2.5-flash'
).trim();

// === SEGMENTO: FECHA ACTUAL EN ZONA HORARIA PERÚ (AMERICA/LIMA) ===
function getLimaReferenceDates(): { today: string; yesterday: string; last7Days: string } {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Lima',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const now = new Date();
  const today = fmt.format(now);
  const yDate = new Date(now.getTime() - 86400000);
  const wDate = new Date(now.getTime() - 6 * 86400000);
  return {
    today,
    yesterday: fmt.format(yDate),
    last7Days: fmt.format(wDate),
  };
}

// === SEGMENTO: EXTRACTOR DETERMINISTA DE DNI, CÓD.SEGUI, ORDEN, TICKET O CELULAR ===
function extractIdentifierCandidates(
  message: string,
  history: AssistantHistoryItem[]
): string[] {
  const regex = /\b[A-Za-z0-9_-]{6,20}\b/g;
  const extractFromText = (txt: string): string[] =>
    (txt.match(regex) || [])
      .map((t) => t.replace(/^#/, '').trim())
      .filter((t) => /\d{6,}/.test(t) && !/^\d{4}-\d{2}-\d{2}$/.test(t));

  const direct = extractFromText(message);
  if (direct.length > 0) {
    return Array.from(new Set(direct)).slice(0, 4);
  }

  if (
    message.trim().length <= 60 &&
    /\b(dni|documento|cod|c[oó]digo|orden|ticket|celular|tel[eé]fono)\b/i.test(message)
  ) {
    const recentUserMsgs = [...history]
      .reverse()
      .filter((h) => h.role === 'user')
      .slice(0, 2);
    for (const m of recentUserMsgs) {
      const prev = extractFromText(m.content);
      if (prev.length > 0) {
        return Array.from(new Set(prev)).slice(0, 4);
      }
    }
  }

  return [];
}

// === SEGMENTO: MAPA DE SINÓNIMOS SEMÁNTICOS PARA CHATS NO AUDITADOS ===
const MOTIVO_SYNONYMS: Record<string, string[]> = {
  TECNICO_NO_LLEGO: [
    'no llego',
    'no llegó',
    'no vino',
    'no se presento',
    'no asistio',
    'esperando',
    'plantado',
  ],
  DEMORA_TECNICO: ['demora', 'tarde', 'retraso', 'a que hora', 'no llega', 'fuera de horario'],
  HORARIO_LLEGADA: ['hora', 'horario', 'turno', 'rango', 'cuando llegan', 'llegada'],
  CAMBIO_FECHA_CITA: ['reprogram', 'cambiar fecha', 'otro dia', 'postergar', 'mover cita'],
  CANCELACION_SERVICIO: ['cancelar', 'anular', 'baja', 'desistir', 'ya no quiero'],
  PROBLEMA_INSTALACION: [
    'averia',
    'avería',
    'sin internet',
    'router',
    'cable',
    'luz roja',
    'falla',
    'lento',
  ],
};

const RELATED_MOTIVOS: Record<string, string[]> = {
  TECNICO_NO_LLEGO: ['TECNICO_NO_LLEGO', 'DEMORA_TECNICO'],
  DEMORA_TECNICO: ['DEMORA_TECNICO', 'TECNICO_NO_LLEGO', 'HORARIO_LLEGADA'],
};

// === SEGMENTO: RESOLUTOR UNIVERSAL PARALELO (MAT_FUNNEL + VW_WINORDETRABA + MANTRA + LOGS_CHAT) ===
async function resolveUniversalOrderIds(rawTokens: (string | number)[]): Promise<number[]> {
  const cleanTokens = Array.from(
    new Set(
      rawTokens
        .map((t) => String(t ?? '').trim().replace(/^#/, '').trim())
        .filter((t) => t.length >= 4 && t.length <= 30)
    )
  ).slice(0, 5);

  if (cleanTokens.length === 0) return [];

  const foundIds = new Set<number>();

  for (const tok of cleanTokens) {
    const digitsOnly = tok.replace(/\D/g, '');
    const isNumeric = /^\d+$/.test(tok);
    const phone9 = digitsOnly.length >= 9 ? digitsOnly.slice(-9) : '';
    const phone51 = phone9 ? `51${phone9}` : '';

    const mfConds: string[] = [
      `v.ticket = ?`,
      `TRIM(v.ops_num_doc) = ?`,
      `TRIM(v.ops_codi_segui_clien) = ?`,
      `TRIM(v.ops_codi_clien) = ?`,
    ];
    const mfParams: any[] = [tok, tok, tok, tok];

    if (isNumeric && tok.length <= 12) {
      mfConds.unshift(`v.orden_id = ?`);
      mfParams.unshift(Number(tok));
    }
    if (digitsOnly.length >= 7 && digitsOnly !== tok) {
      mfConds.push(
        `TRIM(v.ops_num_doc) = ?`,
        `TRIM(v.ops_codi_segui_clien) = ?`,
        `TRIM(v.ops_codi_clien) = ?`
      );
      mfParams.push(digitsOnly, digitsOnly, digitsOnly);
    }
    if (phone9) {
      mfConds.push(`v.telefono = ?`, `v.telefono = ?`, `v.telefono LIKE ?`);
      mfParams.push(phone9, phone51, `%${phone9}`);
    }

    const winUnions: string[] = [
      `SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.\`Número Documento\` = ?`,
      `SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.CodiSegui = ?`,
      `SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.CodiSeguiClien = ?`,
      `SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.CodiClien = ?`,
    ];
    const winParams: any[] = [tok, tok, tok, tok];

    if (isNumeric && tok.length <= 12) {
      winUnions.unshift(`SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.OrdenId = ?`);
      winParams.unshift(Number(tok));
    }
    if (phone9) {
      winUnions.push(
        `SELECT w.OrdenId AS orden_id FROM vw_winordetraba w WHERE w.TeleMovilNume LIKE ?`
      );
      winParams.push(`%${phone9}`);
    }

    const [mfHits, winHits, mantraHits, logHits]: any = await Promise.all([
      pool
        .query(
          `SELECT v.orden_id FROM mat_funnel_casos_360 v WHERE ${mfConds.join(' OR ')} ORDER BY v.orden_id DESC LIMIT 6`,
          mfParams
        )
        .catch(() => [[]]),
      pool
        .query(
          `SELECT orden_id FROM (${winUnions.join(' UNION ')}) AS u_win ORDER BY orden_id DESC LIMIT 6`,
          winParams
        )
        .catch(() => [[]]),
      pool
        .query(
          `
          SELECT h.orden_id
          FROM historial_chats_mantra h
          WHERE h.orden_id IS NOT NULL AND (
            ${isNumeric && tok.length <= 12 ? 'h.orden_id = ? OR ' : ''}
            h.ticket = ?
            ${phone9 ? 'OR h.phone LIKE ?' : ''}
          )
          ORDER BY h.orden_id DESC
          LIMIT 6
          `,
          [
            ...(isNumeric && tok.length <= 12 ? [Number(tok)] : []),
            tok,
            ...(phone9 ? [`%${phone9}`] : []),
          ]
        )
        .catch(() => [[]]),
      pool
        .query(
          `
          SELECT lc.orden_id
          FROM logs_chat lc
          WHERE lc.orden_id IS NOT NULL AND (
            ${isNumeric && tok.length <= 12 ? 'lc.orden_id = ? OR ' : ''}
            lc.codisegui = ?
            ${phone9 ? 'OR lc.phone LIKE ?' : ''}
          )
          ORDER BY lc.id DESC
          LIMIT 6
          `,
          [
            ...(isNumeric && tok.length <= 12 ? [Number(tok)] : []),
            tok,
            ...(phone9 ? [`%${phone9}`] : []),
          ]
        )
        .catch(() => [[]]),
    ]);

    for (const r of mfHits?.[0] || []) {
      if (r?.orden_id) foundIds.add(Number(r.orden_id));
    }
    for (const r of winHits?.[0] || []) {
      if (r?.orden_id) foundIds.add(Number(r.orden_id));
    }
    for (const r of mantraHits?.[0] || []) {
      if (r?.orden_id) foundIds.add(Number(r.orden_id));
    }
    for (const r of logHits?.[0] || []) {
      if (r?.orden_id) foundIds.add(Number(r.orden_id));
    }
  }

  return Array.from(foundIds).slice(0, 6);
}

// === SEGMENTO: DECLARACIÓN DE HERRAMIENTAS (TOOLS) PARA GEMINI ===
const ASSISTANT_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'get_chat_audit_stats',
        description:
          'Obtiene panorama general, conteos, rankings por partner, motivos, responsables, gravedades y alertas SOS/SLA en vivo.',
        parameters: {
          type: 'OBJECT',
          properties: {
            partner: { type: 'STRING' },
            customStartDate: { type: 'STRING' },
            customEndDate: { type: 'STRING' },
            soloSos: { type: 'BOOLEAN' },
            useAllDates: { type: 'BOOLEAN' },
          },
        },
      },
      {
        name: 'search_conversations',
        description:
          'Busca conversaciones en WhatsApp Mantra, Chat Web SOS (logs_chat) y Auditorías IA. Usa keywordGroups cuando el caso requiera cumplir VARIAS condiciones simultáneas (ej. [["iniciado", "en proceso", "camino", "instalando"], ["no llegó", "no llego", "no vino", "aún no"], ["enlace", "link", "web", "app", "tracking", "seguimiento"]]), o keywords para coincidencia amplia.',
        parameters: {
          type: 'OBJECT',
          properties: {
            keywords: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description:
                'Lista de palabras clave o sinónimos cortos a buscar con lógica OR cuando no haya grupos obligatorios.',
            },
            keywordGroups: {
              type: 'ARRAY',
              items: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              description:
                'Grupos de sinónimos que deben cumplirse EN CONJUNTO (AND entre grupos, OR dentro de cada grupo). Ideal para patrones compuestos como estado iniciado/en proceso + reclamo de no llegada + enlace/web/app.',
            },
            partner: { type: 'STRING' },
            gravedades: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: ['CRITICA', 'ALTA', 'MEDIA', 'BAJA'] },
            },
            motivos: {
              type: 'ARRAY',
              items: {
                type: 'STRING',
                enum: [
                  'HORARIO_LLEGADA',
                  'DEMORA_TECNICO',
                  'TECNICO_NO_LLEGO',
                  'CAMBIO_FECHA_CITA',
                  'CONSULTA_ESTADO_OT',
                  'PROBLEMA_INSTALACION',
                  'VALIDACION_DATOS_TECNICO',
                  'CANCELACION_SERVICIO',
                  'SIN_RESPUESTA_CLIENTE',
                  'OTRO',
                ],
              },
            },
            responsable: {
              type: 'STRING',
              enum: ['PARTNER_CAMPO', 'ASESOR_MANTRA', 'BOT_FLUJO', 'CLIENTE', 'NINGUNO'],
            },
            accion: {
              type: 'STRING',
              enum: [
                'ESCALAR_PARTNER',
                'CONTACTAR_URGENTE',
                'REPROGRAMAR_VISITA',
                'RETENER_CANCELACION',
                'MEJORAR_PROTOCOLO_ASESOR',
                'NO_ACCIONAR',
              ],
            },
            includeLiveUnaudited: { type: 'BOOLEAN' },
            customStartDate: { type: 'STRING' },
            customEndDate: { type: 'STRING' },
            soloSos: { type: 'BOOLEAN' },
            useAllDates: { type: 'BOOLEAN' },
            limit: { type: 'INTEGER' },
          },
        },
      },
      {
        name: 'get_order_chat_transcript',
        description:
          'Busca la ficha completa y lee toda la conversación real (WhatsApp Mantra + Chat Web SOS) usando CUALQUIER dato del cliente: DNI / Número de Documento, Cód.Segui (CodiSegui), N° de Orden (orden_id), Ticket o Celular/Teléfono.',
        parameters: {
          type: 'OBJECT',
          properties: {
            identifiers: {
              type: 'ARRAY',
              items: { type: 'STRING' },
              description:
                'Lista de DNI, documentos, Cód.Segui, números de orden, tickets o teléfonos (ej. ["48343396"], ["23008304"]).',
            },
          },
          required: ['identifiers'],
        },
      },
    ],
  },
];

// === SEGMENTO: CONSTRUCTOR DE FILTROS SEGUROS CON SOPORTE DE FECHA DE ACTIVIDAD DE CHAT ===
function buildDateAndRoleScope(params: {
  ctx: AssistantQueryInput;
  customStartDate?: string;
  customEndDate?: string;
  useAllDates?: boolean;
  includeChatActivityDate?: boolean;
}) {
  const where: string[] = [];
  const sqlParams: any[] = [];

  const cleanCustomStart =
    params.customStartDate && /^\d{4}-\d{2}-\d{2}$/.test(params.customStartDate.trim())
      ? params.customStartDate.trim()
      : '';
  const cleanCustomEnd =
    params.customEndDate && /^\d{4}-\d{2}-\d{2}$/.test(params.customEndDate.trim())
      ? params.customEndDate.trim()
      : cleanCustomStart;

  const hasCustomRange = Boolean(cleanCustomStart && cleanCustomEnd);
  const effStart = hasCustomRange ? cleanCustomStart : params.ctx.startDate;
  const effEnd = hasCustomRange ? cleanCustomEnd : params.ctx.endDate;

  if (!params.useAllDates && (hasCustomRange || (!params.ctx.ignoreDates && effStart && effEnd))) {
    if (params.includeChatActivityDate) {
      where.push(`(
        (v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?)
        OR (lc.updated_at >= CONCAT(?, ' 00:00:00') AND lc.updated_at <= CONCAT(?, ' 23:59:59'))
        OR (a.analyzed_at >= CONCAT(?, ' 00:00:00') AND a.analyzed_at <= CONCAT(?, ' 23:59:59'))
      )`);
      sqlParams.push(effStart, effEnd, effStart, effEnd, effStart, effEnd);
    } else {
      where.push(`v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?`);
      sqlParams.push(effStart, effEnd);
    }
  }

  const srvFilter = buildStrictOrderTypeSql(
    params.ctx.serviceScope,
    getServicioToTipoMap(),
    'v.tipo_operacion'
  );
  if (srvFilter.params.length > 0) {
    where.push(srvFilter.sql);
    sqlParams.push(...srvFilter.params);
  }

  return {
    where,
    sqlParams,
    appliedRangeLabel: params.useAllDates
      ? 'TODO_EL_HISTORIAL'
      : hasCustomRange || !params.ctx.ignoreDates
        ? `${effStart} al ${effEnd}`
        : 'TODO_EL_HISTORIAL',
  };
}

// === SEGMENTO: EJECUTOR SQL TOOL 1 - PANORAMA Y ESTADÍSTICAS COMPLETAS ===
async function execGetChatAuditStats(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { where, sqlParams, appliedRangeLabel } = buildDateAndRoleScope({
    ctx,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
    includeChatActivityDate: Boolean(args.customStartDate),
  });

  if (args.soloSos) {
    where.push(`(
      UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE')
      OR lc.orden_id IS NOT NULL
    )`);
  }

  if (args.partner && String(args.partner).trim()) {
    const pLike = `%${String(args.partner).trim()}%`;
    where.push(`(v.ops_partner LIKE ? OR v.partner LIKE ? OR a.partner LIKE ?)`);
    sqlParams.push(pLike, pLike, pLike);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const latestLcJoin = `
    LEFT JOIN (
      SELECT l1.orden_id, l1.motivo, l1.estado_chat, l1.updated_at
      FROM logs_chat l1
      INNER JOIN (SELECT orden_id, MAX(id) AS max_id FROM logs_chat GROUP BY orden_id) l2
        ON l1.id = l2.max_id
    ) lc ON lc.orden_id = v.orden_id
  `;

  const [universeRes, summaryRes, byPartnerRes, byMotivoRes, byRespRes]: any = await Promise.all([
    pool.query(
      `
      SELECT
        COUNT(DISTINCT v.orden_id) AS total_chats_con_interaccion,
        COUNT(DISTINCT CASE WHEN UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE') OR lc.orden_id IS NOT NULL THEN v.orden_id END) AS total_sos,
        COUNT(DISTINCT CASE WHEN UPPER(COALESCE(h.semaforo_sla, '')) LIKE '%ROJO%' THEN v.orden_id END) AS total_sla_rojo,
        COUNT(DISTINCT CASE WHEN a.orden_id IS NULL THEN v.orden_id END) AS chats_vivos_sin_auditar
      FROM mat_funnel_casos_360 v
      LEFT JOIN historial_chats_mantra h ON h.orden_id = v.orden_id
      ${latestLcJoin}
      LEFT JOIN chat_ai_audits a ON a.orden_id = v.orden_id
      ${whereSql ? `${whereSql} AND` : 'WHERE'} (
        JSON_LENGTH(h.ultimos_mensajes_json) > 1
        OR lc.orden_id IS NOT NULL
        OR UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE')
      )
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT
        COUNT(*) AS total_auditados,
        COALESCE(SUM(a.gravedad = 'CRITICA'), 0) AS criticos,
        COALESCE(SUM(a.gravedad = 'ALTA'), 0) AS altos,
        COALESCE(SUM(a.gravedad = 'MEDIA'), 0) AS medios,
        COALESCE(SUM(a.estado_resolucion = 'RESUELTO'), 0) AS resueltos,
        COALESCE(SUM(a.accion_recomendada != 'NO_ACCIONAR' AND a.estado_resolucion != 'RESUELTO'), 0) AS accionables_pendientes,
        ROUND(AVG(a.severidad_score), 2) AS avg_severidad
      FROM chat_ai_audits a
      INNER JOIN mat_funnel_casos_360 v ON v.orden_id = a.orden_id
      ${latestLcJoin}
      ${whereSql}
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT
        COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), a.partner, 'SIN PARTNER') AS partner_raw,
        COUNT(*) AS total,
        SUM(a.gravedad IN ('CRITICA', 'ALTA')) AS criticos_altos,
        SUM(a.motivo_homologado IN ('DEMORA_TECNICO', 'TECNICO_NO_LLEGO', 'PROBLEMA_INSTALACION')) AS quiebres_campo,
        SUM(a.estado_resolucion = 'RESUELTO') AS resueltos
      FROM chat_ai_audits a
      INNER JOIN mat_funnel_casos_360 v ON v.orden_id = a.orden_id
      ${latestLcJoin}
      ${whereSql}
      GROUP BY partner_raw
      ORDER BY criticos_altos DESC, total DESC
      LIMIT 12
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT
        a.motivo_homologado AS motivo,
        COUNT(*) AS total,
        SUM(a.gravedad IN ('CRITICA', 'ALTA')) AS criticos_altos
      FROM chat_ai_audits a
      INNER JOIN mat_funnel_casos_360 v ON v.orden_id = a.orden_id
      ${latestLcJoin}
      ${whereSql}
      GROUP BY a.motivo_homologado
      ORDER BY total DESC
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT
        a.responsable_quiebre AS responsable,
        COUNT(*) AS total,
        SUM(a.gravedad IN ('CRITICA', 'ALTA')) AS criticos_altos
      FROM chat_ai_audits a
      INNER JOIN mat_funnel_casos_360 v ON v.orden_id = a.orden_id
      ${latestLcJoin}
      ${whereSql}
      GROUP BY a.responsable_quiebre
      ORDER BY total DESC
      `,
      sqlParams
    ),
  ]);

  const partnerMap = new Map<
    string,
    {
      partner: string;
      total: number;
      criticos_altos: number;
      quiebres_campo: number;
      resueltos: number;
    }
  >();
  for (const r of byPartnerRes?.[0] || []) {
    const pClean = cleanPartnerName(r.partner_raw);
    const cur = partnerMap.get(pClean) || {
      partner: pClean,
      total: 0,
      criticos_altos: 0,
      quiebres_campo: 0,
      resueltos: 0,
    };
    cur.total += Number(r.total || 0);
    cur.criticos_altos += Number(r.criticos_altos || 0);
    cur.quiebres_campo += Number(r.quiebres_campo || 0);
    cur.resueltos += Number(r.resueltos || 0);
    partnerMap.set(pClean, cur);
  }

  return {
    rango_aplicado: appliedRangeLabel,
    universo_chats_vivos: universeRes?.[0]?.[0] || {},
    resumen_auditados_ia: summaryRes?.[0]?.[0] || {},
    por_partner: Array.from(partnerMap.values()).sort(
      (a, b) => b.criticos_altos - a.criticos_altos || b.total - a.total
    ),
    por_motivo: byMotivoRes?.[0] || [],
    por_responsable: byRespRes?.[0] || [],
  };
}

// === SEGMENTO: CONSULTA SQL CON GRUPOS AND/OR Y AUTO-RELAJACIÓN (TOOL 2) ===
async function runConversationSqlPass(
  opts: {
    keywords: string[];
    keywordGroups?: string[][];
    partner?: string;
    gravedades: string[];
    motivos: string[];
    responsable?: string;
    accion?: string;
    soloSos?: boolean;
    includeLiveUnaudited: boolean;
    customStartDate?: string;
    customEndDate?: string;
    useAllDates?: boolean;
    limit: number;
  },
  ctx: AssistantQueryInput
): Promise<{ rows: any[]; appliedRangeLabel: string }> {
  const { where, sqlParams, appliedRangeLabel } = buildDateAndRoleScope({
    ctx,
    customStartDate: opts.customStartDate,
    customEndDate: opts.customEndDate,
    useAllDates: opts.useAllDates,
    includeChatActivityDate: Boolean(opts.customStartDate),
  });

  where.push(`(
    JSON_LENGTH(h.ultimos_mensajes_json) > 1
    OR lc.orden_id IS NOT NULL
    OR a.orden_id IS NOT NULL
    OR UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE')
  )`);

  if (opts.partner && opts.partner.trim()) {
    const pLike = `%${opts.partner.trim()}%`;
    where.push(`(v.ops_partner LIKE ? OR v.partner LIKE ? OR a.partner LIKE ?)`);
    sqlParams.push(pLike, pLike, pLike);
  }

  if (opts.gravedades.length > 0) {
    const ph = opts.gravedades.map(() => '?').join(',');
    if (opts.includeLiveUnaudited) {
      where.push(`(
        a.gravedad IN (${ph})
        OR (
          a.orden_id IS NULL AND (
            UPPER(COALESCE(h.semaforo_sla, '')) LIKE '%ROJO%'
            OR lc.orden_id IS NOT NULL
            OR UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE')
          )
        )
      )`);
    } else {
      where.push(`a.gravedad IN (${ph})`);
    }
    sqlParams.push(...opts.gravedades);
  }

  if (opts.motivos.length > 0) {
    const ph = opts.motivos.map(() => '?').join(',');
    const synonymTerms = Array.from(
      new Set(opts.motivos.flatMap((m) => MOTIVO_SYNONYMS[m] || []))
    ).slice(0, 6);

    if (opts.includeLiveUnaudited && synonymTerms.length > 0) {
      const synConds: string[] = [];
      sqlParams.push(...opts.motivos);
      for (const syn of synonymTerms) {
        const sLike = `%${syn}%`;
        synConds.push(
          `lc.motivo LIKE ? OR CAST(lc.mensajes_json AS CHAR) LIKE ? OR CAST(h.ultimos_mensajes_json AS CHAR) LIKE ?`
        );
        sqlParams.push(sLike, sLike, sLike);
      }
      where.push(
        `(a.motivo_homologado IN (${ph}) OR (a.orden_id IS NULL AND (${synConds.join(' OR ')})))`
      );
    } else {
      where.push(`a.motivo_homologado IN (${ph})`);
      sqlParams.push(...opts.motivos);
    }
  }

  if (opts.responsable) {
    where.push(`a.responsable_quiebre = ?`);
    sqlParams.push(opts.responsable.toUpperCase());
  }

  if (opts.accion) {
    where.push(`a.accion_recomendada = ?`);
    sqlParams.push(opts.accion.toUpperCase());
  }

  if (opts.soloSos) {
    where.push(`(
      UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE')
      OR lc.orden_id IS NOT NULL
    )`);
  }

  const validGroups = (opts.keywordGroups || [])
    .map((grp) => grp.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 6))
    .filter((grp) => grp.length > 0)
    .slice(0, 4);

  if (validGroups.length > 0) {
    for (const grp of validGroups) {
      const orBranchSqls: string[] = [];
      for (const term of grp) {
        const tLike = `%${term}%`;
        orBranchSqls.push(`(
          v.ops_estado LIKE ?
          OR v.estado_ot LIKE ?
          OR a.resumen_ejecutivo LIKE ?
          OR lc.motivo LIKE ?
          OR CAST(lc.mensajes_json AS CHAR) LIKE ?
          OR CAST(h.ultimos_mensajes_json AS CHAR) LIKE ?
        )`);
        sqlParams.push(tLike, tLike, tLike, tLike, tLike, tLike);
      }
      where.push(`(${orBranchSqls.join(' OR ')})`);
    }
  } else if (opts.keywords.length > 0) {
    const kwGroupConds: string[] = [];
    for (const kw of opts.keywords.slice(0, 6)) {
      const kwLike = `%${kw}%`;
      kwGroupConds.push(`(
        CAST(v.orden_id AS CHAR) LIKE ?
        OR v.ticket LIKE ?
        OR v.ops_codi_segui_clien LIKE ?
        OR v.ops_codi_clien LIKE ?
        OR v.cliente LIKE ?
        OR v.ops_num_doc LIKE ?
        OR v.telefono LIKE ?
        OR h.phone LIKE ?
        OR lc.codisegui LIKE ?
        OR a.resumen_ejecutivo LIKE ?
        OR lc.motivo LIKE ?
        OR CAST(lc.mensajes_json AS CHAR) LIKE ?
        OR CAST(h.ultimos_mensajes_json AS CHAR) LIKE ?
      )`);
      sqlParams.push(
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike,
        kwLike
      );
    }
    where.push(`(${kwGroupConds.join(' OR ')})`);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;

  const [rows]: any = await pool.query(
    `
    SELECT
      v.orden_id,
      v.ticket,
      v.ops_num_doc,
      v.ops_codi_segui_clien,
      COALESCE(NULLIF(TRIM(v.cliente), ''), 'Cliente WIN') AS cliente,
      COALESCE(v.telefono, h.phone, '') AS telefono,
      DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m/%Y') AS fecha_fmt,
      COALESCE(NULLIF(TRIM(v.tipo_operacion), ''), 'OTROS') AS tipo_operacion,
      COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR') AS sector_operativo,
      COALESCE(NULLIF(TRIM(v.distrito), ''), '-') AS distrito,
      COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
      COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla,
      COALESCE(NULLIF(TRIM(v.ops_estado), ''), v.estado_ot, 'Sin estado') AS estado_ot,
      v.pulso_soporte,
      a.tipo_solicitud,
      a.gravedad,
      a.severidad_score,
      a.motivo_homologado,
      a.responsable_quiebre,
      a.accion_recomendada,
      a.estado_resolucion,
      a.resumen_ejecutivo,
      h.estado_chat AS mantra_estado,
      h.semaforo_sla AS mantra_sla,
      h.ultimos_mensajes_json AS chat_json_mantra,
      lc.orden_id AS lc_orden_id,
      lc.codisegui AS lc_codisegui,
      lc.motivo AS log_motivo_sos,
      DATE_FORMAT(lc.updated_at, '%d/%m/%Y %H:%i') AS web_ultima_actividad,
      lc.mensajes_json AS log_mensajes_json
    FROM mat_funnel_casos_360 v
    LEFT JOIN chat_ai_audits a ON a.orden_id = v.orden_id
    LEFT JOIN historial_chats_mantra h ON h.orden_id = v.orden_id
    LEFT JOIN (
      SELECT l1.orden_id, l1.codisegui, l1.motivo, l1.updated_at, l1.mensajes_json
      FROM logs_chat l1
      INNER JOIN (SELECT orden_id, MAX(id) AS max_id FROM logs_chat GROUP BY orden_id) l2
        ON l1.id = l2.max_id
    ) lc ON lc.orden_id = v.orden_id
    ${whereSql}
    ORDER BY
      COALESCE(a.severidad_score, 0) DESC,
      (UPPER(COALESCE(h.semaforo_sla, '')) LIKE '%ROJO%') DESC,
      (lc.orden_id IS NOT NULL) DESC,
      v.fecha_solicitud_dia DESC,
      v.orden_id DESC
    LIMIT ?
    `,
    [...sqlParams, opts.limit]
  );

  return { rows: rows || [], appliedRangeLabel };
}

async function execSearchConversations(
  args: Record<string, any>,
  ctx: AssistantQueryInput,
  citationsMap: Map<number, AssistantOrderCitation>
): Promise<Record<string, any>> {
  const rawKeywords: string[] = Array.isArray(args.keywords)
    ? args.keywords.map((k: any) => String(k || '').trim()).filter(Boolean)
    : args.keyword
      ? [String(args.keyword).trim()].filter(Boolean)
      : [];

  const keywordGroups: string[][] = Array.isArray(args.keywordGroups)
    ? args.keywordGroups
        .map((grp: any) =>
          Array.isArray(grp) ? grp.map((t: any) => String(t || '').trim()).filter(Boolean) : []
        )
        .filter((grp: string[]) => grp.length > 0)
    : [];

  const codeCandidates = rawKeywords
    .map((k) => k.replace(/^#/, '').trim())
    .filter((k) => /^[A-Za-z0-9_-]{6,20}$/.test(k) && /\d{6,}/.test(k));

  if (
    codeCandidates.length > 0 &&
    !args.motivos &&
    !args.gravedades &&
    keywordGroups.length === 0
  ) {
    const exactResolved = await resolveUniversalOrderIds(codeCandidates);
    if (exactResolved.length > 0) {
      return execGetOrderChatTranscript({ identifiers: exactResolved }, ctx, citationsMap);
    }
  }

  const STOP_WORDS = new Set([
    'donde',
    'cuando',
    'como',
    'para',
    'desde',
    'sobre',
    'algun',
    'alguna',
    'chats',
    'chat',
    'cliente',
    'clientes',
    'orden',
    'codigo',
    'documento',
  ]);
  const expandedKeywords: string[] = [];
  for (const kw of rawKeywords) {
    expandedKeywords.push(kw);
    if (kw.includes(' ') && kw.length > 16) {
      kw.split(/\s+/)
        .map((w) => w.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ0-9]/g, '').trim())
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase()))
        .forEach((w) => expandedKeywords.push(w));
    }
  }
  const uniqueKeywords = Array.from(new Set(expandedKeywords)).slice(0, 6);

  const gravedades: string[] = Array.isArray(args.gravedades)
    ? args.gravedades.map((g: any) => String(g).toUpperCase())
    : args.gravedad
      ? [String(args.gravedad).toUpperCase()]
      : [];

  const motivos: string[] = Array.isArray(args.motivos)
    ? args.motivos.map((m: any) => String(m).toUpperCase())
    : args.motivo
      ? [String(args.motivo).toUpperCase()]
      : [];

  const limit = Math.min(15, Math.max(1, Number(args.limit) || 10));
  const includeLiveUnaudited = args.includeLiveUnaudited !== false;

  let passResult = await runConversationSqlPass(
    {
      keywords: uniqueKeywords,
      keywordGroups,
      partner: args.partner,
      gravedades,
      motivos,
      responsable: args.responsable,
      accion: args.accion,
      soloSos: Boolean(args.soloSos),
      includeLiveUnaudited,
      customStartDate: args.customStartDate,
      customEndDate: args.customEndDate,
      useAllDates: Boolean(args.useAllDates),
      limit,
    },
    ctx
  );

  let relaxationNote: string | null = null;

  if (
    passResult.rows.length === 0 &&
    keywordGroups.length === 0 &&
    (gravedades.length > 0 || motivos.length > 0)
  ) {
    const widenedGravedades = gravedades.length > 0 ? ['CRITICA', 'ALTA', 'MEDIA'] : [];
    const widenedMotivos = Array.from(
      new Set(motivos.flatMap((m) => RELATED_MOTIVOS[m] || [m]))
    );

    passResult = await runConversationSqlPass(
      {
        keywords: uniqueKeywords,
        partner: args.partner,
        gravedades: widenedGravedades,
        motivos: widenedMotivos,
        responsable: undefined,
        accion: args.accion,
        soloSos: Boolean(args.soloSos),
        includeLiveUnaudited: true,
        customStartDate: args.customStartDate,
        customEndDate: args.customEndDate,
        useAllDates: Boolean(args.useAllDates),
        limit,
      },
      ctx
    );

    if (passResult.rows.length > 0) {
      relaxationNote =
        'Se amplió automáticamente a gravedades ALTA/MEDIA, motivos afines y chats en vivo.';
    }
  }

  const allGroupTerms = keywordGroups.flat();
  if (
    passResult.rows.length === 0 &&
    keywordGroups.length === 0 &&
    (uniqueKeywords.length > 0 || motivos.length > 0)
  ) {
    const fallbackTerms = Array.from(
      new Set([
        ...uniqueKeywords,
        ...motivos.flatMap((m) => (MOTIVO_SYNONYMS[m] || []).slice(0, 3)),
      ])
    ).slice(0, 6);

    if (fallbackTerms.length > 0) {
      passResult = await runConversationSqlPass(
        {
          keywords: fallbackTerms,
          partner: args.partner,
          gravedades: [],
          motivos: [],
          soloSos: Boolean(args.soloSos),
          includeLiveUnaudited: true,
          customStartDate: args.customStartDate,
          customEndDate: args.customEndDate,
          useAllDates: true,
          limit,
        },
        ctx
      );
      if (passResult.rows.length > 0) {
        relaxationNote =
          'Se amplió la búsqueda a todo el historial de chats buscando coincidencias directas.';
      }
    }
  }

  const lowerTerms = Array.from(new Set([...uniqueKeywords, ...allGroupTerms])).map((k) =>
    k.toLowerCase()
  );

  const items = passResult.rows.map((r: any) => {
    const { messages } = parseChronologicalMessages(r.chat_json_mantra, r.log_mensajes_json);
    const partnerClean = cleanPartnerName(r.partner_raw);
    const esSos =
      ['SI', 'SÍ', '1', 'TRUE'].includes(String(r.pulso_soporte || '').trim().toUpperCase()) ||
      Boolean(r.lc_orden_id) ||
      Boolean(r.log_motivo_sos);

    const matchedMsgs =
      lowerTerms.length > 0
        ? messages
            .filter((m: { texto: string }) =>
              lowerTerms.some((t) => m.texto.toLowerCase().includes(t))
            )
            .slice(-5)
        : messages.filter((m: { rol: string }) => m.rol === 'CLIENTE').slice(-4);

    const previewMsgs = (matchedMsgs.length > 0 ? matchedMsgs : messages.slice(-5)).map(
      (m: { rol: string; texto: string; fecha: string }) =>
        `[${m.rol}${m.fecha ? ` ${String(m.fecha).slice(0, 16)}` : ''}]: ${m.texto.slice(0, 220)}`
    );

    const lastClientMsg = [...messages]
      .reverse()
      .find((m: { rol: string }) => m.rol === 'CLIENTE');

    const snippet =
      r.resumen_ejecutivo ||
      (lastClientMsg ? `Cliente: "${lastClientMsg.texto}"` : null) ||
      r.log_motivo_sos ||
      previewMsgs[previewMsgs.length - 1] ||
      'Conversación registrada en seguimiento';

    const citation: AssistantOrderCitation = {
      orden_id: Number(r.orden_id),
      ticket: String(r.ticket || r.ops_codi_segui_clien || '-'),
      cod_segui: String(r.ops_codi_segui_clien || r.lc_codisegui || r.ticket || '-'),
      documento_dni: String(r.ops_num_doc || '-'),
      cliente: String(r.cliente || 'Cliente WIN'),
      telefono: String(r.telefono || ''),
      fecha_fmt: String(r.fecha_fmt || '-'),
      tipo_operacion: String(r.tipo_operacion || 'OTROS'),
      sector_operativo: String(r.sector_operativo || 'SIN SECTOR'),
      distrito: String(r.distrito || '-'),
      partner: partnerClean,
      cuadrilla: String(r.cuadrilla || '-'),
      estado_ot: String(r.estado_ot || '-'),
      gravedad:
        r.gravedad || (r.mantra_sla && String(r.mantra_sla).includes('ROJO') ? 'SLA_ROJO' : null),
      motivo_homologado: r.motivo_homologado || null,
      responsable_quiebre: r.responsable_quiebre || null,
      accion_recomendada: r.accion_recomendada || null,
      resumen_ejecutivo: r.resumen_ejecutivo || null,
      es_sos: esSos,
      num_mensajes: messages.length,
      snippet: String(snippet).slice(0, 210),
    };

    citationsMap.set(citation.orden_id, citation);

    return {
      orden_id: citation.orden_id,
      ticket: citation.ticket,
      cod_segui: citation.cod_segui,
      documento_dni: citation.documento_dni,
      fecha_orden: citation.fecha_fmt,
      ultima_actividad_web: r.web_ultima_actividad || null,
      cliente: citation.cliente,
      partner: citation.partner,
      cuadrilla: citation.cuadrilla,
      servicio: citation.tipo_operacion,
      sector: citation.sector_operativo,
      estado_ot: citation.estado_ot,
      es_sos: esSos,
      motivo_sos: r.log_motivo_sos || null,
      sla_mantra: r.mantra_sla || null,
      gravedad_ia: r.gravedad || 'SIN_AUDITAR_EN_VIVO',
      motivo_ia: r.motivo_homologado || null,
      responsable_ia: r.responsable_quiebre || null,
      accion_ia: r.accion_recomendada || null,
      resumen_ia: r.resumen_ejecutivo || null,
      extracto_conversacion: previewMsgs,
    };
  });

  return {
    rango_consultado: passResult.appliedRangeLabel,
    nota_busqueda: relaxationNote,
    encontrados: items.length,
    casos: items,
  };
}

// === SEGMENTO: EJECUTOR SQL TOOL 3 - HIDRATACIÓN 360 + FALLBACK DE CHAT MANTRA POR TELÉFONO ===
async function execGetOrderChatTranscript(
  args: Record<string, any>,
  ctx: AssistantQueryInput,
  citationsMap: Map<number, AssistantOrderCitation>
): Promise<Record<string, any>> {
  const inputTokens: (string | number)[] = [
    ...(Array.isArray(args.identifiers) ? args.identifiers : []),
    ...(Array.isArray(args.ordenIds) ? args.ordenIds : []),
  ];

  const resolvedIds = await resolveUniversalOrderIds(inputTokens);

  if (resolvedIds.length === 0) {
    return {
      encontrados: 0,
      identificadores_buscados: inputTokens,
      mensaje:
        'No se encontró ninguna orden con ese OrdenId, DNI/Documento, Cód.Segui, Ticket ni Teléfono en BD_Phoenix.',
    };
  }

  const srvFilter = buildStrictOrderTypeSql(
    ctx.serviceScope,
    getServicioToTipoMap(),
    'v.tipo_operacion'
  );
  const ph = resolvedIds.map(() => '?').join(',');
  const whereParts = [`v.orden_id IN (${ph})`];
  const sqlParams: any[] = [...resolvedIds];

  if (srvFilter.params.length > 0) {
    whereParts.push(srvFilter.sql);
    sqlParams.push(...srvFilter.params);
  }

  const [mfRowsRes, winRowsRes, mantraRowsRes, logRowsRes]: any = await Promise.all([
    pool.query(
      `
      SELECT
        v.orden_id,
        v.ticket,
        v.ops_num_doc,
        v.ops_codi_segui_clien,
        v.ops_codi_clien,
        COALESCE(NULLIF(TRIM(v.cliente), ''), 'Cliente WIN') AS cliente,
        COALESCE(v.telefono, '') AS telefono,
        DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m/%Y') AS fecha_fmt,
        COALESCE(NULLIF(TRIM(v.tipo_operacion), ''), 'OTROS') AS tipo_operacion,
        COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR') AS sector_operativo,
        COALESCE(NULLIF(TRIM(v.distrito), ''), '-') AS distrito,
        COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
        COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla,
        COALESCE(NULLIF(TRIM(v.ops_estado), ''), v.estado_ot, 'Sin estado') AS estado_ot,
        v.ops_motivo_fin,
        v.pulso_soporte,
        a.gravedad,
        a.motivo_homologado,
        a.responsable_quiebre,
        a.accion_recomendada,
        a.estado_resolucion,
        a.resumen_ejecutivo
      FROM mat_funnel_casos_360 v
      LEFT JOIN chat_ai_audits a ON a.orden_id = v.orden_id
      WHERE ${whereParts.join(' AND ')}
      `,
      sqlParams
    ),
    pool
      .query(
        `
        SELECT
          w.OrdenId AS orden_id,
          w.CodiSegui AS codi_segui_ot,
          w.CodiSeguiClien AS codi_segui_clien,
          w.\`Número Documento\` AS numero_documento,
          w.Cliente AS cliente,
          w.TeleMovilNume AS telefono,
          w.Producto AS producto,
          w.TipoTraba AS tipo_trabajo,
          COALESCE(NULLIF(TRIM(w.EstadoOT), ''), w.Estado) AS estado_ot,
          w.FVisita AS f_visita,
          w.\`Sector Operativo\` AS sector_operativo,
          w.Localidad AS distrito,
          w.Direccion AS direccion,
          w.Proveedeor AS partner_raw,
          w.Cuadrilla AS cuadrilla
        FROM vw_winordetraba w
        WHERE w.OrdenId IN (${ph})
        `,
        resolvedIds
      )
      .catch(() => [[]]),
    pool
      .query(
        `SELECT orden_id, phone, estado_chat, semaforo_sla, quien_tiene_la_palabra, ultimos_mensajes_json FROM historial_chats_mantra WHERE orden_id IN (${ph})`,
        resolvedIds
      )
      .catch(() => [[]]),
    pool
      .query(
        `
        SELECT l1.orden_id, l1.codisegui, l1.phone, l1.motivo, l1.estado_chat, l1.mensajes_json
        FROM logs_chat l1
        INNER JOIN (
          SELECT orden_id, MAX(id) AS max_id
          FROM logs_chat
          WHERE orden_id IN (${ph})
          GROUP BY orden_id
        ) l2 ON l1.id = l2.max_id
        `,
        resolvedIds
      )
      .catch(() => [[]]),
  ]);

  const mfMap = new Map<number, any>();
  for (const r of mfRowsRes?.[0] || []) mfMap.set(Number(r.orden_id), r);

  const winMap = new Map<number, any>();
  for (const w of winRowsRes?.[0] || []) {
    if (!winMap.has(Number(w.orden_id))) winMap.set(Number(w.orden_id), w);
  }

  const mantraMap = new Map<number, any>();
  for (const h of mantraRowsRes?.[0] || []) mantraMap.set(Number(h.orden_id), h);

  const logMap = new Map<number, any>();
  for (const l of logRowsRes?.[0] || []) logMap.set(Number(l.orden_id), l);

  const srvMap = getServicioToTipoMap();
  const detalles: any[] = [];

  for (const oid of resolvedIds) {
    const mf = mfMap.get(oid) || null;
    const w = winMap.get(oid) || null;
    let h = mantraMap.get(oid) || null;
    const lc = logMap.get(oid) || null;

    if (!mf && !w && !h && !lc) continue;

    if (!mf && srvFilter.params.length > 0 && w) {
      const virtualSrv = classifyOrderServiceType(w.producto, '', srvMap, w.tipo_trabajo);
      const allowedUpper = srvFilter.params.map((p: any) => String(p).toUpperCase());
      if (!allowedUpper.includes(virtualSrv.toUpperCase())) continue;
    }

    const telefono = String(mf?.telefono || w?.telefono || h?.phone || lc?.phone || '');
    const phone9 = telefono.replace(/\D/g, '').slice(-9);

    if ((!h || !h.ultimos_mensajes_json) && phone9.length === 9) {
      try {
        const [byPhoneRows]: any = await pool.query(
          `SELECT orden_id, phone, estado_chat, semaforo_sla, quien_tiene_la_palabra, ultimos_mensajes_json FROM historial_chats_mantra WHERE phone LIKE ? ORDER BY orden_id DESC LIMIT 1`,
          [`%${phone9}`]
        );
        if (Array.isArray(byPhoneRows) && byPhoneRows[0]) {
          h = byPhoneRows[0];
        }
      } catch {
        // Continuar sin fallback telefónico
      }
    }

    const { messages } = parseChronologicalMessages(
      h?.ultimos_mensajes_json,
      lc?.mensajes_json
    );

    const cliente = String(mf?.cliente || w?.cliente || `Cliente OT #${oid}`);
    const ticket = String(
      mf?.ticket || w?.codi_segui_ot || mf?.ops_codi_segui_clien || lc?.codisegui || '-'
    );
    const codSegui = String(
      w?.codi_segui_ot || mf?.ops_codi_segui_clien || w?.codi_segui_clien || lc?.codisegui || ticket
    );
    const documento = String(w?.numero_documento || mf?.ops_num_doc || '-');
    const tipoOp = mf?.tipo_operacion
      ? String(mf.tipo_operacion)
      : classifyOrderServiceType(w?.producto, '', srvMap, w?.tipo_trabajo);
    const partnerClean = cleanPartnerName(mf?.partner_raw || w?.partner_raw || 'SIN PARTNER');
    const cuadrilla = String(w?.cuadrilla || mf?.cuadrilla || 'SIN CUADRILLA');
    const sector = String(mf?.sector_operativo || w?.sector_operativo || 'LIMA');
    const distrito = String(mf?.distrito || w?.distrito || '-');
    const estadoOt = String(mf?.estado_ot || w?.estado_ot || 'En Proceso');
    const fechaFmt = String(mf?.fecha_fmt || w?.f_visita || '-');

    const esSos =
      ['SI', 'SÍ', '1', 'TRUE'].includes(String(mf?.pulso_soporte || '').trim().toUpperCase()) ||
      Boolean(lc?.orden_id) ||
      Boolean(lc?.motivo);

    const lastClientMsg = [...messages]
      .reverse()
      .find((m: { rol: string }) => m.rol === 'CLIENTE');

    const citation: AssistantOrderCitation = {
      orden_id: oid,
      ticket,
      cod_segui: codSegui,
      documento_dni: documento,
      cliente,
      telefono,
      fecha_fmt: fechaFmt,
      tipo_operacion: tipoOp,
      sector_operativo: sector,
      distrito,
      partner: partnerClean,
      cuadrilla,
      estado_ot: estadoOt,
      gravedad: mf?.gravedad || null,
      motivo_homologado: mf?.motivo_homologado || null,
      responsable_quiebre: mf?.responsable_quiebre || null,
      accion_recomendada: mf?.accion_recomendada || null,
      resumen_ejecutivo: mf?.resumen_ejecutivo || null,
      es_sos: esSos,
      num_mensajes: messages.length,
      snippet: String(
        mf?.resumen_ejecutivo ||
          (lastClientMsg ? `Cliente: "${lastClientMsg.texto}"` : null) ||
          messages[messages.length - 1]?.texto ||
          lc?.motivo ||
          'Orden inspeccionada'
      ).slice(0, 200),
    };

    citationsMap.set(oid, citation);

    detalles.push({
      orden_id: oid,
      cod_segui: codSegui,
      ticket,
      documento_dni: documento,
      telefono,
      cliente,
      direccion: w?.direccion || null,
      fecha_solicitud: fechaFmt,
      servicio: tipoOp,
      partner: partnerClean,
      cuadrilla,
      sector,
      distrito,
      estado_ot: estadoOt,
      motivo_fin_ot: mf?.ops_motivo_fin || null,
      alerta_sos: lc?.motivo || (esSos ? 'SI' : 'NO'),
      estado_chat_mantra: h?.estado_chat || null,
      sla_mantra: h?.semaforo_sla || null,
      turno_palabra: h?.quien_tiene_la_palabra || null,
      auditoria_ia: mf?.gravedad
        ? {
            gravedad: mf.gravedad,
            motivo: mf.motivo_homologado,
            responsable: mf.responsable_quiebre,
            accion: mf.accion_recomendada,
            resolucion: mf.estado_resolucion,
            resumen: mf.resumen_ejecutivo,
          }
        : null,
      transcripcion: messages
        .slice(-40)
        .map((m: { rol: string; emisor: string; fecha: string; texto: string }) => ({
          rol: m.rol,
          emisor: m.emisor,
          fecha: m.fecha,
          texto: m.texto.slice(0, 320),
        })),
    });
  }

  return { encontrados: detalles.length, ordenes: detalles };
}

// === SEGMENTO: ORQUESTADOR CON PRE-HIDRATACIÓN DETERMINISTA + GEMINI FUNCTION CALLING ===
export async function runChatAssistantQuery(
  input: AssistantQueryInput
): Promise<AssistantQueryOutput> {
  if (!GEMINI_API_KEY) {
    throw new Error('Configura GEMINI_API_KEY en las variables de entorno del servidor.');
  }

  await loadTipoServicioCacheIfNeeded();

  const citationsMap = new Map<number, AssistantOrderCitation>();
  const toolsUsed: string[] = [];
  const limaDates = getLimaReferenceDates();

  let preloadedBlock = '';
  const detectedCodes = extractIdentifierCandidates(input.message, input.history || []);
  if (detectedCodes.length > 0) {
    toolsUsed.push('auto_identifier_lookup');
    const preloaded = await execGetOrderChatTranscript(
      { identifiers: detectedCodes },
      input,
      citationsMap
    );
    preloadedBlock = `\n\n[RESULTADO REAL PRE-CONSULTADO EN BD_PHOENIX PARA IDENTIFICADORES ${JSON.stringify(
      detectedCodes
    )} (DNI / Cód.Segui / Orden / Ticket / Celular)]:\n${JSON.stringify(preloaded)}`;
  }

  const systemInstruction = `Eres Asistente EnRuta, investigador analítico de conversaciones de WIN en Ruta (Perú).
Tienes búsqueda directa por: DNI / Número de Documento, Código de Seguimiento (Cód.Segui / CodiSegui), N° de Orden (orden_id), Ticket, Celular/Teléfono, Nombre de Cliente y contenido real de chats (WhatsApp Mantra + Chat Web SOS + Auditorías IA).

Referencias temporales reales (Hora Perú UTC-5):
- HOY es: ${limaDates.today}
- AYER fue: ${limaDates.yesterday}
- Últimos 7 días: ${limaDates.last7Days} al ${limaDates.today}
- Filtro actual en pantalla: ${input.ignoreDates ? 'Todo el historial' : `${input.startDate} al ${input.endDate}`}
- Alcance de servicios: ${input.serviceScope}

Reglas estrictas:
1. JAMÁS digas que no tienes capacidad de buscar por DNI, documento o código de seguimiento: SÍ tienes acceso total mediante get_order_chat_transcript(identifiers=[...]) y además el sistema pre-carga automáticamente los códigos detectados en el mensaje.
2. Cuando el usuario pida un escenario compuesto (por ejemplo: que el estado/aviso diga iniciado/en proceso/llegó/instalando, que el cliente reclame que no llegó/no se presentó y que mencione enlace/link/web/app/tracking/seguimiento), USA keywordGroups con cada grupo de sinónimos por separado para exigir que se cumplan todos los aspectos solicitados, en vez de mezclar todo con un OR suelto.
3. Si en el rango actual hay 0 casos que cumplan todos los grupos, dilo con honestidad y ofrece ampliar a todo el historial o relajar una condición en vez de colar casos donde el cliente dice "Ya llegó, lo está arreglando" como si fuera una queja de no llegada.
4. Responde en español ejecutivo y veraz basándote estrictamente en extracto_conversacion y transcripcion, citando #orden_id, Cliente, DNI, Cód.Segui, Partner, Estado OT y qué dijo exactamente el cliente.`;

  const contents: any[] = [];
  const trimmedHistory = (input.history || []).slice(-6);
  for (const h of trimmedHistory) {
    if (!h.content || !String(h.content).trim()) continue;
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.content).slice(0, 2200) }],
    });
  }
  contents.push({
    role: 'user',
    parts: [{ text: `${input.message.slice(0, 2000)}${preloadedBlock}` }],
  });

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    GEMINI_MODEL
  )}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  let finalAnswer = '';

  for (let step = 0; step < 5; step++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: ASSISTANT_TOOLS,
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: 1600,
        },
      }),
    });

    if (!resp.ok) {
      const errTxt = await resp.text();
      throw new Error(`Gemini API HTTP ${resp.status}: ${errTxt.slice(0, 180)}`);
    }

    const data: any = await resp.json();
    const candidateContent = data?.candidates?.[0]?.content;
    const parts: any[] = candidateContent?.parts || [];

    const functionCalls = parts.filter((p) => Boolean(p.functionCall));
    if (functionCalls.length === 0) {
      finalAnswer = parts
        .map((p) => p.text || '')
        .join('\n')
        .trim();
      break;
    }

    contents.push({
      role: 'model',
      parts,
    });

    const responseParts: any[] = [];
    for (const fcPart of functionCalls) {
      const fnName = String(fcPart.functionCall.name || '');
      const fnArgs = fcPart.functionCall.args || {};
      toolsUsed.push(fnName);

      let toolResult: Record<string, any>;
      try {
        if (fnName === 'get_chat_audit_stats') {
          toolResult = await execGetChatAuditStats(fnArgs, input);
        } else if (fnName === 'search_conversations') {
          toolResult = await execSearchConversations(fnArgs, input, citationsMap);
        } else if (fnName === 'get_order_chat_transcript') {
          toolResult = await execGetOrderChatTranscript(fnArgs, input, citationsMap);
        } else {
          toolResult = { error: `Herramienta desconocida: ${fnName}` };
        }
      } catch (toolErr: any) {
        toolResult = { error: toolErr?.message || 'Error ejecutando consulta SQL' };
      }

      responseParts.push({
        functionResponse: {
          name: fnName,
          response: toolResult,
        },
      });
    }

    contents.push({
      role: 'user',
      parts: responseParts,
    });
  }

  return {
    ok: true,
    answer:
      finalAnswer ||
      'No pude completar la síntesis en este intento. Prueba indicándome un DNI, Cód.Segui, teléfono, partner o número de orden.',
    citations: Array.from(citationsMap.values()).slice(0, 12),
    toolsUsed: Array.from(new Set(toolsUsed)),
  };
}