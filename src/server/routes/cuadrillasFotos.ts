import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import {
  enhanceCuadrillaPhotoWithAi,
  listCuadrillasFotos,
  updateCuadrillaPhotoReview,
  type PhotoFilterStatus,
} from '../services/cuadrillasFotos.service';

const router = Router();

const ReviewBodySchema = z.object({
  action: z.enum(['APROBAR', 'DESAPROBAR', 'DESCARTAR_MEJORA']),
  motivo: z.string().trim().max(50).optional(),
});

// === SEGMENTO: GET /api/cuadrillas-fotos (LISTADO PAGINADO Y KPIS) ===
router.get('/cuadrillas-fotos', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const payload = await listCuadrillasFotos({
      q: String(req.query.q || '').trim(),
      partner: String(req.query.partner || 'TODOS').trim(),
      estado: String(req.query.estado || 'TODOS').trim(),
      photoStatus: String(req.query.photoStatus || 'TODOS').trim() as PhotoFilterStatus,
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 24,
    });
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en GET /api/cuadrillas-fotos:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: POST /api/cuadrillas-fotos/:id/mejorar-ia (GEMINI STUDIO ID PORTRAIT) ===
router.post('/cuadrillas-fotos/:id/mejorar-ia', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const rowId = String(req.params.id || '').trim();
  if (!rowId) {
    return res.status(400).json({ ok: false, error: 'ID de registro inválido.' });
  }

  try {
    const result = await enhanceCuadrillaPhotoWithAi(rowId);
    return res.json(result);
  } catch (err: any) {
    console.error(`❌ Error mejorando foto ID ${rowId} con IA:`, err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: PATCH /api/cuadrillas-fotos/:id/revision (APROBAR / DESAPROBAR / DESCARTAR IA) ===
router.patch('/cuadrillas-fotos/:id/revision', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const rowId = String(req.params.id || '').trim();
  const parsed = ReviewBodySchema.safeParse(req.body);
  if (!rowId || !parsed.success) {
    return res.status(400).json({ ok: false, error: 'Parámetros de revisión inválidos.' });
  }

  try {
    const result = await updateCuadrillaPhotoReview(rowId, parsed.data);
    return res.json(result);
  } catch (err: any) {
    console.error(`❌ Error actualizando revisión de foto ID ${rowId}:`, err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;