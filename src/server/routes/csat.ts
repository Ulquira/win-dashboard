import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { buildStrictOrderTypeSql, classifyOrderServiceType, cleanPartnerName } from '../domain/index';
import { enforceRoleServiceScope } from '../auth/middleware';
import {
  getServicioToTipoMap,
  loadTipoServicioCacheIfNeeded,
  syncMatFunnelIncremental,
  withSingleFlightSwr,
} from '../services/matFunnel.sync';

const router = Router();

// === SEGMENTO: INDEXACIÓN Y BACKFILL IDEMPOTENTE DE ORDEN_ID_NUM EN ENCUESTA_APP ===
let encuestaIndexesChecked = false;
let lastIncrementalBackfillAt = 0;

export async function ensureEncuestaOrdenIdBackfill(): Promise<void> {
  if (!encuestaIndexesChecked) {
    encuestaIndexesChecked = true;
    try {
      const [idxFec]: any = await pool.query(
        `SHOW INDEX FROM encuesta_app WHERE Key_name = 'idx_encuesta_fecha'`
      );
      if (!Array.isArray(idxFec) || idxFec.length === 0) {
        await pool.query(`ALTER TABLE encuesta_app ADD INDEX idx_encuesta_fecha (fecha_registro)`);
      }
    } catch {
      // Ignorar si ya existe o es vista
    }

    try {
      const [idxOrd]: any = await pool.query(
        `SHOW INDEX FROM encuesta_app WHERE Key_name = 'idx_encuesta_orden_num'`
      );
      if (!Array.isArray(idxOrd) || idxOrd.length === 0) {
        await pool.query(`ALTER TABLE encuesta_app ADD INDEX idx_encuesta_orden_num (orden_id_num)`);
      }
    } catch {
      // Ignorar si columna o índice no aplica
    }
  }

  const now = Date.now();
  if (now - lastIncrementalBackfillAt < 60000) return;
  lastIncrementalBackfillAt = now;

  try {
    await pool.query(`
      UPDATE encuesta_app
      SET orden_id_num = CAST(TRIM(orden_id) AS UNSIGNED)
      WHERE (orden_id_num IS NULL OR orden_id_num = 0)
        AND orden_id IS NOT NULL
        AND TRIM(orden_id) REGEXP '^[0-9]+$'
    `);

    await pool.query(`
      UPDATE encuesta_app ea
      INNER JOIN mat_funnel_casos_360 m ON m.token_tracking = ea.token
      SET ea.orden_id_num = m.orden_id
      WHERE (ea.orden_id_num IS NULL OR ea.orden_id_num = 0)
        AND ea.token IS NOT NULL
        AND ea.token != ''
    `);

    await pool.query(`
      UPDATE encuesta_app ea
      INNER JOIN mat_funnel_casos_360 m ON m.ticket = ea.codisegui
      SET ea.orden_id_num = m.orden_id
      WHERE (ea.orden_id_num IS NULL OR ea.orden_id_num = 0)
        AND ea.codisegui IS NOT NULL
        AND ea.codisegui != ''
    `);
  } catch {
    // Continuar con COALESCE numérico si la cuenta DB es de solo lectura sobre encuesta_app
  }
}

