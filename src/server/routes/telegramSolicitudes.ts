import { Router, Request, Response } from 'express';
import { requireAuth, enforceRoleServiceScope } from '../auth/middleware';
import {
  getTelegramUnifiedSummary,
  isAllowedTelegramTable,
  queryTelegramRequestsByOrderId,
  queryTelegramUnifiedRows,
  type TelegramOriginFilter,
} from '../services/telegramUnified.service';
import {
  getTelegramAnalytics,
  getTelegramTokenStats,
  normalizeIntervalMinutes,
} from '../services/telegramAnalytics.service';
import {
  deleteTelegramHomologacion,
  getHomologacionCacheVersion,
  getHomologacionControlData,
  getHomologacionResolver,
  getHomologacionStats,
  resolveCargoFilterSpec,
  resolveRawNamesForFilter,
  upsertTelegramHomologacion,
} from '../services/telegramHomologacion.service';

const router = Router();

function parseOptionalSlotMinute(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '' || raw === 'TODAS') {
    return null;
  }
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 && num <= 1439 ? num : null;
}

// === SEGMENTO: ENDPOINTS CRUD Y ESTADÍSTICAS DE HOMOLOGACIÓN DE ASESORES ===
router.get('/telegram-solicitudes/homologacion', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const forceRefresh = req.query.refresh === 'true';
    const payload = await getHomologacionControlData(forceRefresh);
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en GET /telegram-solicitudes/homologacion:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/telegram-solicitudes/homologacion/stats', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const forceRefresh = req.query.refresh === 'true';
    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const hasFilterQuery =
      Boolean(startDate && endDate) ||
      req.query.ignoreDates !== undefined ||
      req.query.service !== undefined ||
      req.query.q !== undefined;

    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;

    const payload = await getHomologacionStats(
      forceRefresh,
      hasFilterQuery
        ? {
            startDate,
            endDate,
            ignoreDates: req.query.ignoreDates === 'true' || (!startDate && !endDate),
            q: String(req.query.q || '').trim(),
            service,
            estado: String(req.query.estado || 'TODOS').trim(),
            tipoSolicitud: String(req.query.tipoSolicitud || 'TODOS').trim(),
            hora: parseOptionalSlotMinute(req.query.hora),
            intervalMinutes: normalizeIntervalMinutes(Number(req.query.intervalMinutes)),
            onlyAuto: req.query.onlyAuto === 'true',
            tzOffset: Number.isInteger(tzOffset) ? tzOffset : -5,
          }
        : undefined
    );
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en GET /telegram-solicitudes/homologacion/stats:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/telegram-solicitudes/homologacion', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rawId = req.body?.id !== undefined ? Number(req.body.id) : undefined;
    const id = rawId && Number.isInteger(rawId) && rawId > 0 ? rawId : undefined;
    const nombreRespondedor = String(req.body?.nombreRespondedor || '').trim();
    const nombreCorto = String(req.body?.nombreCorto || '').trim();
    const cargo = String(req.body?.cargo || 'Asesor').trim();
    const payload = await upsertTelegramHomologacion({
      id,
      nombreRespondedor,
      nombreCorto,
      cargo,
    });
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en POST /telegram-solicitudes/homologacion:', err.message);
    return res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/telegram-solicitudes/homologacion/:id', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ ok: false, error: 'ID inválido' });
  }

  try {
    const payload = await deleteTelegramHomologacion(id);
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en DELETE /telegram-solicitudes/homologacion:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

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
    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;
    const forceRefresh = req.query.refresh === 'true';

    const payload = await getTelegramUnifiedSummary({
      startDate,
      endDate,
      ignoreDates,
      q,
      service,
      tzOffset: Number.isInteger(tzOffset) ? tzOffset : -5,
      forceRefresh,
    });
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/summary:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: ENDPOINT PANEL DE CONTROL Y GRÁFICOS ===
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
    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const estado = String(req.query.estado || 'TODOS').trim();
    const tipoSolicitud = String(req.query.tipoSolicitud || 'TODOS').trim();
    const asesor = String(req.query.asesor || 'TODOS').trim();
    const cargo = String(req.query.cargo || 'TODOS').trim();
    const hora = parseOptionalSlotMinute(req.query.hora);
    const intervalMinutes = normalizeIntervalMinutes(Number(req.query.intervalMinutes));
    const onlyAuto = req.query.onlyAuto === 'true';
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;
    const forceRefresh = req.query.refresh === 'true';

    const asesorRawList =
      asesor !== 'TODOS' && asesor !== 'SIN_ASESOR'
        ? await resolveRawNamesForFilter(asesor)
        : undefined;

    const payload = await getTelegramAnalytics({
      startDate,
      endDate,
      ignoreDates,
      q,
      service,
      estado,
      tipoSolicitud,
      asesor,
      asesorRawList,
      cargo,
      hora,
      intervalMinutes,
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

// === SEGMENTO: ENDPOINT DESACOPLADO DE VALIDACIÓN DE TOKEN ===
router.get('/telegram-solicitudes/token-stats', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const ignoreDates = req.query.ignoreDates === 'true' || (!startDate && !endDate);
    const q = String(req.query.q || '').trim();
    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const estado = String(req.query.estado || 'TODOS').trim();
    const tipoSolicitud = String(req.query.tipoSolicitud || 'TODOS').trim();
    const asesor = String(req.query.asesor || 'TODOS').trim();
    const cargo = String(req.query.cargo || 'TODOS').trim();
    const hora = parseOptionalSlotMinute(req.query.hora);
    const intervalMinutes = normalizeIntervalMinutes(Number(req.query.intervalMinutes));
    const onlyAuto = req.query.onlyAuto === 'true';
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;
    const forceRefresh = req.query.refresh === 'true';

    const [asesorRawList, cargoFilterSpec] = await Promise.all([
      asesor !== 'TODOS' && asesor !== 'SIN_ASESOR'
        ? resolveRawNamesForFilter(asesor)
        : Promise.resolve(undefined),
      cargo !== 'TODOS' ? resolveCargoFilterSpec(cargo) : Promise.resolve(undefined),
    ]);

    const payload = await getTelegramTokenStats({
      startDate,
      endDate,
      ignoreDates,
      q,
      service,
      estado,
      tipoSolicitud,
      asesor,
      asesorRawList,
      cargo,
      cargoFilterSpec,
      hora,
      intervalMinutes,
      onlyAuto,
      tzOffset: Number.isInteger(tzOffset) ? tzOffset : -5,
      forceRefresh,
    });

    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/telegram-solicitudes/token-stats:', err.message);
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

// === SEGMENTO: ENDPOINT DE TABLA PRINCIPAL CON HOMOLOGACIÓN Y SERVICIO EN VIVO ===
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
    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const estado = String(req.query.estado || 'TODOS').trim();
    const tipoSolicitud = String(req.query.tipoSolicitud || 'TODOS').trim();
    const asesor = String(req.query.asesor || 'TODOS').trim();
    const cargo = String(req.query.cargo || 'TODOS').trim();
    const hora = parseOptionalSlotMinute(req.query.hora);
    const intervalMinutes = normalizeIntervalMinutes(Number(req.query.intervalMinutes));
    const onlyAuto = req.query.onlyAuto === 'true';
    const tzOffset = req.query.tzOffset !== undefined ? Number(req.query.tzOffset) : -5;

    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();
    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : '';
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : '';
    const ignoreDates = req.query.ignoreDates === 'true' || (!startDate && !endDate);

    const [resolver, asesorRawList, cargoFilterSpec] = await Promise.all([
      getHomologacionResolver(false),
      asesor !== 'TODOS' && asesor !== 'SIN_ASESOR'
        ? resolveRawNamesForFilter(asesor)
        : Promise.resolve(undefined),
      cargo !== 'TODOS' ? resolveCargoFilterSpec(cargo) : Promise.resolve(undefined),
    ]);

    const payload = await queryTelegramUnifiedRows({
      origen,
      page,
      pageSize,
      q,
      service,
      estado,
      tipoSolicitud,
      asesor,
      asesorRawList,
      cargo,
      cargoFilterSpec,
      homologateAsesor: (raw) => resolver(raw).nombreCorto,
      homologateCargo: (raw) => {
        const trimmed = String(raw || '').trim();
        if (!trimmed || trimmed === '-') return '-';
        return resolver(trimmed).cargo;
      },
      cacheVersion: getHomologacionCacheVersion(),
      hora,
      intervalMinutes,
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