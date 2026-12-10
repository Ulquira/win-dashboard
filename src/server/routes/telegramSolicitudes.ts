import { Router, Request, Response } from 'express';
import { requireAuth } from '../auth/middleware';
import {
  getTelegramUnifiedSummary,
  isAllowedTelegramTable,
  queryTelegramRequestsByOrderId,
  queryTelegramUnifiedRows,
  type TelegramOriginFilter,
} from '../services/telegramUnified.service';
import { getTelegramAnalytics } from '../services/telegramAnalytics.service';

const router = Router();

function parseOptionalHour(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '' || raw === 'TODAS') {
    return null;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 && num <= 23 ? num : null;
}

// === SEGMENTO: ENDPOINT DE RESUMEN DE PÍLDORAS ===
router.get('/telegram-solicitudes/summary', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const ignoreDates = req.query.ignoreDates === 'true' || (!startDate && !endDate);
    const q = String(req.query.q || '').trim();
    const forceRefresh = req.query.refresh === 'true';

    const payload = await getTelegramUnifiedSummary({
      startDate,
      endDate,
      ignoreDates,
      q,
      forceRefresh,
    });
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/summary:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: ENDPOINT PANEL DE CONTROL (ASESORES + HORAS PICO) ===
router.get('/telegram-solicitudes/analytics', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const ignoreDates = req.query.ignoreDates === 'true' || (!startDate && !endDate);
    const q = String(req.query.q || '').trim();
    const estado = String(req.query.estado || 'TODOS').trim();
    const tipoSolicitud = String(req.query.tipoSolicitud || 'TODOS').trim();
    const asesor = String(req.query.asesor || 'TODOS').trim();
    const hora = parseOptionalHour(req.query.hora);
    const onlyAuto = req.query.onlyAuto === 'true';
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;
    const forceRefresh = req.query.refresh === 'true';

    const payload = await getTelegramAnalytics({
      startDate,
      endDate,
      ignoreDates,
      q,
      estado,
      tipoSolicitud,
      asesor,
      hora,
      onlyAuto,
      tzOffset: Number.isInteger(tzOffset) ? tzOffset : -5,
      forceRefresh,
    });

    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/analytics:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: ENDPOINT HISTORIAL DE SOLICITUDES POR ORDEN_ID ===
router.get('/telegram-solicitudes/by-order/:ordenId', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const ordenId = Number(String(req.params.ordenId || '').replace(/\D/g, ''));
  if (!ordenId) {
    return res.status(400).json({ ok: false, error: 'Número de orden inválido' });
  }

  try {
    const payload = await queryTelegramRequestsByOrderId(ordenId);
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/by-order:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: ENDPOINT DE TABLA PRINCIPAL CON FILTRADO CRUZADO ===
router.get('/telegram-solicitudes/unified', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rawOrigen = String(req.query.origen || 'ALL').trim().toLowerCase();
    const origen: TelegramOriginFilter =
      rawOrigen === 'all'
        ? 'ALL'
        : isAllowedTelegramTable(rawOrigen)
          ? rawOrigen
          : 'ALL';

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 50));
    const q = String(req.query.q || '').trim();
    const estado = String(req.query.estado || 'TODOS').trim();
    const tipoSolicitud = String(req.query.tipoSolicitud || 'TODOS').trim();
    const asesor = String(req.query.asesor || 'TODOS').trim();
    const hora = parseOptionalHour(req.query.hora);
    const onlyAuto = req.query.onlyAuto === 'true';
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;

    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const ignoreDates = req.query.ignoreDates === 'true' || (!startDate && !endDate);

    const payload = await queryTelegramUnifiedRows({
      origen,
      page,
      pageSize,
      q,
      estado,
      tipoSolicitud,
      asesor,
      hora,
      onlyAuto,
      tzOffset: Number.isInteger(tzOffset) ? tzOffset : -5,
      startDate,
      endDate,
      ignoreDates,
    });

    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/unified:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;