// === SEGMENTO: ENDPOINT CSAT CON AGREGACIÓN SQL COMPLETA + DETALLE PAGINADO ===
router.get('/csat', async (req: Request, res: Response) => {
  try {
    await Promise.all([loadTipoServicioCacheIfNeeded(), ensureEncuestaOrdenIdBackfill()]);

    const todayDefault = new Date().toLocaleDateString('en-CA');
    const {
      startDate = todayDefault,
      endDate = todayDefault,
      service: rawService = 'Todos los servicios',
      q = '',
      ignoreDates = 'false',
      refresh = 'false',
    } = req.query as Record<string, string>;

    const service = enforceRoleServiceScope(req, rawService);
    const searchQ = String(q || '').trim();
    const cacheKey = `csat_v4_${startDate}_${endDate}_${service}_${searchQ}_${ignoreDates}`;

    const payload = await withSingleFlightSwr(
      cacheKey,
      120,
      refresh === 'true',
      async () => {
        if (refresh === 'true') {
          await syncMatFunnelIncremental(startDate, endDate);
        }

        const whereClauses: string[] = [];
        const params: any[] = [];

        if (ignoreDates !== 'true') {
          whereClauses.push(
            `ea.fecha_registro >= CONCAT(?, ' 00:00:00') AND ea.fecha_registro <= CONCAT(?, ' 23:59:59')`
          );
          params.push(startDate, endDate);
        }

        const csatSrvFilter = buildStrictOrderTypeSql(service, getServicioToTipoMap(), 'v.tipo_operacion');
        if (csatSrvFilter.params.length > 0) {
          whereClauses.push(csatSrvFilter.sql);
          params.push(...csatSrvFilter.params);
        }

        if (searchQ) {
          const likeQ = `%${searchQ}%`;
          whereClauses.push(`(
            CAST(ea.orden_id AS CHAR) LIKE ? OR
            ea.codisegui LIKE ? OR
            ea.comentarios LIKE ? OR
            v.cliente LIKE ? OR
            v.ops_cuadrilla LIKE ? OR
            v.cuadrilla LIKE ? OR
            v.ops_partner LIKE ? OR
            v.partner LIKE ?
          )`);
          params.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
        const directJoinSql = `LEFT JOIN mat_funnel_casos_360 v ON v.orden_id = COALESCE(NULLIF(ea.orden_id_num, 0), CAST(NULLIF(TRIM(ea.orden_id), '') AS UNSIGNED))`;

        const segRawExpr = `UPPER(TRIM(COALESCE(ea.seguridad_datos_tecnico, '')))`;
        const isSegPosSql = `(${segRawExpr} LIKE '%SI%' OR ${segRawExpr} LIKE '%SÍ%' OR ${segRawExpr} IN ('1', 'TRUE', '4', '5'))`;

        const [aggResult, detailResult]: any = await Promise.all([
          pool.query(
            `
            SELECT
              DATE_FORMAT(ea.fecha_registro, '%Y-%m-%d') AS raw_date,
              MAX(DATE_FORMAT(ea.fecha_registro, '%d/%m')) AS fecha_corta,
              COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
              COUNT(*) AS surveys,
              SUM(CASE WHEN ea.satisfaccion_atencion > 0 THEN ea.satisfaccion_atencion ELSE 0 END) AS sum_atencion,
              SUM(CASE WHEN ea.satisfaccion_atencion > 0 THEN 1 ELSE 0 END) AS cnt_atencion,
              SUM(CASE WHEN ea.satisfaccion_atencion >= 4 THEN 1 ELSE 0 END) AS top2_atencion,
              SUM(CASE WHEN ea.satisfaccion_atencion = 5 THEN 1 ELSE 0 END) AS s5,
              SUM(CASE WHEN ea.satisfaccion_atencion = 4 THEN 1 ELSE 0 END) AS s4,
              SUM(CASE WHEN ea.satisfaccion_atencion = 3 THEN 1 ELSE 0 END) AS s3,
              SUM(CASE WHEN ea.satisfaccion_atencion = 2 THEN 1 ELSE 0 END) AS s2,
              SUM(CASE WHEN ea.satisfaccion_atencion = 1 THEN 1 ELSE 0 END) AS s1,
              SUM(CASE WHEN ea.facilidad_uso > 0 THEN ea.facilidad_uso ELSE 0 END) AS sum_facilidad,
              SUM(CASE WHEN ea.facilidad_uso > 0 THEN 1 ELSE 0 END) AS cnt_facilidad,
              SUM(CASE WHEN ea.satisfaccion_experiencia > 0 THEN ea.satisfaccion_experiencia ELSE 0 END) AS sum_exp,
              SUM(CASE WHEN ea.satisfaccion_experiencia > 0 THEN 1 ELSE 0 END) AS cnt_exp,
              SUM(CASE WHEN ea.satisfaccion_experiencia >= 4 THEN 1 ELSE 0 END) AS top2_exp,
              SUM(CASE WHEN ${segRawExpr} != '' AND ${isSegPosSql} THEN 1 ELSE 0 END) AS seg_si,
              SUM(CASE WHEN ${segRawExpr} != '' AND NOT ${isSegPosSql} THEN 1 ELSE 0 END) AS seg_no
            FROM encuesta_app ea
            ${directJoinSql}
            ${whereSql}
            GROUP BY
              DATE_FORMAT(ea.fecha_registro, '%Y-%m-%d'),
              COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER')
            `,
            params
          ),
          pool.query(
            `
            SELECT
              ea.id,
              ea.token,
              COALESCE(NULLIF(TRIM(ea.orden_id), ''), CAST(v.orden_id AS CHAR)) AS orden_id,
              COALESCE(NULLIF(TRIM(ea.codisegui), ''), v.ticket) AS codisegui,
              ea.satisfaccion_atencion,
              ea.facilidad_uso,
              ea.satisfaccion_experiencia,
              ea.seguridad_datos_tecnico,
              ea.comentarios,
              DATE_FORMAT(ea.fecha_registro, '%Y-%m-%d') AS raw_date,
              DATE_FORMAT(ea.fecha_registro, '%d/%m') AS fecha_corta,
              DATE_FORMAT(ea.fecha_registro, '%d/%m/%Y %H:%i') AS fecha_fmt,
              COALESCE(NULLIF(TRIM(v.cliente), ''), 'Cliente WIN') AS cliente,
              v.telefono AS telefono,
              v.producto AS producto,
              COALESCE(NULLIF(TRIM(v.tipo_operacion), ''), 'OTROS') AS tipo_operacion_calc,
              COALESCE(NULLIF(TRIM(v.sector_operativo), ''), NULLIF(TRIM(v.ops_zona), ''), 'SIN SECTOR') AS sector_operativo,
              COALESCE(NULLIF(TRIM(v.ops_cuadrilla), ''), NULLIF(TRIM(v.cuadrilla), ''), 'SIN CUADRILLA') AS cuadrilla,
              COALESCE(NULLIF(TRIM(v.ops_partner), ''), v.partner) AS partner_raw,
              COALESCE(NULLIF(TRIM(v.ops_estado), ''), v.estado_ot) AS estado_ot
            FROM encuesta_app ea
            ${directJoinSql}
            ${whereSql}
            ORDER BY ea.fecha_registro DESC
            LIMIT 500
            `,
            params
          ),
        ]);

        const aggRows: any[] = aggResult?.[0] || [];
        const detailRows: any[] = detailResult?.[0] || [];

        let total = 0;
        let sumAtencion = 0;
        let countAtencion = 0;
        let top2Atencion = 0;
        let sumFacilidad = 0;
        let countFacilidad = 0;
        let sumExperiencia = 0;
        let countExperiencia = 0;
        let top2Experiencia = 0;
        let segSi = 0;
        let segNo = 0;

        const distAtencion: Record<number, number> = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
        const partnerMap = new Map<
          string,
          {
            partner: string;
            surveys: number;
            sumAtencion: number;
            countAtencion: number;
            sumFacilidad: number;
            countFacilidad: number;
            sumExp: number;
            countExp: number;
            segSi: number;
          }
        >();
        const dailyMap = new Map<
          string,
          {
            raw_date: string;
            fecha: string;
            surveys: number;
            sumAtencion: number;
            countAtencion: number;
            sumExp: number;
            countExp: number;
          }
        >();

        for (const g of aggRows) {
          const sv = Number(g.surveys || 0);
          const sAtn = Number(g.sum_atencion || 0);
          const cAtn = Number(g.cnt_atencion || 0);
          const t2Atn = Number(g.top2_atencion || 0);
          const sFac = Number(g.sum_facilidad || 0);
          const cFac = Number(g.cnt_facilidad || 0);
          const sExp = Number(g.sum_exp || 0);
          const cExp = Number(g.cnt_exp || 0);
          const t2Exp = Number(g.top2_exp || 0);
          const sSi = Number(g.seg_si || 0);
          const sNo = Number(g.seg_no || 0);

          total += sv;
          sumAtencion += sAtn;
          countAtencion += cAtn;
          top2Atencion += t2Atn;
          sumFacilidad += sFac;
          countFacilidad += cFac;
          sumExperiencia += sExp;
          countExperiencia += cExp;
          top2Experiencia += t2Exp;
          segSi += sSi;
          segNo += sNo;

          distAtencion[5] += Number(g.s5 || 0);
          distAtencion[4] += Number(g.s4 || 0);
          distAtencion[3] += Number(g.s3 || 0);
          distAtencion[2] += Number(g.s2 || 0);
          distAtencion[1] += Number(g.s1 || 0);

          const partnerClean = cleanPartnerName(g.partner_raw);
          const pEntry = partnerMap.get(partnerClean) || {
            partner: partnerClean,
            surveys: 0,
            sumAtencion: 0,
            countAtencion: 0,
            sumFacilidad: 0,
            countFacilidad: 0,
            sumExp: 0,
            countExp: 0,
            segSi: 0,
          };
          pEntry.surveys += sv;
          pEntry.sumAtencion += sAtn;
          pEntry.countAtencion += cAtn;
          pEntry.sumFacilidad += sFac;
          pEntry.countFacilidad += cFac;
          pEntry.sumExp += sExp;
          pEntry.countExp += cExp;
          pEntry.segSi += sSi;
          partnerMap.set(partnerClean, pEntry);

          if (g.raw_date) {
            const dEntry = dailyMap.get(g.raw_date) || {
              raw_date: g.raw_date,
              fecha: g.fecha_corta,
              surveys: 0,
              sumAtencion: 0,
              countAtencion: 0,
              sumExp: 0,
              countExp: 0,
            };
            dEntry.surveys += sv;
            dEntry.sumAtencion += sAtn;
            dEntry.countAtencion += cAtn;
            dEntry.sumExp += sExp;
            dEntry.countExp += cExp;
            dailyMap.set(g.raw_date, dEntry);
          }
        }

        const enrichedResponses = detailRows.map((r) => {
          const partnerClean = cleanPartnerName(r.partner_raw);
          return {
            ...r,
            partner: partnerClean,
            servicio_tipo: classifyOrderServiceType(r.producto, r.tipo_operacion_calc),
          };
        });

        const avgAtencion = countAtencion > 0 ? sumAtencion / countAtencion : 0;
        const avgFacilidad = countFacilidad > 0 ? sumFacilidad / countFacilidad : 0;
        const avgExperiencia = countExperiencia > 0 ? sumExperiencia / countExperiencia : 0;
        const totalSeg = segSi + segNo;

        return {
          ok: true,
          kpis: {
            total_encuestas: total,
            avg_atencion: Number(avgAtencion.toFixed(2)),
            csat_atencion_pct:
              countAtencion > 0 ? Number(((top2Atencion / countAtencion) * 100).toFixed(1)) : 0,
            avg_facilidad: Number(avgFacilidad.toFixed(2)),
            ces_pct: countFacilidad > 0 ? Number(((avgFacilidad / 5) * 100).toFixed(1)) : 0,
            avg_experiencia: Number(avgExperiencia.toFixed(2)),
            csat_experiencia_pct:
              countExperiencia > 0
                ? Number(((top2Experiencia / countExperiencia) * 100).toFixed(1))
                : 0,
            seguridad_si: segSi,
            seguridad_no: segNo,
            seguridad_pct: totalSeg > 0 ? Number(((segSi / totalSeg) * 100).toFixed(1)) : 0,
          },
          distribution: [5, 4, 3, 2, 1].map((stars) => ({
            stars,
            count: distAtencion[stars] || 0,
            pct:
              countAtencion > 0
                ? Number((((distAtencion[stars] || 0) / countAtencion) * 100).toFixed(1))
                : 0,
          })),
          byPartner: Array.from(partnerMap.values())
            .map((p) => {
              const avgAtn = p.countAtencion > 0 ? p.sumAtencion / p.countAtencion : 0;
              const avgFac = p.countFacilidad > 0 ? p.sumFacilidad / p.countFacilidad : 0;
              const avgEx = p.countExp > 0 ? p.sumExp / p.countExp : 0;
              return {
                partner: p.partner,
                surveys: p.surveys,
                avg_atencion: Number(avgAtn.toFixed(2)),
                avg_facilidad: Number(avgFac.toFixed(2)),
                avg_experiencia: Number(avgEx.toFixed(2)),
                csat_pct: Number(((avgAtn / 5) * 100).toFixed(1)),
                seguridad_pct:
                  p.surveys > 0 ? Number(((p.segSi / p.surveys) * 100).toFixed(1)) : 0,
              };
            })
            .sort((a: any, b: any) => b.avg_atencion - a.avg_atencion || b.surveys - a.surveys),
          daily: Array.from(dailyMap.values())
            .sort((a: any, b: any) => a.raw_date.localeCompare(b.raw_date))
            .map((d: any) => ({
              raw_date: d.raw_date,
              fecha: d.fecha,
              surveys: d.surveys,
              avg_atencion:
                d.countAtencion > 0
                  ? Number((d.sumAtencion / d.countAtencion).toFixed(2))
                  : 0,
              avg_experiencia:
                d.countExp > 0 ? Number((d.sumExp / d.countExp).toFixed(2)) : 0,
            })),
          responses: enrichedResponses,
        };
      }
    );

    return res.json(payload);
  } catch (err: any) {
    console.error('❌ Error en /api/csat:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;