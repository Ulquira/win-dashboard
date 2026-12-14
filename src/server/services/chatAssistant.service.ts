import { pool } from '../config/db';
import {
  SERVICIOS_PERMITIDOS,
  buildStrictOrderTypeSql,
  classifyOrderServiceType,
  cleanPartnerName,
  getVirtualTipoOperacionSql,
  homologarTipoServicio,
} from '../domain/index';
import { getServicioToTipoMap, loadTipoServicioCacheIfNeeded } from './matFunnel.sync';
import { parseChronologicalMessages } from '../routes/efficiency';
import { getTelegramAnalytics, getTelegramTokenStats } from './telegramAnalytics.service';
import { resolveCargoFilterSpec, resolveRawNamesForFilter } from './telegramHomologacion.service';
import { queryTelegramRequestsByOrderId } from './telegramUnified.service';

// === SEGMENTO: TIPOS DEL ASISTENTE ANALÍTICO 360 MULTI-BASE DE DATOS ===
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
  roleAllowedScope?: string;
}

export interface AssistantQueryOutput {
  ok: true;
  answer: string;
  citations: AssistantOrderCitation[];
  toolsUsed: string[];
}

// === SEGMENTO: MODELO DEDICADO DE RAZONAMIENTO PARA ASISTENTE ENRUTA ===
const GEMINI_API_KEY = (process.env.GEMINI_API_KEY || '').trim();
const GEMINI_MODEL = (
  process.env.GEMINI_ASSISTANT_MODEL || 'gemini-2.5-flash'
).trim();

// === SEGMENTO: EXPRESIONES SQL HOMOLOGADAS DE ESTADOS OPERATIVOS ===
const COL_ESTADO = `COALESCE(NULLIF(TRIM(v.ops_estado), ''), NULLIF(TRIM(v.estado_ot), ''), '')`;
const SQL_IS_FIN = `(LOWER(${COL_ESTADO}) LIKE '%finaliz%' OR LOWER(${COL_ESTADO}) LIKE '%atendid%' OR LOWER(${COL_ESTADO}) LIKE '%complet%' OR LOWER(${COL_ESTADO}) LIKE '%cerrad%' OR LOWER(${COL_ESTADO}) LIKE '%instalad%' OR LOWER(${COL_ESTADO}) LIKE '%liquidad%' OR LOWER(${COL_ESTADO}) = 'ok')`;
const SQL_IS_CURSO = `(LOWER(${COL_ESTADO}) LIKE '%iniciad%' OR LOWER(${COL_ESTADO}) LIKE '%camino%' OR LOWER(${COL_ESTADO}) LIKE '%ruta%' OR LOWER(${COL_ESTADO}) LIKE '%ejecuc%' OR LOWER(${COL_ESTADO}) LIKE '%proceso%' OR LOWER(${COL_ESTADO}) LIKE '%sitio%')`;
const SQL_IS_REGESTION = `(LOWER(${COL_ESTADO}) LIKE '%regesti%' OR LOWER(${COL_ESTADO}) LIKE '%reprogram%' OR LOWER(${COL_ESTADO}) LIKE '%derivad%' OR LOWER(${COL_ESTADO}) LIKE '%suspend%' OR LOWER(${COL_ESTADO}) LIKE '%suspens%' OR LOWER(${COL_ESTADO}) LIKE '%observad%')`;
const SQL_IS_CANCEL = `(LOWER(${COL_ESTADO}) LIKE '%cancel%' OR LOWER(${COL_ESTADO}) LIKE '%anul%' OR LOWER(${COL_ESTADO}) LIKE '%rechaz%' OR LOWER(${COL_ESTADO}) LIKE '%quiebre%' OR LOWER(${COL_ESTADO}) LIKE '%baja%' OR LOWER(${COL_ESTADO}) LIKE '%desist%')`;
const SQL_IS_PEND = `(NOT ${SQL_IS_FIN} AND NOT ${SQL_IS_CURSO} AND NOT ${SQL_IS_REGESTION} AND NOT ${SQL_IS_CANCEL})`;
const SQL_IS_AUSENTE = `(UPPER(COALESCE(v.ops_motivo_fin, '')) LIKE '%AUSENTE%' OR UPPER(COALESCE(v.ops_motivo_fin, '')) LIKE '%NO CONTESTA%')`;
const SQL_IS_REPROG = `(UPPER(COALESCE(v.ops_motivo_fin, '')) LIKE '%REPROGRAM%' OR v.reprogramo = 'SI' OR ${SQL_IS_REGESTION})`;
const SQL_IS_SOS = `(UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE'))`;

// === SEGMENTO: FECHA ACTUAL EN ZONA HORARIA PERÚ (AMERICA/LIMA) ===
function getLimaReferenceDates(): {
  today: string;
  yesterday: string;
  last7Days: string;
  monthStart: string;
} {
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
    monthStart: `${today.slice(0, 7)}-01`,
  };
}

// === SEGMENTO: RESOLUCIÓN DE SERVICIO RESPETANDO EL TECHO RBAC DEL USUARIO ===
function resolveEffectiveServiceScope(
  ctx: AssistantQueryInput,
  requestedServices?: unknown
): string {
  const ceiling = (ctx.roleAllowedScope || ctx.serviceScope || 'Todos los servicios').trim();
  const isUnrestrictedRole =
    !ceiling || ceiling === 'Todos' || ceiling === 'Todos los servicios';

  const allowedSet = isUnrestrictedRole
    ? null
    : new Set(
        ceiling
          .split(',')
          .map((s) => homologarTipoServicio(s) || s.trim().toUpperCase())
          .filter(Boolean)
      );

  const reqArray = Array.isArray(requestedServices)
    ? requestedServices
    : typeof requestedServices === 'string' && requestedServices.trim()
      ? requestedServices.split(',')
      : [];

  const normalizedRequested = Array.from(
    new Set(
      reqArray
        .map((item) => {
          const raw = String(item || '').trim();
          const canon = homologarTipoServicio(raw);
          if (canon) return canon;
          const up = raw.toUpperCase();
          return (SERVICIOS_PERMITIDOS as readonly string[]).includes(up) ? up : null;
        })
        .filter((x): x is string => Boolean(x))
    )
  );

  if (normalizedRequested.length > 0) {
    if (!allowedSet) return normalizedRequested.join(',');
    const permitted = normalizedRequested.filter((s) => allowedSet.has(s));
    return permitted.length > 0 ? permitted.join(',') : ceiling;
  }

  return ctx.serviceScope || ceiling;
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

// === SEGMENTO: RESOLUTOR UNIVERSAL PARALELO DE ÓRDENES ===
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

    for (const r of mfHits?.[0] || []) if (r?.orden_id) foundIds.add(Number(r.orden_id));
    for (const r of winHits?.[0] || []) if (r?.orden_id) foundIds.add(Number(r.orden_id));
    for (const r of mantraHits?.[0] || []) if (r?.orden_id) foundIds.add(Number(r.orden_id));
    for (const r of logHits?.[0] || []) if (r?.orden_id) foundIds.add(Number(r.orden_id));
  }

  return Array.from(foundIds).slice(0, 6);
}

// === SEGMENTO: CATÁLOGO DE 8 HERRAMIENTAS (MYSQL BD_PHOENIX + AZURE SQL TELEGRAM) ===
const SERVICE_ENUM_VALUES = [...SERVICIOS_PERMITIDOS];

