import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth, enforceRoleServiceScope } from '../auth/middleware';
import { runChatAssistantQuery } from '../services/chatAssistant.service';

const router = Router();

// === SEGMENTO: VALIDACIÓN ZOD DEL ENDPOINT CONVERSACIONAL DE CHATS ===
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
    const todayIso = new Date().toLocaleDateString('en-CA');
    const { message, history, startDate, endDate, ignoreDates, service } = parsed.data;
    const scopedService = enforceRoleServiceScope(req, service);

    const result = await runChatAssistantQuery({
      message,
      history,
      startDate: /^\d{4}-\d{2}-\d{2}$/.test(startDate) ? startDate : todayIso,
      endDate: /^\d{4}-\d{2}-\d{2}$/.test(endDate) ? endDate : todayIso,
      ignoreDates,
      serviceScope: scopedService,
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

export default router;