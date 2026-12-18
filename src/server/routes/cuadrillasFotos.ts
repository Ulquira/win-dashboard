import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware';
import { buildXlsxBuffer } from './cohorts';
import {
  enhanceCuadrillaPhotoWithAi,
  getCuadrillaFotoDetail,
  getFotoPlantillaConfig,
  listCuadrillasFotos,
  listRegularizacionFotosReport,
  saveFotoPlantillaConfig,
  updateCuadrillaPhotoReview,
  type PhotoFilterStatus,
  type TemplateEnhanceMode,
} from '../services/cuadrillasFotos.service';

const router = Router();

const ReviewBodySchema = z.object({
  action: z.enum(['APROBAR', 'DESAPROBAR', 'DESCARTAR_MEJORA']),
  motivo: z.string().trim().max(50).optional(),
});

const PlantillaBodySchema = z.object({
  modelo_carnet: z.string().nullable().optional(),
  kit_logos: z.string().nullable().optional(),
  modo_uniforme: z.enum(['RESPETAR_ROPA_REAL', 'HOMOLOGAR_UNIFORME_WIN']).optional(),
  notas_extra: z.string().max(500).optional(),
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
      pageSize: Number(req.query.pageSize) || 12,
      forceRefresh: req.query.refresh === 'true',
    });
    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en GET /api/cuadrillas-fotos:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: DESCARGA EXCEL (.XLSX) DE DESAPROBADOS Y SIN FOTOS PARA REGULARIZAR ===
router.get('/cuadrillas-fotos/export-regularizacion', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const { items, byPartner } = await listRegularizacionFotosReport({
      q: String(req.query.q || '').trim(),
      partner: String(req.query.partner || 'TODOS').trim(),
      estado: String(req.query.estado || 'TODOS').trim(),
    });

    const detalleRows: (string | number)[][] = [
      [
        'Partner',
        'Empresa',
        'Cuadrilla',
        'Nombre Técnico',
        'DNI / Documento',
        'Teléfono',
        'Estado Técnico',
        'Situación Foto',
        'Motivo / Observación',
        'Acción Requerida',
      ],
      ...items.map((it) => [
        it.partner,
        it.empresa,
        it.cuadrilla,
        it.nombre_tecnico,
        it.documento,
        it.telefono,
        it.estado,
        it.situacion_foto,
        it.observacion,
        it.accion_requerida,
      ]),
    ];

    const totalDesap = byPartner.reduce((acc, p) => acc + p.desaprobados, 0);
    const totalSinFoto = byPartner.reduce((acc, p) => acc + p.sin_foto, 0);

    const resumenRows: (string | number)[][] = [
      ['Partner', 'Desaprobados', 'Sin Foto', 'Total a Regularizar'],
      ...byPartner.map((p) => [p.partner, p.desaprobados, p.sin_foto, p.total]),
      ['TOTAL GENERAL', totalDesap, totalSinFoto, totalDesap + totalSinFoto],
    ];

    const buffer = buildXlsxBuffer([
      { name: 'Detalle_Regularizar', rows: detalleRows },
      { name: 'Resumen_Partner', rows: resumenRows },
    ]);

    const dateStamp = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Lima',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="Regularizacion_Fotos_Tecnicos_${dateStamp}.xlsx"`
    );
    return res.send(buffer);
  } catch (err: any) {
    console.error('❌ Error exportando reporte de regularización de fotos:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: GET / POST /api/cuadrillas-fotos/plantilla (CONFIGURACIÓN GUÍA WIN) ===
router.get('/cuadrillas-fotos/plantilla', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const config = await getFotoPlantillaConfig();
    return res.json({ ok: true, config });
  } catch (err: any) {
    console.error('❌ Error en GET /api/cuadrillas-fotos/plantilla:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

router.post('/cuadrillas-fotos/plantilla', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const parsed = PlantillaBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ ok: false, error: 'Datos de plantilla inválidos.' });
  }

  try {
    const config = await saveFotoPlantillaConfig(parsed.data);
    return res.json({ ok: true, config });
  } catch (err: any) {
    console.error('❌ Error guardando plantilla IA:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: POST /api/cuadrillas-fotos/:id/mejorar-ia (NANO BANANA 3 + PLANTILLA) ===
router.post('/cuadrillas-fotos/:id/mejorar-ia', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const rowId = String(req.params.id || '').trim();
  if (!rowId) {
    return res.status(400).json({ ok: false, error: 'ID de registro inválido.' });
  }

  const rawMode = req.body?.mode;
  const overrideMode: TemplateEnhanceMode | undefined =
    rawMode === 'HOMOLOGAR_UNIFORME_WIN' || rawMode === 'RESPETAR_ROPA_REAL'
      ? rawMode
      : undefined;

  try {
    const result = await enhanceCuadrillaPhotoWithAi(rowId, overrideMode);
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

// === SEGMENTO: GET /api/cuadrillas-fotos/:id (CARGA AMBAS FOTOS BAJO DEMANDA) ===
router.get('/cuadrillas-fotos/:id', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const rowId = String(req.params.id || '').trim();
  if (!rowId) {
    return res.status(400).json({ ok: false, error: 'ID inválido.' });
  }

  try {
    const detail = await getCuadrillaFotoDetail(rowId);
    return res.json(detail);
  } catch (err: any) {
    console.error(`❌ Error obteniendo detalle de foto ID ${rowId}:`, err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;