const ASSISTANT_TOOLS = [
  {
    functionDeclarations: [
      {
        name: 'query_orders_analytics',
        description:
          'Herramienta principal para auditar ÓRDENES / BOLETAS / OTs / OPERACIONES DE CAMPO / EMBUDO WSP Y TRACKING en MySQL (mat_funnel_casos_360). Úsala siempre que pregunten por partners con más órdenes/boletas canceladas, finalizadas, efectivas, en curso, pendientes, regestión, ausentes, motivos de cancelación/cierre, sectores, distritos, cuadrillas o comparativo A/B de tracking.',
        parameters: {
          type: 'OBJECT',
          properties: {
            groupBy: {
              type: 'STRING',
              enum: [
                'partner',
                'estado_ot',
                'motivo_fin',
                'sector',
                'distrito',
                'cuadrilla',
                'servicio',
                'fecha',
              ],
              description: 'Dimensión por la cual agrupar el ranking o desglose.',
            },
            sortBy: {
              type: 'STRING',
              enum: [
                'total',
                'canceladas',
                'finalizadas',
                'regestion',
                'en_curso',
                'pendientes',
                'ausente',
                'tracking',
                'sos',
              ],
              description: 'Métrica por la cual ordenar de mayor a menor.',
            },
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
              description:
                'Filtro de servicio homologado. Ej: ["INSTA - LIMA"] para instalaciones Lima, ["AVER - LIMA"] para averías Lima, ["INSTA - PROV"] para instalaciones provincia.',
            },
            partner: { type: 'STRING', description: 'Nombre de partner o contrata específica (ej. COMFICA, BIO, M&D).' },
            sector: { type: 'STRING', description: 'Sector operativo o zona.' },
            distrito: { type: 'STRING', description: 'Distrito o localidad.' },
            cuadrilla: { type: 'STRING', description: 'Nombre del técnico o cuadrilla.' },
            estadoCategory: {
              type: 'STRING',
              enum: ['TODAS', 'CANCELADAS', 'FINALIZADAS', 'EN_CURSO', 'PENDIENTES', 'REGESTION'],
            },
            motivoFinKeyword: {
              type: 'STRING',
              description: 'Texto en motivo de cierre/quiebre (ej. AUSENTE, FACILIDADES, CLIENTE).',
            },
            ingresoTracking: { type: 'STRING', enum: ['TODOS', 'SI', 'NO'] },
            seEnvioWsp: { type: 'STRING', enum: ['TODOS', 'SI', 'NO'] },
            customStartDate: { type: 'STRING', description: 'YYYY-MM-DD' },
            customEndDate: { type: 'STRING', description: 'YYYY-MM-DD' },
            useAllDates: { type: 'BOOLEAN' },
            limit: { type: 'INTEGER' },
          },
        },
      },
      {
        name: 'search_orders_sample',
        description:
          'Lista órdenes / boletas concretas de mat_funnel_casos_360 según filtros operativos (ej. boletas canceladas de un partner ayer, órdenes sin cuadrilla, órdenes de un técnico o distrito) y genera tarjetas clickeables exportables a Excel.',
        parameters: {
          type: 'OBJECT',
          properties: {
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
            },
            partner: { type: 'STRING' },
            sector: { type: 'STRING' },
            distrito: { type: 'STRING' },
            cuadrilla: { type: 'STRING' },
            estadoCategory: {
              type: 'STRING',
              enum: ['TODAS', 'CANCELADAS', 'FINALIZADAS', 'EN_CURSO', 'PENDIENTES', 'REGESTION'],
            },
            motivoFinKeyword: { type: 'STRING' },
            ingresoTracking: { type: 'STRING', enum: ['TODOS', 'SI', 'NO'] },
            soloSos: { type: 'BOOLEAN' },
            keyword: { type: 'STRING' },
            customStartDate: { type: 'STRING' },
            customEndDate: { type: 'STRING' },
            useAllDates: { type: 'BOOLEAN' },
            limit: { type: 'INTEGER' },
          },
        },
      },
      {
        name: 'query_telegram_bot_analytics',
        description:
          'Consulta la base de datos Azure SQL Server de BOT TELEGRAM: total de solicitudes de técnicos, autoaprobadas por el bot, atendidas por Asesores vs Supervisores (Cargo), TMO/tiempos de respuesta, SLA <=5m, tramos pico y validación de Token por técnico (Pin_token vs token_cl).',
        parameters: {
          type: 'OBJECT',
          properties: {
            customStartDate: { type: 'STRING', description: 'YYYY-MM-DD' },
            customEndDate: { type: 'STRING', description: 'YYYY-MM-DD' },
            useAllDates: { type: 'BOOLEAN' },
            cargo: {
              type: 'STRING',
              enum: ['TODOS', 'Asesor', 'Supervisor'],
              description: 'Filtrar métricas por Cargo homologado.',
            },
            estado: {
              type: 'STRING',
              description: 'TODOS, aprobado, pendiente, rechazado, etc.',
            },
            tipoSolicitud: {
              type: 'STRING',
              description: 'TODOS, autorizacion, finalizar, llegada, cancelacion, reinicio.',
            },
            asesor: { type: 'STRING', description: 'Nombre del asesor/supervisor o SIN_ASESOR.' },
            searchKeyword: { type: 'STRING', description: 'Buscar técnico, partner, orden o texto en Telegram.' },
            onlyAuto: { type: 'BOOLEAN' },
            includeTokenValidation: {
              type: 'BOOLEAN',
              description: 'Actívalo en true cuando pregunten por Pin_token, token_cl o técnicos que ponen bien/mal el token.',
            },
          },
        },
      },
      {
        name: 'query_atc_calls_analytics',
        description:
          'Audita LLAMADAS DE CALL CENTER ATC (mat_atc_llamadas_360): volumen de llamadas, cruce con órdenes de averías/garantías/reiteradas, deflexión por cohorte (INGRESO_TRACKING, WSP_SIN_INGRESO, SIN_WSP, SIN_ORDEN), motivos de llamada, tramos y partners.',
        parameters: {
          type: 'OBJECT',
          properties: {
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
            },
            partner: { type: 'STRING' },
            motivoKeyword: { type: 'STRING' },
            cohorte: {
              type: 'STRING',
              enum: ['TODOS', 'INGRESO_TRACKING', 'WSP_SIN_INGRESO', 'SIN_WSP', 'SIN_ORDEN'],
            },
            customStartDate: { type: 'STRING' },
            customEndDate: { type: 'STRING' },
            useAllDates: { type: 'BOOLEAN' },
          },
        },
      },
      {
        name: 'query_csat_analytics',
        description:
          'Audita EXPERIENCIA Y ENCUESTAS CSAT (encuesta_app): nota de satisfacción con la atención, facilidad de uso, experiencia general, seguridad con datos del técnico, ranking CSAT por partner y comentarios escritos por los clientes.',
        parameters: {
          type: 'OBJECT',
          properties: {
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
            },
            partner: { type: 'STRING' },
            maxStars: {
              type: 'INTEGER',
              description: 'Ej: 3 para ver solo detractores / calificaciones bajas (1 a 3 estrellas).',
            },
            onlyWithComments: { type: 'BOOLEAN' },
            customStartDate: { type: 'STRING' },
            customEndDate: { type: 'STRING' },
            useAllDates: { type: 'BOOLEAN' },
          },
        },
      },
      {
        name: 'get_chat_audit_stats',
        description:
          'Obtiene métricas y rankings de CONVERSACIONES DE CHAT (WhatsApp Mantra, Chat Web SOS y Auditorías IA): quiebres en chat por partner, motivos de contacto, responsables y gravedades.',
        parameters: {
          type: 'OBJECT',
          properties: {
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
            },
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
          'Busca en el contenido de mensajes de conversaciones (WhatsApp Mantra, Chat Web SOS y Auditorías IA). Usa keywordGroups para condiciones simultáneas (AND entre grupos, OR dentro de cada grupo).',
        parameters: {
          type: 'OBJECT',
          properties: {
            services: {
              type: 'ARRAY',
              items: { type: 'STRING', enum: SERVICE_ENUM_VALUES },
            },
            keywords: {
              type: 'ARRAY',
              items: { type: 'STRING' },
            },
            keywordGroups: {
              type: 'ARRAY',
              items: { type: 'ARRAY', items: { type: 'STRING' } },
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
          'Inspecciona la ficha 360 completa de una orden específica (datos OT, transcripción WhatsApp Mantra + Chat Web SOS + solicitudes del técnico en Bot Telegram) usando DNI, Cód.Segui, N° de Orden, Ticket o Teléfono.',
        parameters: {
          type: 'OBJECT',
          properties: {
            identifiers: {
              type: 'ARRAY',
              items: { type: 'STRING' },
            },
          },
          required: ['identifiers'],
        },
      },
    ],
  },
];

// === SEGMENTO: CONSTRUCTOR DE FILTROS DE FECHA Y SERVICIO ===
function resolveDateBounds(params: {
  ctx: AssistantQueryInput;
  customStartDate?: string;
  customEndDate?: string;
  useAllDates?: boolean;
}) {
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
  const applyDates =
    !params.useAllDates && (hasCustomRange || (!params.ctx.ignoreDates && Boolean(effStart && effEnd)));

  return {
    effStart,
    effEnd,
    applyDates,
    appliedRangeLabel: applyDates ? `${effStart} al ${effEnd}` : 'TODO_EL_HISTORIAL',
  };
}

function buildDateAndRoleScope(params: {
  ctx: AssistantQueryInput;
  requestedServices?: unknown;
  customStartDate?: string;
  customEndDate?: string;
  useAllDates?: boolean;
  includeChatActivityDate?: boolean;
}) {
  const where: string[] = [];
  const sqlParams: any[] = [];
  const { effStart, effEnd, applyDates, appliedRangeLabel } = resolveDateBounds(params);

  if (applyDates) {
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

  const effectiveService = resolveEffectiveServiceScope(params.ctx, params.requestedServices);
  const srvFilter = buildStrictOrderTypeSql(
    effectiveService,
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
    effectiveService,
    appliedRangeLabel,
  };
}

function appendEstadoCategorySql(where: string[], rawCat?: string) {
  const cat = String(rawCat || 'TODAS').trim().toUpperCase();
  if (cat === 'CANCELADAS') where.push(SQL_IS_CANCEL);
  else if (cat === 'FINALIZADAS') where.push(SQL_IS_FIN);
  else if (cat === 'EN_CURSO') where.push(SQL_IS_CURSO);
  else if (cat === 'REGESTION') where.push(SQL_IS_REGESTION);
  else if (cat === 'PENDIENTES') where.push(SQL_IS_PEND);
}

// === SEGMENTO: EJECUTOR TOOL 1 - ANALÍTICA GENERAL DE ÓRDENES / BOLETAS (MAT_FUNNEL_CASOS_360) ===
async function execQueryOrdersAnalytics(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { where, sqlParams, effectiveService, appliedRangeLabel } = buildDateAndRoleScope({
    ctx,
    requestedServices: args.services,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
  });

  if (args.partner && String(args.partner).trim()) {
    const pLike = `%${String(args.partner).trim()}%`;
    where.push(`(v.ops_partner LIKE ? OR v.partner LIKE ?)`);
    sqlParams.push(pLike, pLike);
  }
  if (args.sector && String(args.sector).trim()) {
    const sLike = `%${String(args.sector).trim()}%`;
    where.push(`(v.sector_operativo LIKE ? OR v.ops_zona LIKE ?)`);
    sqlParams.push(sLike, sLike);
  }
  if (args.distrito && String(args.distrito).trim()) {
    where.push(`v.distrito LIKE ?`);
    sqlParams.push(`%${String(args.distrito).trim()}%`);
  }
  if (args.cuadrilla && String(args.cuadrilla).trim()) {
    const cLike = `%${String(args.cuadrilla).trim()}%`;
    where.push(`(v.ops_cuadrilla LIKE ? OR v.cuadrilla LIKE ?)`);
    sqlParams.push(cLike, cLike);
  }
  if (args.motivoFinKeyword && String(args.motivoFinKeyword).trim()) {
    where.push(`v.ops_motivo_fin LIKE ?`);
    sqlParams.push(`%${String(args.motivoFinKeyword).trim()}%`);
  }
  if (args.ingresoTracking === 'SI' || args.ingresoTracking === 'NO') {
    where.push(`COALESCE(v.ingreso_tracking, 'NO') = ?`);
    sqlParams.push(args.ingresoTracking);
  }
  if (args.seEnvioWsp === 'SI' || args.seEnvioWsp === 'NO') {
    where.push(`COALESCE(v.se_envio_wsp, 'NO') = ?`);
    sqlParams.push(args.seEnvioWsp);
  }

  appendEstadoCategorySql(where, args.estadoCategory);

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const groupBy = String(args.groupBy || 'partner').trim().toLowerCase();
  const sortBy = String(args.sortBy || 'total').trim().toLowerCase();
  const limit = Math.min(30, Math.max(5, Number(args.limit) || 15));
  const virtualTipoSql = getVirtualTipoOperacionSql('v');

  let dimExpr = `COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER')`;
  if (groupBy === 'estado_ot') {
    dimExpr = `COALESCE(NULLIF(TRIM(v.ops_estado), ''), NULLIF(TRIM(v.estado_ot), ''), 'SIN ESTADO')`;
  } else if (groupBy === 'motivo_fin') {
    dimExpr = `COALESCE(NULLIF(TRIM(v.ops_motivo_fin), ''), 'SIN MOTIVO ESPECIFICADO')`;
  } else if (groupBy === 'sector') {
    dimExpr = `COALESCE(NULLIF(TRIM(v.sector_operativo), ''), NULLIF(TRIM(v.ops_zona), ''), 'SIN SECTOR')`;
  } else if (groupBy === 'distrito') {
    dimExpr = `COALESCE(NULLIF(TRIM(v.distrito), ''), 'SIN DISTRITO')`;
  } else if (groupBy === 'cuadrilla') {
    dimExpr = `COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA')`;
  } else if (groupBy === 'servicio') {
    dimExpr = virtualTipoSql;
  } else if (groupBy === 'fecha') {
    dimExpr = `DATE_FORMAT(v.fecha_solicitud_dia, '%Y-%m-%d')`;
  }

  const sqlLimit = groupBy === 'partner' ? 250 : limit;

  const [totalsRes, breakdownRes, cancelMotivosRes]: any = await Promise.all([
    pool.query(
      `
      SELECT
        COUNT(*) AS total_ordenes,
        COALESCE(SUM(${SQL_IS_FIN}), 0) AS finalizadas,
        COALESCE(SUM(${SQL_IS_CANCEL}), 0) AS canceladas,
        COALESCE(SUM(${SQL_IS_REGESTION}), 0) AS regestion,
        COALESCE(SUM(${SQL_IS_CURSO}), 0) AS en_curso,
        COALESCE(SUM(${SQL_IS_PEND}), 0) AS pendientes,
        COALESCE(SUM(${SQL_IS_AUSENTE}), 0) AS cliente_ausente,
        COALESCE(SUM(${SQL_IS_REPROG}), 0) AS reprogramadas,
        COALESCE(SUM(v.se_envio_wsp = 'SI'), 0) AS con_wsp,
        COALESCE(SUM(v.ingreso_tracking = 'SI'), 0) AS ingreso_tracking,
        COALESCE(SUM(${SQL_IS_SOS}), 0) AS alertas_sos
      FROM mat_funnel_casos_360 v
      ${whereSql}
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT
        ${dimExpr} AS dim_key,
        COUNT(*) AS total,
        COALESCE(SUM(${SQL_IS_FIN}), 0) AS finalizadas,
        COALESCE(SUM(${SQL_IS_CANCEL}), 0) AS canceladas,
        COALESCE(SUM(${SQL_IS_REGESTION}), 0) AS regestion,
        COALESCE(SUM(${SQL_IS_CURSO}), 0) AS en_curso,
        COALESCE(SUM(${SQL_IS_PEND}), 0) AS pendientes,
        COALESCE(SUM(${SQL_IS_AUSENTE}), 0) AS ausente,
        COALESCE(SUM(v.se_envio_wsp = 'SI'), 0) AS con_wsp,
        COALESCE(SUM(v.ingreso_tracking = 'SI'), 0) AS tracking,
        COALESCE(SUM(${SQL_IS_SOS}), 0) AS sos
      FROM mat_funnel_casos_360 v
      ${whereSql}
      GROUP BY dim_key
      ORDER BY total DESC
      LIMIT ?
      `,
      [...sqlParams, sqlLimit]
    ),
    pool.query(
      `
      SELECT
        COALESCE(NULLIF(TRIM(v.ops_motivo_fin), ''), 'Sin motivo registrado') AS motivo_fin,
        COUNT(*) AS total
      FROM mat_funnel_casos_360 v
      ${whereSql ? `${whereSql} AND` : 'WHERE'} (${SQL_IS_CANCEL} OR ${SQL_IS_REGESTION})
      GROUP BY motivo_fin
      ORDER BY total DESC
      LIMIT 10
      `,
      sqlParams
    ),
  ]);

  interface AggItem {
    grupo: string;
    total: number;
    finalizadas: number;
    canceladas: number;
    regestion: number;
    en_curso: number;
    pendientes: number;
    ausente: number;
    con_wsp: number;
    tracking: number;
    sos: number;
  }

  const mergedMap = new Map<string, AggItem>();
  for (const r of breakdownRes?.[0] || []) {
    const rawLabel = String(r.dim_key || 'SIN DATO').trim();
    const label = groupBy === 'partner' ? cleanPartnerName(rawLabel) : rawLabel;
    const cur = mergedMap.get(label) || {
      grupo: label,
      total: 0,
      finalizadas: 0,
      canceladas: 0,
      regestion: 0,
      en_curso: 0,
      pendientes: 0,
      ausente: 0,
      con_wsp: 0,
      tracking: 0,
      sos: 0,
    };
    cur.total += Number(r.total || 0);
    cur.finalizadas += Number(r.finalizadas || 0);
    cur.canceladas += Number(r.canceladas || 0);
    cur.regestion += Number(r.regestion || 0);
    cur.en_curso += Number(r.en_curso || 0);
    cur.pendientes += Number(r.pendientes || 0);
    cur.ausente += Number(r.ausente || 0);
    cur.con_wsp += Number(r.con_wsp || 0);
    cur.tracking += Number(r.tracking || 0);
    cur.sos += Number(r.sos || 0);
    mergedMap.set(label, cur);
  }

  const pickSortValue = (item: AggItem): number => {
    if (sortBy === 'canceladas') return item.canceladas;
    if (sortBy === 'finalizadas') return item.finalizadas;
    if (sortBy === 'regestion') return item.regestion;
    if (sortBy === 'en_curso') return item.en_curso;
    if (sortBy === 'pendientes') return item.pendientes;
    if (sortBy === 'ausente') return item.ausente;
    if (sortBy === 'tracking') return item.tracking;
    if (sortBy === 'sos') return item.sos;
    return item.total;
  };

  const ranking = Array.from(mergedMap.values())
    .sort((a, b) =>
      groupBy === 'fecha'
        ? a.grupo.localeCompare(b.grupo)
        : pickSortValue(b) - pickSortValue(a) || b.total - a.total
    )
    .slice(0, limit)
    .map((item) => ({
      ...item,
      efectividad_pct: item.total > 0 ? Number(((item.finalizadas / item.total) * 100).toFixed(1)) : 0,
      cancelacion_pct: item.total > 0 ? Number(((item.canceladas / item.total) * 100).toFixed(1)) : 0,
    }));

  const totRow = totalsRes?.[0]?.[0] || {};
  const totalOrd = Number(totRow.total_ordenes || 0);
  const totalFin = Number(totRow.finalizadas || 0);
  const totalCan = Number(totRow.canceladas || 0);

  return {
    rango_aplicado: appliedRangeLabel,
    servicio_aplicado: effectiveService,
    agrupado_por: groupBy,
    ordenado_por: sortBy,
    resumen_global: {
      total_ordenes: totalOrd,
      finalizadas: totalFin,
      efectividad_pct: totalOrd > 0 ? Number(((totalFin / totalOrd) * 100).toFixed(1)) : 0,
      canceladas: totalCan,
      cancelacion_pct: totalOrd > 0 ? Number(((totalCan / totalOrd) * 100).toFixed(1)) : 0,
      regestion: Number(totRow.regestion || 0),
      en_curso: Number(totRow.en_curso || 0),
      pendientes: Number(totRow.pendientes || 0),
      cliente_ausente: Number(totRow.cliente_ausente || 0),
      reprogramadas: Number(totRow.reprogramadas || 0),
      con_wsp: Number(totRow.con_wsp || 0),
      ingreso_tracking: Number(totRow.ingreso_tracking || 0),
      alertas_sos: Number(totRow.alertas_sos || 0),
    },
    ranking,
    top_motivos_cancelacion_o_regestion: cancelMotivosRes?.[0] || [],
  };
}

// === SEGMENTO: EJECUTOR TOOL 2 - LISTADO DE MUESTRA DE ÓRDENES / BOLETAS CON CITAS ===
async function execSearchOrdersSample(
  args: Record<string, any>,
  ctx: AssistantQueryInput,
  citationsMap: Map<number, AssistantOrderCitation>
): Promise<Record<string, any>> {
  const { where, sqlParams, effectiveService, appliedRangeLabel } = buildDateAndRoleScope({
    ctx,
    requestedServices: args.services,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
  });

  if (args.partner && String(args.partner).trim()) {
    const pLike = `%${String(args.partner).trim()}%`;
    where.push(`(v.ops_partner LIKE ? OR v.partner LIKE ?)`);
    sqlParams.push(pLike, pLike);
  }
  if (args.sector && String(args.sector).trim()) {
    const sLike = `%${String(args.sector).trim()}%`;
    where.push(`(v.sector_operativo LIKE ? OR v.ops_zona LIKE ?)`);
    sqlParams.push(sLike, sLike);
  }
  if (args.distrito && String(args.distrito).trim()) {
    where.push(`v.distrito LIKE ?`);
    sqlParams.push(`%${String(args.distrito).trim()}%`);
  }
  if (args.cuadrilla && String(args.cuadrilla).trim()) {
    const cLike = `%${String(args.cuadrilla).trim()}%`;
    where.push(`(v.ops_cuadrilla LIKE ? OR v.cuadrilla LIKE ?)`);
    sqlParams.push(cLike, cLike);
  }
  if (args.motivoFinKeyword && String(args.motivoFinKeyword).trim()) {
    where.push(`v.ops_motivo_fin LIKE ?`);
    sqlParams.push(`%${String(args.motivoFinKeyword).trim()}%`);
  }
  if (args.ingresoTracking === 'SI' || args.ingresoTracking === 'NO') {
    where.push(`COALESCE(v.ingreso_tracking, 'NO') = ?`);
    sqlParams.push(args.ingresoTracking);
  }
  if (args.soloSos) {
    where.push(SQL_IS_SOS);
  }
  if (args.keyword && String(args.keyword).trim()) {
    const kLike = `%${String(args.keyword).trim()}%`;
    where.push(`(
      CAST(v.orden_id AS CHAR) LIKE ?
      OR v.ticket LIKE ?
      OR v.cliente LIKE ?
      OR v.ops_num_doc LIKE ?
      OR v.ops_motivo_fin LIKE ?
      OR v.ops_cuadrilla LIKE ?
    )`);
    sqlParams.push(kLike, kLike, kLike, kLike, kLike, kLike);
  }

  appendEstadoCategorySql(where, args.estadoCategory);

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(20, Math.max(1, Number(args.limit) || 12));
  const virtualTipoSql = getVirtualTipoOperacionSql('v');

  const [rows]: any = await pool.query(
    `
    SELECT
      v.orden_id,
      v.ticket,
      v.ops_num_doc,
      v.ops_codi_segui_clien,
      COALESCE(NULLIF(TRIM(v.cliente), ''), 'Cliente WIN') AS cliente,
      COALESCE(v.telefono, '') AS telefono,
      DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m/%Y') AS fecha_fmt,
      ${virtualTipoSql} AS tipo_operacion,
      COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR') AS sector_operativo,
      COALESCE(NULLIF(TRIM(v.distrito), ''), '-') AS distrito,
      COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
      COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla,
      COALESCE(NULLIF(TRIM(v.ops_estado), ''), NULLIF(TRIM(v.estado_ot), ''), 'SIN ESTADO') AS estado_ot,
      v.ops_motivo_fin,
      v.se_envio_wsp,
      v.estado_wsp,
      v.ingreso_tracking,
      v.pulso_soporte
    FROM mat_funnel_casos_360 v
    ${whereSql}
    ORDER BY v.fecha_solicitud_dia DESC, v.orden_id DESC
    LIMIT ?
    `,
    [...sqlParams, limit]
  );

  const ordenes = (rows || []).map((r: any) => {
    const partnerClean = cleanPartnerName(r.partner_raw);
    const esSos = ['SI', 'SÍ', '1', 'TRUE'].includes(
      String(r.pulso_soporte || '').trim().toUpperCase()
    );
    const motivoStr = r.ops_motivo_fin ? String(r.ops_motivo_fin).trim() : null;

    const citation: AssistantOrderCitation = {
      orden_id: Number(r.orden_id),
      ticket: String(r.ticket || r.ops_codi_segui_clien || '-'),
      cod_segui: String(r.ops_codi_segui_clien || r.ticket || '-'),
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
      gravedad: null,
      motivo_homologado: motivoStr,
      responsable_quiebre: null,
      accion_recomendada: null,
      resumen_ejecutivo: motivoStr
        ? `Estado: ${r.estado_ot} • Motivo cierre: ${motivoStr}`
        : `Estado: ${r.estado_ot} • WSP: ${r.se_envio_wsp || 'NO'} • Tracking: ${r.ingreso_tracking || 'NO'}`,
      es_sos: esSos,
      num_mensajes: 0,
      snippet: motivoStr
        ? `${r.estado_ot} — ${motivoStr}`
        : `OT ${r.estado_ot} (${partnerClean} • ${r.cuadrilla})`,
    };

    citationsMap.set(citation.orden_id, citation);

    return {
      orden_id: citation.orden_id,
      ticket: citation.ticket,
      cod_segui: citation.cod_segui,
      documento_dni: citation.documento_dni,
      fecha: citation.fecha_fmt,
      cliente: citation.cliente,
      servicio: citation.tipo_operacion,
      partner: partnerClean,
      cuadrilla: citation.cuadrilla,
      sector: citation.sector_operativo,
      distrito: citation.distrito,
      estado_ot: citation.estado_ot,
      motivo_fin: motivoStr,
      wsp: r.se_envio_wsp || 'NO',
      ingreso_tracking: r.ingreso_tracking || 'NO',
      es_sos: esSos,
    };
  });

  return {
    rango_aplicado: appliedRangeLabel,
    servicio_aplicado: effectiveService,
    encontrados: ordenes.length,
    ordenes,
  };
}

// === SEGMENTO: EJECUTOR TOOL 3 - BOT TELEGRAM (AZURE SQL SERVER: ASESORES, CARGOS Y TOKENS) ===
async function execQueryTelegramBotAnalytics(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { effStart, effEnd, applyDates, appliedRangeLabel } = resolveDateBounds({
    ctx,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
  });

  const asesor = String(args.asesor || 'TODOS').trim() || 'TODOS';
  const cargo = String(args.cargo || 'TODOS').trim() || 'TODOS';
  const estado = String(args.estado || 'TODOS').trim() || 'TODOS';
  const tipoSolicitud = String(args.tipoSolicitud || 'TODOS').trim() || 'TODOS';
  const q = String(args.searchKeyword || '').trim();
  const onlyAuto = Boolean(args.onlyAuto);

  const [asesorRawList, cargoFilterSpec] = await Promise.all([
    asesor !== 'TODOS' && asesor !== 'SIN_ASESOR'
      ? resolveRawNamesForFilter(asesor)
      : Promise.resolve(undefined),
    cargo !== 'TODOS' ? resolveCargoFilterSpec(cargo) : Promise.resolve(undefined),
  ]);

  const analytics = await getTelegramAnalytics({
    startDate: effStart,
    endDate: effEnd,
    ignoreDates: !applyDates,
    q,
    estado,
    tipoSolicitud,
    asesor,
    asesorRawList,
    cargo,
    hora: null,
    intervalMinutes: 60,
    onlyAuto,
    tzOffset: -5,
    forceRefresh: false,
  });

  let tokenValidation: any = undefined;
  if (args.includeTokenValidation) {
    const tokRes = await getTelegramTokenStats({
      startDate: effStart,
      endDate: effEnd,
      ignoreDates: !applyDates,
      q,
      estado,
      tipoSolicitud,
      asesor,
      asesorRawList,
      cargo,
      cargoFilterSpec,
      hora: null,
      intervalMinutes: 60,
      onlyAuto,
      tzOffset: -5,
      forceRefresh: false,
    });
    tokenValidation = {
      ...tokRes.tokenStats,
      byTecnico: (tokRes.tokenStats?.byTecnico || []).slice(0, 20),
    };
  }

  return {
    rango_aplicado_hora_peru: appliedRangeLabel,
    cargo_filtrado: cargo,
    kpis: analytics.kpis,
    desglose_por_cargo: (analytics as any).byCargo || null,
    por_estado_solicitud: analytics.summary?.byEstado || [],
    por_tipo_solicitud: analytics.summary?.byTipoSolicitud || [],
    top_personal_homologado: (analytics.byAsesor || []).slice(0, 20),
    horas_con_actividad: (analytics.byHora || []).filter((h: any) => h.total > 0),
    validacion_tokens_tecnicos: tokenValidation || 'No solicitada (usa includeTokenValidation=true si preguntan por Pin_token vs token_cl)',
  };
}

// === SEGMENTO: EJECUTOR TOOL 4 - LLAMADAS CALL CENTER ATC (MAT_ATC_LLAMADAS_360) ===
async function execQueryAtcCallsAnalytics(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { effStart, effEnd, applyDates, appliedRangeLabel } = resolveDateBounds({
    ctx,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
  });

  const where: string[] = [];
  const sqlParams: any[] = [];

  if (applyDates) {
    where.push(`m.fecha_llamada >= ? AND m.fecha_llamada <= ?`);
    sqlParams.push(effStart, effEnd);
  }

  const effectiveService = resolveEffectiveServiceScope(ctx, args.services);
  if (
    effectiveService &&
    effectiveService !== 'Todos' &&
    effectiveService !== 'Todos los servicios'
  ) {
    const srvs = effectiveService
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (srvs.length > 0) {
      where.push(
        `(m.tiene_orden = 0 OR UPPER(COALESCE(m.tipo_operacion, '')) IN (${srvs.map(() => '?').join(',')}))`
      );
      sqlParams.push(...srvs);
    }
  }

  if (args.partner && String(args.partner).trim()) {
    where.push(`m.partner LIKE ?`);
    sqlParams.push(`%${String(args.partner).trim()}%`);
  }
  if (args.motivoKeyword && String(args.motivoKeyword).trim()) {
    const mLike = `%${String(args.motivoKeyword).trim()}%`;
    where.push(`(m.motivo_llamada LIKE ? OR m.comentario_llamada LIKE ?)`);
    sqlParams.push(mLike, mLike);
  }
  if (args.cohorte && args.cohorte !== 'TODOS') {
    where.push(`m.cohorte_seguimiento = ?`);
    sqlParams.push(String(args.cohorte).trim().toUpperCase());
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [kpiRes, byCohorteRes, byMotivoRes, byPartnerRes, byTramoRes]: any = await Promise.all([
    pool.query(
      `
      SELECT
        COUNT(*) AS total_llamadas,
        COALESCE(SUM(m.tiene_orden = 1), 0) AS llamadas_con_orden,
        COALESCE(SUM(m.tiene_orden = 0), 0) AS llamadas_sin_orden,
        COALESCE(SUM(m.tiene_orden = 1 AND m.ingreso_tracking = 'SI'), 0) AS con_ingreso_tracking,
        COALESCE(SUM(m.tiene_orden = 1 AND COALESCE(m.ingreso_tracking, 'NO') != 'SI' AND m.se_envio_wsp = 'SI'), 0) AS wsp_sin_tracking,
        COALESCE(SUM(m.tiene_orden = 1 AND COALESCE(m.ingreso_tracking, 'NO') != 'SI' AND COALESCE(m.se_envio_wsp, 'NO') != 'SI'), 0) AS sin_wsp,
        COUNT(DISTINCT m.orden_id) AS ordenes_unicas_afectadas
      FROM mat_atc_llamadas_360 m
      ${whereSql}
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT m.cohorte_seguimiento AS cohorte, COUNT(*) AS llamadas, COUNT(DISTINCT m.orden_id) AS ordenes_unicas
      FROM mat_atc_llamadas_360 m
      ${whereSql}
      GROUP BY m.cohorte_seguimiento
      ORDER BY llamadas DESC
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT COALESCE(NULLIF(TRIM(m.motivo_llamada), ''), 'SIN MOTIVO') AS motivo, COUNT(*) AS llamadas
      FROM mat_atc_llamadas_360 m
      ${whereSql}
      GROUP BY motivo
      ORDER BY llamadas DESC
      LIMIT 10
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT COALESCE(NULLIF(TRIM(m.partner), ''), 'SIN PARTNER') AS partner_raw, COUNT(*) AS llamadas, COUNT(DISTINCT m.orden_id) AS ordenes
      FROM mat_atc_llamadas_360 m
      ${whereSql ? `${whereSql} AND` : 'WHERE'} m.tiene_orden = 1
      GROUP BY partner_raw
      ORDER BY llamadas DESC
      LIMIT 30
      `,
      sqlParams
    ),
    pool.query(
      `
      SELECT COALESCE(NULLIF(TRIM(m.tramo_orden), ''), 'SIN TRAMO') AS tramo, COUNT(*) AS llamadas
      FROM mat_atc_llamadas_360 m
      ${whereSql ? `${whereSql} AND` : 'WHERE'} m.tiene_orden = 1
      GROUP BY tramo
      ORDER BY llamadas DESC
      LIMIT 8
      `,
      sqlParams
    ),
  ]);

  const partnerMap = new Map<string, { partner: string; llamadas: number; ordenes: number }>();
  for (const r of byPartnerRes?.[0] || []) {
    const pClean = cleanPartnerName(r.partner_raw);
    const cur = partnerMap.get(pClean) || { partner: pClean, llamadas: 0, ordenes: 0 };
    cur.llamadas += Number(r.llamadas || 0);
    cur.ordenes += Number(r.ordenes || 0);
    partnerMap.set(pClean, cur);
  }

  return {
    rango_aplicado: appliedRangeLabel,
    servicio_aplicado: effectiveService,
    kpis: kpiRes?.[0]?.[0] || {},
    por_cohorte_seguimiento: byCohorteRes?.[0] || [],
    por_motivo_llamada: byMotivoRes?.[0] || [],
    por_partner: Array.from(partnerMap.values())
      .sort((a, b) => b.llamadas - a.llamadas)
      .slice(0, 12),
    por_tramo_horario: byTramoRes?.[0] || [],
  };
}

// === SEGMENTO: EJECUTOR TOOL 5 - EXPERIENCIA Y ENCUESTAS CSAT (ENCUESTA_APP) ===
async function execQueryCsatAnalytics(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { effStart, effEnd, applyDates, appliedRangeLabel } = resolveDateBounds({
    ctx,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
  });

  const where: string[] = [];
  const sqlParams: any[] = [];

  if (applyDates) {
    where.push(
      `ea.fecha_registro >= CONCAT(?, ' 00:00:00') AND ea.fecha_registro <= CONCAT(?, ' 23:59:59')`
    );
    sqlParams.push(effStart, effEnd);
  }

  const effectiveService = resolveEffectiveServiceScope(ctx, args.services);
  const srvFilter = buildStrictOrderTypeSql(
    effectiveService,
    getServicioToTipoMap(),
    'v.tipo_operacion'
  );
  if (srvFilter.params.length > 0) {
    where.push(srvFilter.sql);
    sqlParams.push(...srvFilter.params);
  }

  if (args.partner && String(args.partner).trim()) {
    const pLike = `%${String(args.partner).trim()}%`;
    where.push(`(v.ops_partner LIKE ? OR v.partner LIKE ?)`);
    sqlParams.push(pLike, pLike);
  }
  if (args.maxStars && Number(args.maxStars) >= 1 && Number(args.maxStars) <= 5) {
    where.push(`ea.satisfaccion_atencion <= ?`);
    sqlParams.push(Number(args.maxStars));
  }
  if (args.onlyWithComments) {
    where.push(`ea.comentarios IS NOT NULL AND TRIM(ea.comentarios) != ''`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const [rows]: any = await pool.query(
    `
    SELECT
      ea.id,
      COALESCE(NULLIF(TRIM(ea.orden_id), ''), CAST(v.orden_id AS CHAR)) AS orden_id,
      ea.satisfaccion_atencion,
      ea.facilidad_uso,
      ea.satisfaccion_experiencia,
      ea.seguridad_datos_tecnico,
      ea.comentarios,
      DATE_FORMAT(ea.fecha_registro, '%d/%m/%Y %H:%i') AS fecha_fmt,
      COALESCE(NULLIF(TRIM(v.cliente), ''), 'Cliente WIN') AS cliente,
      COALESCE(NULLIF(TRIM(v.ops_partner), ''), v.partner, 'SIN PARTNER') AS partner_raw,
      COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), v.cuadrilla, 'SIN CUADRILLA') AS cuadrilla
    FROM encuesta_app ea
    LEFT JOIN mat_funnel_casos_360 v ON v.orden_id = COALESCE(
      NULLIF(ea.orden_id_num, 0),
      CAST(NULLIF(TRIM(ea.orden_id), '') AS UNSIGNED)
    )
    ${whereSql}
    ORDER BY ea.fecha_registro DESC
    LIMIT 500
    `,
    sqlParams
  );

  const list: any[] = rows || [];
  let sumAtn = 0;
  let cntAtn = 0;
  let top2Atn = 0;
  let sumFac = 0;
  let cntFac = 0;
  let sumExp = 0;
  let cntExp = 0;
  let segSi = 0;
  let segNo = 0;

  const pMap = new Map<
    string,
    { partner: string; encuestas: number; sumAtn: number; cntAtn: number; detractores: number }
  >();

  for (const r of list) {
    const atn = Number(r.satisfaccion_atencion || 0);
    const fac = Number(r.facilidad_uso || 0);
    const exp = Number(r.satisfaccion_experiencia || 0);
    const segRaw = String(r.seguridad_datos_tecnico || '').trim().toUpperCase();

    if (atn > 0) {
      sumAtn += atn;
      cntAtn++;
      if (atn >= 4) top2Atn++;
    }
    if (fac > 0) {
      sumFac += fac;
      cntFac++;
    }
    if (exp > 0) {
      sumExp += exp;
      cntExp++;
    }
    if (segRaw) {
      if (['SI', 'SÍ', '1', 'TRUE', '4', '5'].some((v) => segRaw.includes(v))) segSi++;
      else segNo++;
    }

    const pClean = cleanPartnerName(r.partner_raw);
    const pCur = pMap.get(pClean) || {
      partner: pClean,
      encuestas: 0,
      sumAtn: 0,
      cntAtn: 0,
      detractores: 0,
    };
    pCur.encuestas++;
    if (atn > 0) {
      pCur.sumAtn += atn;
      pCur.cntAtn++;
      if (atn <= 3) pCur.detractores++;
    }
    pMap.set(pClean, pCur);
  }

  const comentarios = list
    .filter((r) => r.comentarios && String(r.comentarios).trim())
    .slice(0, 15)
    .map((r) => ({
      orden_id: r.orden_id,
      fecha: r.fecha_fmt,
      cliente: r.cliente,
      partner: cleanPartnerName(r.partner_raw),
      cuadrilla: r.cuadrilla,
      estrellas_atencion: r.satisfaccion_atencion,
      comentario: String(r.comentarios).trim().slice(0, 240),
    }));

  return {
    rango_aplicado: appliedRangeLabel,
    servicio_aplicado: effectiveService,
    kpis: {
      total_encuestas: list.length,
      avg_atencion: cntAtn > 0 ? Number((sumAtn / cntAtn).toFixed(2)) : 0,
      csat_top2_pct: cntAtn > 0 ? Number(((top2Atn / cntAtn) * 100).toFixed(1)) : 0,
      avg_facilidad_uso: cntFac > 0 ? Number((sumFac / cntFac).toFixed(2)) : 0,
      avg_experiencia: cntExp > 0 ? Number((sumExp / cntExp).toFixed(2)) : 0,
      seguridad_tecnico_si: segSi,
      seguridad_tecnico_no: segNo,
    },
    por_partner: Array.from(pMap.values())
      .map((p) => ({
        partner: p.partner,
        encuestas: p.encuestas,
        avg_atencion: p.cntAtn > 0 ? Number((p.sumAtn / p.cntAtn).toFixed(2)) : 0,
        detractores_1_a_3: p.detractores,
      }))
      .sort((a, b) => b.encuestas - a.encuestas),
    muestra_comentarios_clientes: comentarios,
  };
}

// === SEGMENTO: EJECUTOR TOOL 6 - ESTADÍSTICAS DE AUDITORÍA DE CHATS ===
async function execGetChatAuditStats(
  args: Record<string, any>,
  ctx: AssistantQueryInput
): Promise<Record<string, any>> {
  const { where, sqlParams, effectiveService, appliedRangeLabel } = buildDateAndRoleScope({
    ctx,
    requestedServices: args.services,
    customStartDate: args.customStartDate,
    customEndDate: args.customEndDate,
    useAllDates: Boolean(args.useAllDates),
    includeChatActivityDate: Boolean(args.customStartDate),
  });

  if (args.soloSos) {
    where.push(`(${SQL_IS_SOS} OR lc.orden_id IS NOT NULL)`);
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
        COUNT(DISTINCT CASE WHEN ${SQL_IS_SOS} OR lc.orden_id IS NOT NULL THEN v.orden_id END) AS total_sos,
        COUNT(DISTINCT CASE WHEN UPPER(COALESCE(h.semaforo_sla, '')) LIKE '%ROJO%' THEN v.orden_id END) AS total_sla_rojo,
        COUNT(DISTINCT CASE WHEN a.orden_id IS NULL THEN v.orden_id END) AS chats_vivos_sin_auditar
      FROM mat_funnel_casos_360 v
      LEFT JOIN historial_chats_mantra h ON h.orden_id = v.orden_id
      ${latestLcJoin}
      LEFT JOIN chat_ai_audits a ON a.orden_id = v.orden_id
      ${whereSql ? `${whereSql} AND` : 'WHERE'} (
        JSON_LENGTH(h.ultimos_mensajes_json) > 1
        OR lc.orden_id IS NOT NULL
        OR ${SQL_IS_SOS}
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
      LIMIT 40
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
    servicio_aplicado: effectiveService,
    universo_chats_vivos: universeRes?.[0]?.[0] || {},
    resumen_auditados_ia: summaryRes?.[0]?.[0] || {},
    por_partner: Array.from(partnerMap.values())
      .sort((a, b) => b.criticos_altos - a.criticos_altos || b.total - a.total)
      .slice(0, 15),
    por_motivo: byMotivoRes?.[0] || [],
    por_responsable: byRespRes?.[0] || [],
  };
}

// === SEGMENTO: EJECUTOR TOOL 7 - BÚSQUEDA DE CONVERSACIONES ===
async function runConversationSqlPass(
  opts: {
    services?: unknown;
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
    requestedServices: opts.services,
    customStartDate: opts.customStartDate,
    customEndDate: opts.customEndDate,
    useAllDates: opts.useAllDates,
    includeChatActivityDate: Boolean(opts.customStartDate),
  });

  where.push(`(
    JSON_LENGTH(h.ultimos_mensajes_json) > 1
    OR lc.orden_id IS NOT NULL
    OR a.orden_id IS NOT NULL
    OR ${SQL_IS_SOS}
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
            OR ${SQL_IS_SOS}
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
    where.push(`(${SQL_IS_SOS} OR lc.orden_id IS NOT NULL)`);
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
  const virtualTipoSql = getVirtualTipoOperacionSql('v');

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
      ${virtualTipoSql} AS tipo_operacion,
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
      services: args.services,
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
        services: args.services,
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
          services: args.services,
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

// === SEGMENTO: EJECUTOR TOOL 8 - FICHA 360 COMPLETA (MYSQL + MANTRA + WEB SOS + BOT TELEGRAM) ===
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

  const ceilingScope = ctx.roleAllowedScope || ctx.serviceScope;
  const srvFilter = buildStrictOrderTypeSql(
    ceilingScope,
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

  const virtualTipoSql = getVirtualTipoOperacionSql('v');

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
        ${virtualTipoSql} AS tipo_operacion,
        COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR') AS sector_operativo,
        COALESCE(NULLIF(TRIM(v.distrito), ''), '-') AS distrito,
        COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
        COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla,
        COALESCE(NULLIF(TRIM(v.ops_estado), ''), v.estado_ot, 'Sin estado') AS estado_ot,
        v.ops_motivo_fin,
        v.se_envio_wsp,
        v.ingreso_tracking,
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

    const [byPhoneMantra, tgHistoryRes] = await Promise.all([
      (!h || !h.ultimos_mensajes_json) && phone9.length === 9
        ? pool
            .query(
              `SELECT orden_id, phone, estado_chat, semaforo_sla, quien_tiene_la_palabra, ultimos_mensajes_json FROM historial_chats_mantra WHERE phone LIKE ? ORDER BY orden_id DESC LIMIT 1`,
              [`%${phone9}`]
            )
            .catch(() => [[]])
        : Promise.resolve([[]]),
      queryTelegramRequestsByOrderId(oid).catch(() => ({ rows: [] })),
    ]);

    if ((!h || !h.ultimos_mensajes_json) && Array.isArray(byPhoneMantra?.[0]) && byPhoneMantra[0][0]) {
      h = byPhoneMantra[0][0];
    }

    const { messages } = parseChronologicalMessages(
      h?.ultimos_mensajes_json,
      lc?.mensajes_json
    );

    const telegramSolicitudes = (tgHistoryRes?.rows || []).slice(0, 6).map((tr: any) => {
      let ctxInfo: Record<string, any> = {};
      try {
        ctxInfo = JSON.parse(String(tr.CONTEXTO ?? tr.contexto ?? '{}'));
      } catch {
        ctxInfo = {};
      }
      return {
        id: tr.ID ?? tr.id,
        tipo_solicitud: tr.TIPO_SOLICITUD ?? tr.tipo_solicitud,
        estado: tr.ESTADO ?? tr.estado,
        asesor_nombre: tr.ASESOR_NOMBRE ?? tr.asesor_nombre,
        fecha_creacion: tr.FECHA_CREACION ?? tr.fecha_creacion,
        pin_token: ctxInfo.Pin_token ?? ctxInfo.pin_token ?? null,
        token_cl: ctxInfo.token_cl ?? ctxInfo.TOKEN_CL ?? null,
        aprobado_automaticamente: ctxInfo.aprobado_automaticamente ?? null,
      };
    });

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
      motivo_homologado: mf?.motivo_homologado || mf?.ops_motivo_fin || null,
      responsable_quiebre: mf?.responsable_quiebre || null,
      accion_recomendada: mf?.accion_recomendada || null,
      resumen_ejecutivo: mf?.resumen_ejecutivo || null,
      es_sos: esSos,
      num_mensajes: messages.length,
      snippet: String(
        mf?.resumen_ejecutivo ||
          (lastClientMsg ? `Cliente: "${lastClientMsg.texto}"` : null) ||
          messages[messages.length - 1]?.texto ||
          mf?.ops_motivo_fin ||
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
      wsp_enviado: mf?.se_envio_wsp || null,
      ingreso_tracking: mf?.ingreso_tracking || null,
      alerta_sos: lc?.motivo || (esSos ? 'SI' : 'NO'),
      solicitudes_bot_telegram: telegramSolicitudes,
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
      transcripcion_chat: messages
        .slice(-35)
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

// === SEGMENTO: ORQUESTADOR CON PRE-HIDRATACIÓN + GEMINI MULTI-TOOL FUNCTION CALLING ===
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
    preloadedBlock = `\n\n[RESULTADO REAL PRE-CONSULTADO EN BD PARA IDENTIFICADORES ${JSON.stringify(
      detectedCodes
    )}]:\n${JSON.stringify(preloaded)}`;
  }

  const systemInstruction = `Eres Asistente EnRuta, Analista Operativo 360° e Investigador de Datos de WIN en Ruta (Perú).
Estás conectado en tiempo real a TODAS las bases de datos de la plataforma:
1. MySQL (BD_Phoenix):
   - Órdenes / Boletas / Operaciones de Campo / Funnel WSP y Tracking (mat_funnel_casos_360) -> usa query_orders_analytics y search_orders_sample.
   - Llamadas Call Center ATC y Deflexión (mat_atc_llamadas_360) -> usa query_atc_calls_analytics.
   - Encuestas de Satisfacción CSAT (encuesta_app) -> usa query_csat_analytics.
   - Conversaciones WhatsApp Mantra, Chat Web SOS y Auditoría IA -> usa get_chat_audit_stats, search_conversations y get_order_chat_transcript.
2. Azure SQL Server (telegram-bot-db):
   - Bot Telegram de Técnicos (solicitudes aprobadas/pendientes, autoaprobación bot, TMO y SLA por Cargo Asesor/Supervisor, horas pico y validación de Pin_token vs token_cl por técnico) -> usa query_telegram_bot_analytics.

Referencias temporales reales (Hora Perú UTC-5):
- HOY es: ${limaDates.today}
- AYER fue: ${limaDates.yesterday}
- Últimos 7 días: ${limaDates.last7Days} al ${limaDates.today}
- Inicio de mes actual: ${limaDates.monthStart}
- Rango seleccionado actualmente en el Header de la web: ${input.ignoreDates ? 'Todo el historial' : `${input.startDate} al ${input.endDate}`}
- Filtro de servicio en el Header: ${input.serviceScope}
- Servicios permitidos por el Rol del usuario: ${input.roleAllowedScope || input.serviceScope}

Reglas de oro de precisión analítica y CERO fricción:
1. PROHIBIDO PEDIR FECHAS AL USUARIO:
   - Si el usuario NO menciona fechas (ej. "¿cuál es el partner con más casos cancelados?"), ejecuta la herramienta DE INMEDIATO sin pasar customStartDate ni customEndDate (el sistema usa automáticamente el rango activo del Header: ${input.ignoreDates ? 'Todo el historial' : `${input.startDate} al ${input.endDate}`}).
   - Si dice "hoy", usa customStartDate="${limaDates.today}" y customEndDate="${limaDates.today}".
   - Si dice "ayer", usa customStartDate="${limaDates.yesterday}" y customEndDate="${limaDates.yesterday}".
   - Si menciona UN SOLO DÍA (ej. "del 13 de diciembre", "13/12"), asume el año actual (${limaDates.today.slice(0, 4)}) y pon esa misma fecha en customStartDate Y en customEndDate. JAMÁS preguntes cuál es la fecha de fin.
2. Vocabulario WIN: "boletas", "órdenes", "OTs", "casos" o "visitas" son órdenes operativas en mat_funnel_casos_360 -> USA query_orders_analytics (y search_orders_sample si piden ver las boletas). NUNCA pongas "LIMA" o "PROVINCIA" en partner; usa services (["INSTA - LIMA"], ["INSTA - PROV"], ["AVER - LIMA"], ["AVER - PROV"], ["POSTVENTA"], ["GARANTIA"], ["REITERADA"]).
3. Respuesta ejecutiva a la primera: cuando pregunten "¿cuál es el partner/sector/motivo con más X?", entrega directamente el #1 destacado seguido del Top 3–5 de contexto, indicando volumen, total de órdenes del grupo, % que representa (ej. cancelacion_pct o efectividad_pct) y los principales motivos de cierre devueltos por la consulta.
4. En preguntas de Bot Telegram sobre tokens de técnicos (Pin_token vs token_cl), llama a query_telegram_bot_analytics con includeTokenValidation=true.`;

  const contents: any[] = [];
  const trimmedHistory = (input.history || []).slice(-6);
  for (const h of trimmedHistory) {
    if (!h.content || !String(h.content).trim()) continue;
    contents.push({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(h.content).slice(0, 2400) }],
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

  for (let step = 0; step < 6; step++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemInstruction }] },
        contents,
        tools: ASSISTANT_TOOLS,
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: 4096,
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
        .filter((p) => !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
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
        if (fnName === 'query_orders_analytics') {
          toolResult = await execQueryOrdersAnalytics(fnArgs, input);
        } else if (fnName === 'search_orders_sample') {
          toolResult = await execSearchOrdersSample(fnArgs, input, citationsMap);
        } else if (fnName === 'query_telegram_bot_analytics') {
          toolResult = await execQueryTelegramBotAnalytics(fnArgs, input);
        } else if (fnName === 'query_atc_calls_analytics') {
          toolResult = await execQueryAtcCallsAnalytics(fnArgs, input);
        } else if (fnName === 'query_csat_analytics') {
          toolResult = await execQueryCsatAnalytics(fnArgs, input);
        } else if (fnName === 'get_chat_audit_stats') {
          toolResult = await execGetChatAuditStats(fnArgs, input);
        } else if (fnName === 'search_conversations') {
          toolResult = await execSearchConversations(fnArgs, input, citationsMap);
        } else if (fnName === 'get_order_chat_transcript') {
          toolResult = await execGetOrderChatTranscript(fnArgs, input, citationsMap);
        } else {
          toolResult = { error: `Herramienta desconocida: ${fnName}` };
        }
      } catch (toolErr: any) {
        toolResult = { error: toolErr?.message || 'Error ejecutando consulta en BD' };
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
      'No pude completar la síntesis en este intento. Prueba reformulando la consulta o indicando rango de fechas y módulo.',
    citations: Array.from(citationsMap.values()).slice(0, 15),
    toolsUsed: Array.from(new Set(toolsUsed)),
  };
}