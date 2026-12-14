import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth, enforceRoleServiceScope } from '../auth/middleware';
import { runChatAssistantQuery } from '../services/chatAssistant.service';
import { buildXlsxBuffer } from './cohorts';

const router = Router();

// === SEGMENTO: VALIDACIÓN ZOD DEL ENDPOINT ANALÍTICO 360 ===
const AssistantRequestSchema = z.object({
  message: z.string().trim().min(2, 'Escribe una instrucción o consulta.').max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      })
    )
    .max(12)
    .default([]),
  startDate: z.string().trim().optional().default(''),
  endDate: z.string().trim().optional().default(''),
  ignoreDates: z.boolean().optional().default(false),
  service: z.string().trim().optional().default('Todos los servicios'),
});

const CitationExportItemSchema = z.object({
  orden_id: z.number(),
  ticket: z.string().optional().default('-'),
  cod_segui: z.string().optional().default('-'),
  documento_dni: z.string().optional().default('-'),
  cliente: z.string().optional().default(''),
  telefono: z.string().optional().default(''),
  fecha_fmt: z.string().optional().default(''),
  tipo_operacion: z.string().optional().default(''),
  sector_operativo: z.string().optional().default(''),
  distrito: z.string().optional().default(''),
  partner: z.string().optional().default(''),
  cuadrilla: z.string().optional().default(''),
  estado_ot: z.string().optional().default(''),
  gravedad: z.string().nullable().optional().default(null),
  motivo_homologado: z.string().nullable().optional().default(null),
  responsable_quiebre: z.string().nullable().optional().default(null),
  accion_recomendada: z.string().nullable().optional().default(null),
  resumen_ejecutivo: z.string().nullable().optional().default(null),
  es_sos: z.boolean().optional().default(false),
  num_mensajes: z.number().optional().default(0),
  snippet: z.string().optional().default(''),
});

const ExportRequestSchema = z.object({
  title: z.string().trim().max(120).optional().default('Consulta Asistente EnRuta'),
  answer: z.string().max(12000).optional().default(''),
  citations: z.array(CitationExportItemSchema).min(1).max(300),
});

// === SEGMENTO: POST /api/chat-assistant/query ===
router.post('/chat-assistant/query', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const parsed = AssistantRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: parsed.error.issues[0]?.message || 'Parámetros inválidos.',
    });
  }

  try {
    const todayIso = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    const { message, history, startDate, endDate, ignoreDates, service } = parsed.data;
    const scopedService = enforceRoleServiceScope(req, service);
    const roleAllowedScope = enforceRoleServiceScope(req, 'Todos los servicios');

    const result = await runChatAssistantQuery({
      message,
      history,
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : todayIso,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : todayIso,
      ignoreDates,
      serviceScope: scopedService,
      roleAllowedScope,
    });

    return res.json(result);
  } catch (err: any) {
    console.error('❌ Error en POST /api/chat-assistant/query:', err.message);
    return res.status(500).json({
      ok: false,
      error: err.message || 'Error procesando consulta con IA.',
    });
  }
});

// === SEGMENTO: POST /api/chat-assistant/export (DESCARGA EXCEL .XLSX DE LA BÚSQUEDA) ===
router.post('/chat-assistant/export', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const parsed = ExportRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      ok: false,
      error: 'No hay registros válidos para exportar.',
    });
  }

  try {
    const { title, answer, citations } = parsed.data;

    const ordenesRows: (string | number)[][] = [
      [
        'N° Orden',
        'Ticket',
        'Cód. Seguimiento',
        'DNI / Documento',
        'Cliente',
        'Teléfono',
        'Fecha Solicitud',
        'Servicio',
        'Partner',
        'Cuadrilla',
        'Sector',
        'Distrito',
        'Estado OT',
        'Alerta SOS',
        'Gravedad IA',
        'Motivo / Cierre',
        'Responsable Quiebre',
        'Acción Recomendada',
        'Mensajes Chat',
        'Diagnóstico / Detalle',
      ],
    ];

    for (const c of citations) {
      ordenesRows.push([
        c.orden_id,
        c.ticket || '-',
        c.cod_segui || '-',
        c.documento_dni || '-',
        c.cliente || '-',
        c.telefono || '-',
        c.fecha_fmt || '-',
        c.tipo_operacion || '-',
        c.partner || '-',
        c.cuadrilla || '-',
        c.sector_operativo || '-',
        c.distrito || '-',
        c.estado_ot || '-',
        c.es_sos ? 'SI' : 'NO',
        c.gravedad || '-',
        c.motivo_homologado || '-',
        c.responsable_quiebre || '-',
        c.accion_recomendada || '-',
        c.num_mensajes || 0,
        c.resumen_ejecutivo || c.snippet || '-',
      ]);
    }

    const sheets: { name: string; rows: (string | number)[][] }[] = [
      { name: 'Casos_Encontrados', rows: ordenesRows },
    ];

    if (answer.trim()) {
      const summaryRows: (string | number)[][] = [
        ['Consulta / Contexto', title],
        ['Fecha Exportación', new Date().toLocaleString('es-PE', { timeZone: 'America/Lima' })],
        ['Total Casos Exportados', citations.length],
        ['', ''],
        ['Análisis Asistente EnRuta', ''],
        ...answer
          .split('\n')
          .filter((l) => l.trim().length > 0)
          .map((line) => [line.replace(/\*\*/g, ''), '']),
      ];
      sheets.push({ name: 'Analisis_IA', rows: summaryRows });
    }

    const buf = buildXlsxBuffer(sheets);
    const stamp = new Date().toISOString().slice(0, 10);

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Asistente_EnRuta_${stamp}.xlsx"`
    );
    return res.send(buf);
  } catch (err: any) {
    console.error('❌ Error exportando búsqueda de Asistente EnRuta:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;