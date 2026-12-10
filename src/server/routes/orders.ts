import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import { queryCache } from '../config/cache';
import { buildStrictOrderTypeSql, classifyOrderServiceType } from '../domain/index';
import { enforceRoleServiceScope } from '../auth/middleware';
import {
  getServicioToTipoMap,
  loadTipoServicioCacheIfNeeded,
} from '../services/matFunnel.sync';

const router = Router();

// === SEGMENTO: UTILIDADES DE LIMPIEZA E HIDRATACIÓN PARALELA SIN LEFT JOIN A VISTAS ===
function pickNonEmpty(...vals: unknown[]): any {
  for (const val of vals) {
    if (val !== null && val !== undefined && String(val).trim() !== '') {
      return val;
    }
  }
  return null;
}

async function hydrateOrdersByIds(pageIds: number[]): Promise<any[]> {
  if (pageIds.length === 0) return [];
  const idPh = pageIds.map(() => '?').join(',');

  const [vRes, wRes]: [any, any] = await Promise.all([
    pool.query(
      `
      SELECT
        v.*,
        DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m/%Y') AS fecha_solicitud_fmt
      FROM mat_funnel_casos_360 v
      WHERE v.orden_id IN (${idPh})
      `,
      pageIds
    ),
    pool
      .query(
        `
        SELECT
          w.OrdenId AS _orden_id,
          w.\`Número Documento\` AS w_numero_documento,
          w.\`Tipo Documento\` AS tipo_documento,
          w.CodiSeguiClien AS w_codi_segui_clien,
          w.CodiClien AS w_codi_clien,
          w.CodiSegui AS codi_segui_ot,
          w.Cuadrilla AS w_cuadrilla,
          w.Proveedeor AS w_proveedor,
          w.Direccion AS direccion_cliente,
          w.IdenServi AS plan_contratado,
          w.Email AS email_cliente,
          w.\`Diagnóstico Técnico\` AS diagnostico_tecnico,
          w.\`Observaciones Tareas\` AS observaciones_tareas,
          w.\`Historial Estados\` AS historial_estados,
          w.\`Datos Técnicos\` AS datos_tecnicos,
          w.Georeferencia AS georeferencia_cliente,
          w.\`Motivo Finalización\` AS motivo_finalizacion,
          w.\`Usuario Asignó\` AS usuario_asigno
        FROM vw_winordetraba w
        WHERE w.OrdenId IN (${idPh})
        `,
        pageIds
      )
      .catch((err: any) => {
        console.warn('⚠️ Fallback sin vw_winordetraba en hydrateOrdersByIds:', err.message);
        return [[]];
      }),
  ]);

  const vMap = new Map<number, any>();
  for (const row of vRes?.[0] || []) {
    vMap.set(Number(row.orden_id), row);
  }

  const wMap = new Map<number, any>();
  for (const wr of wRes?.[0] || []) {
    const oid = Number(wr._orden_id);
    if (!wMap.has(oid)) {
      wMap.set(oid, wr);
    }
  }

  const srvMap = getServicioToTipoMap();
  const result: any[] = [];

  for (const rawId of pageIds) {
    const oid = Number(rawId);
    const v = vMap.get(oid);
    if (!v) continue;
    const w = wMap.get(oid) || null;

    result.push({
      ...v,
      numero_documento: pickNonEmpty(w?.w_numero_documento, v.ops_num_doc),
      tipo_documento: w?.tipo_documento ?? null,
      codi_segui_clien: pickNonEmpty(w?.w_codi_segui_clien, v.ops_codi_segui_clien),
      codi_clien: pickNonEmpty(w?.w_codi_clien, v.ops_codi_clien),
      codi_segui_ot: pickNonEmpty(w?.codi_segui_ot, v.ticket),
      cuadrilla_completa: pickNonEmpty(w?.w_cuadrilla, v.ops_cuadrilla, v.cuadrilla),
      proveedor_ot: pickNonEmpty(w?.w_proveedor, v.ops_partner, v.partner),
      direccion_cliente: w?.direccion_cliente ?? null,
      plan_contratado: w?.plan_contratado ?? null,
      email_cliente: w?.email_cliente ?? null,
      diagnostico_tecnico: w?.diagnostico_tecnico ?? null,
      observaciones_tareas: w?.observaciones_tareas ?? null,
      historial_estados: w?.historial_estados ?? null,
      datos_tecnicos: w?.datos_tecnicos ?? null,
      georeferencia_cliente: w?.georeferencia_cliente ?? null,
      motivo_finalizacion: pickNonEmpty(w?.motivo_finalizacion, v.ops_motivo_fin),
      usuario_asigno: w?.usuario_asigno ?? null,
      servicio_tipo: classifyOrderServiceType(
        v.producto,
        v.tipo_operacion,
        srvMap,
        v.tipo_trabajo
      ),
    });
  }

  return result;
}

// === SEGMENTO: PRE-RESOLUCIÓN INDEXADA PARA CÓDIGOS, ÓRDENES, TICKETS, DNI Y CELULAR ===
async function resolveExactIdentifierIds(
  token: string,
  onlyOrderOrTicket: boolean,
  ignoreDates: boolean,
  startDate: string,
  endDate: string
): Promise<number[]> {
  const isNumeric = /^\d{4,13}$/.test(token);
  const foundSet = new Set<number>();

  if (isNumeric) {
    const numVal = Number(token);
    const [pkAndTicketRows]: any = await pool.query(
      `
      SELECT orden_id FROM mat_funnel_casos_360 WHERE orden_id = ?
      UNION
      SELECT orden_id FROM mat_funnel_casos_360 WHERE ticket = ?
      `,
      [numVal, token]
    );

    for (const r of pkAndTicketRows || []) {
      if (r.orden_id) foundSet.add(Number(r.orden_id));
    }

    if (onlyOrderOrTicket || foundSet.size > 0) {
      return Array.from(foundSet);
    }

    const dateSql = !ignoreDates
      ? `v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ? AND `
      : '';
    const dateArgs = !ignoreDates ? [startDate, endDate] : [];
    const phone51 = token.length === 9 ? `51${token}` : token;

    const [customerHits]: any = await pool.query(
      `
      SELECT v.orden_id
      FROM mat_funnel_casos_360 v
      WHERE ${dateSql}(
        v.ops_num_doc = ?
        OR v.telefono = ?
        OR v.telefono = ?
        OR v.ops_codi_segui_clien = ?
        OR v.ops_codi_clien = ?
      )
      ORDER BY v.orden_id DESC
      LIMIT 50
      `,
      [...dateArgs, token, token, phone51, token, token]
    );

    for (const r of customerHits || []) {
      if (r.orden_id) foundSet.add(Number(r.orden_id));
    }
    return Array.from(foundSet);
  }

  // Código alfanumérico (ej. ticket VTR/AT/GAR o carnet de extranjería)
  const [codeHits]: any = await pool.query(
    onlyOrderOrTicket
      ? `SELECT v.orden_id FROM mat_funnel_casos_360 v WHERE v.ticket = ? ORDER BY v.orden_id DESC LIMIT 30`
      : `
        SELECT v.orden_id
        FROM mat_funnel_casos_360 v
        WHERE v.ticket = ? OR v.ops_num_doc = ? OR v.ops_codi_segui_clien = ?
        ORDER BY v.orden_id DESC
        LIMIT 30
      `,
    onlyOrderOrTicket ? [token] : [token, token, token]
  );

  for (const r of codeHits || []) {
    if (r.orden_id) foundSet.add(Number(r.orden_id));
  }
  return Array.from(foundSet);
}

// === SEGMENTO: ENDPOINT GET /api/orders/search OPTIMIZADO (< 20 MS EN BÚSQUEDAS POR ID) ===
router.get('/orders/search', async (req: Request, res: Response) => {
  try {
    await loadTipoServicioCacheIfNeeded();

    const todayIso = new Date().toLocaleDateString('en-CA');
    const rawStart = String(req.query.startDate || '').trim();
    const rawEnd = String(req.query.endDate || '').trim();

    const startDate = /^\d{4}-\d{2}-\d{2}$/.test(rawStart) ? rawStart : todayIso;
    const endDate = /^\d{4}-\d{2}-\d{2}$/.test(rawEnd) ? rawEnd : todayIso;

    const service = enforceRoleServiceScope(
      req,
      String(req.query.service || 'Todos los servicios').trim()
    );
    const q = String(req.query.q || '').trim();
    const cleanQ = q.replace(/^#/, '').trim();
    const ignoreDates = req.query.ignoreDates === 'true';
    const exactOrden = req.query.exactOrden === 'true';

    const fOrden = String(req.query.orden || '').trim();
    const cleanFOrden = fOrden.replace(/^#/, '').trim();
    const fCliente = String(req.query.cliente || '').trim();
    const fOperacion = String(req.query.operacion || 'Todos').trim();
    const fSector = String(req.query.sector || 'Todos').trim();
    const fPartner = String(req.query.partner || 'Todos').trim();
    const fEstadoOt = String(req.query.estadoOt || 'Todos').trim();
    const fWsp = String(req.query.wsp || 'Todos').trim();
    const fTracking = String(req.query.tracking || 'Todos').trim();

    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize) || 50));
    const offset = (page - 1) * pageSize;

    const ordSrvFilter = buildStrictOrderTypeSql(
      service,
      getServicioToTipoMap(),
      'v.tipo_operacion'
    );

    // 1. FAST-PATH DIRECTO POR PRIMARY KEY (CLIC EN ORDEN DESDE MODALES O TABLEROS)
    const directOrderToken = cleanFOrden || cleanQ;
    if (exactOrden && /^\d+$/.test(directOrderToken)) {
      const targetId = Number(directOrderToken);
      const pkClauses = ['v.orden_id = ?'];
      const pkParams: any[] = [targetId];
      if (ordSrvFilter.params.length > 0) {
        pkClauses.push(ordSrvFilter.sql);
        pkParams.push(...ordSrvFilter.params);
      }

      // === SEGMENTO: CONSULTA PK EN MAT_FUNNEL CON FALLBACK EN VIVO A VW_WINORDETRABA ===
      const [pkRows]: any = await pool.query(
        `SELECT v.orden_id FROM mat_funnel_casos_360 v WHERE ${pkClauses.join(' AND ')} LIMIT 1`,
        pkParams
      );
      const matchedIds = (pkRows || []).map((r: any) => Number(r.orden_id));
      let orders = await hydrateOrdersByIds(matchedIds);

      if (orders.length === 0) {
        try {
          const [liveRows]: any = await pool.query(
            `
            SELECT
              w.OrdenId AS orden_id,
              w.CodiSegui AS ticket,
              w.CodiSegui AS codi_segui_ot,
              w.CodiSeguiClien AS codi_segui_clien,
              w.CodiClien AS codi_clien,
              COALESCE(w.Cliente, 'Cliente WIN') AS cliente,
              COALESCE(w.TeleMovilNume, '') AS telefono,
              COALESCE(w.\`Número Documento\`, '') AS numero_documento,
              COALESCE(w.Producto, '') AS producto,
              COALESCE(w.TipoTraba, w.\`Motivo Trabajo\`, '') AS tipo_trabajo,
              COALESCE(NULLIF(TRIM(w.EstadoOT), ''), NULLIF(TRIM(w.Estado), ''), 'AGENDADA') AS estado_ot,
              COALESCE(w.FVisita, '-') AS fecha_solicitud_fmt,
              COALESCE(w.\`Sector Operativo\`, 'SIN SECTOR') AS sector_operativo,
              COALESCE(w.Localidad, w.Provincia, '-') AS distrito,
              COALESCE(w.Direccion, '') AS direccion_cliente,
              COALESCE(w.Proveedeor, 'SIN PARTNER') AS partner,
              COALESCE(w.Proveedeor, 'SIN PARTNER') AS proveedor_ot,
              COALESCE(w.Cuadrilla, 'SIN CUADRILLA') AS cuadrilla,
              COALESCE(w.Cuadrilla, 'SIN CUADRILLA') AS cuadrilla_completa,
              COALESCE(w.IdenServi, '') AS plan_contratado,
              w.\`Diagnóstico Técnico\` AS diagnostico_tecnico,
              w.\`Observaciones Tareas\` AS observaciones_tareas,
              w.\`Historial Estados\` AS historial_estados,
              w.\`Datos Técnicos\` AS datos_tecnicos,
              w.Georeferencia AS georeferencia_cliente,
              w.\`Motivo Finalización\` AS motivo_finalizacion
            FROM vw_winordetraba w
            WHERE w.OrdenId = ?
            LIMIT 1
            `,
            [targetId]
          );
          if (Array.isArray(liveRows) && liveRows[0]) {
            const lr = liveRows[0];
            orders = [
              {
                ...lr,
                se_envio_wsp: 'NO',
                estado_wsp: 'NO ENVIADO',
                ingreso_tracking: 'NO',
                link_tracking: '',
                servicio_tipo: classifyOrderServiceType(
                  lr.producto,
                  '',
                  getServicioToTipoMap(),
                  lr.tipo_trabajo
                ),
              },
            ];
          }
        } catch (liveErr: any) {
          console.warn('⚠️ Fallback live vw_winordetraba omitido:', liveErr.message);
        }
      }

      return res.json({
        ok: true,
        total: orders.length,
        page: 1,
        pageSize,
        totalPages: 1,
        orders,
      });
    }

    // 2. CONSTRUIR FILTROS BASE (FECHAS, RBAC Y COLUMNAS)
    const baseClauses: string[] = [];
    const baseParams: any[] = [];

    if (!ignoreDates) {
      baseClauses.push('v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?');
      baseParams.push(startDate, endDate);
    }

    if (ordSrvFilter.params.length > 0) {
      baseClauses.push(ordSrvFilter.sql);
      baseParams.push(...ordSrvFilter.params);
    }

    if (fCliente) {
      const likeCli = `%${fCliente}%`;
      baseClauses.push(
        `(v.cliente LIKE ? OR v.telefono LIKE ? OR v.ops_num_doc LIKE ? OR v.ops_codi_segui_clien LIKE ? OR v.ops_codi_clien LIKE ?)`
      );
      baseParams.push(likeCli, likeCli, likeCli, likeCli, likeCli);
    }

    if (fOperacion && fOperacion !== 'Todos') {
      const opFilter = buildStrictOrderTypeSql(
        fOperacion,
        getServicioToTipoMap(),
        'v.tipo_operacion'
      );
      if (opFilter.params.length > 0) {
        baseClauses.push(opFilter.sql);
        baseParams.push(...opFilter.params);
      }
    }

    if (fSector && fSector !== 'Todos') {
      const secItems = fSector.split(',').map((s) => s.trim()).filter(Boolean);
      if (secItems.length > 0) {
        const ph = secItems.map(() => '?').join(',');
        baseClauses.push(
          `COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR') IN (${ph})`
        );
        baseParams.push(...secItems);
      }
    }

    if (fPartner && fPartner !== 'Todos') {
      const partItems = fPartner.split(',').map((s) => s.trim()).filter(Boolean);
      if (partItems.length > 0) {
        const ph = partItems.map(() => '?').join(',');
        baseClauses.push(
          `COALESCE(NULLIF(TRIM(v.partner), ''), NULLIF(TRIM(v.ops_partner), ''), 'SIN PARTNER') IN (${ph})`
        );
        baseParams.push(...partItems);
      }
    }

    if (fEstadoOt && fEstadoOt !== 'Todos') {
      const estItems = fEstadoOt.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      if (estItems.length > 0) {
        const ph = estItems.map(() => '?').join(',');
        baseClauses.push(`UPPER(TRIM(COALESCE(v.estado_ot, ''))) IN (${ph})`);
        baseParams.push(...estItems);
      }
    }

    if (fWsp && fWsp !== 'Todos') {
      const wspItems = fWsp.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const rawStates: string[] = [];
      let includeNoEnviado = false;

      for (const item of wspItems) {
        if (item === 'LEÍDO' || item === 'LEIDO' || item === 'READ') rawStates.push('read');
        else if (item === 'ENTREGADO' || item === 'DELIVERED') rawStates.push('delivered');
        else if (item === 'ENVIADO' || item === 'SENT') rawStates.push('sent');
        else if (item === 'FALLIDO' || item === 'FAILED') rawStates.push('failed');
        else if (item === 'NO ENVIADO') includeNoEnviado = true;
      }

      const wspSubClauses: string[] = [];
      if (rawStates.length > 0) {
        const ph = rawStates.map(() => '?').join(',');
        wspSubClauses.push(`LOWER(TRIM(COALESCE(v.estado_wsp, ''))) IN (${ph})`);
        baseParams.push(...rawStates);
      }
      if (includeNoEnviado) {
        wspSubClauses.push(
          `(v.se_envio_wsp = 'NO' OR v.estado_wsp = 'NO ENVIADO' OR v.estado_wsp IS NULL OR TRIM(v.estado_wsp) = '')`
        );
      }
      if (wspSubClauses.length > 0) {
        baseClauses.push(`(${wspSubClauses.join(' OR ')})`);
      }
    }

    if (fTracking && fTracking !== 'Todos') {
      const trkItems = fTracking.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
      const mappedTrk = trkItems.map((t) => (t.includes('S') ? 'SI' : 'NO'));
      if (mappedTrk.length > 0) {
        const ph = mappedTrk.map(() => '?').join(',');
        baseClauses.push(`COALESCE(v.ingreso_tracking, 'NO') IN (${ph})`);
        baseParams.push(...mappedTrk);
      }
    }

    // 3. FAST-PATH DE IDENTIFICADORES EXACTOS (BUSCADOR RÁPIDO INICIO / FILTRO ORDEN / BUSCADOR GLOBAL)
    const isSingleCodeFOrden =
      Boolean(cleanFOrden) &&
      /^[A-Za-z0-9_-]{4,25}$/.test(cleanFOrden) &&
      (!cleanQ || cleanQ === cleanFOrden);
    const isSingleCodeQ =
      !cleanFOrden &&
      Boolean(cleanQ) &&
      /^[A-Za-z0-9_-]{5,25}$/.test(cleanQ) &&
      /\d/.test(cleanQ);

    if (isSingleCodeFOrden || isSingleCodeQ) {
      const codeToken = isSingleCodeFOrden ? cleanFOrden : cleanQ;
      const candidateIds = await resolveExactIdentifierIds(
        codeToken,
        isSingleCodeFOrden,
        ignoreDates,
        startDate,
        endDate
      );

      if (candidateIds.length > 0) {
        const candPh = candidateIds.map(() => '?').join(',');
        const checkClauses = [`v.orden_id IN (${candPh})`, ...baseClauses];
        const [validIdRows]: any = await pool.query(
          `
          SELECT v.orden_id
          FROM mat_funnel_casos_360 v
          WHERE ${checkClauses.join(' AND ')}
          ORDER BY v.orden_id DESC
          `,
          [...candidateIds, ...baseParams]
        );

        const validIds: number[] = (validIdRows || []).map((x: any) => Number(x.orden_id));
        if (validIds.length > 0) {
          const totalExact = validIds.length;
          const slicedIds = validIds.slice(offset, offset + pageSize);
          const orders = await hydrateOrdersByIds(slicedIds);

          return res.json({
            ok: true,
            total: totalExact,
            page,
            pageSize,
            totalPages: Math.max(1, Math.ceil(totalExact / pageSize)),
            orders,
          });
        }
      }
    }

    // 4. BÚSQUEDA ESTÁNDAR PAGINADA (TEXTO LIBRE / RANGOS)
    const whereClauses = [...baseClauses];
    const params = [...baseParams];

    if (cleanFOrden) {
      const likeOrd = `%${cleanFOrden}%`;
      if (/^\d+$/.test(cleanFOrden)) {
        whereClauses.push(`(CAST(v.orden_id AS CHAR) LIKE ? OR v.ticket LIKE ?)`);
        params.push(likeOrd, likeOrd);
      } else {
        whereClauses.push(`v.ticket LIKE ?`);
        params.push(likeOrd);
      }
    }

    if (cleanQ) {
      const likeQ = `%${cleanQ}%`;
      const hasLetters = /[A-Za-z]/.test(cleanQ);
      if (hasLetters) {
        whereClauses.push(`(
          v.ticket LIKE ? OR
          v.cliente LIKE ? OR
          v.ops_num_doc LIKE ? OR
          v.ops_codi_segui_clien LIKE ? OR
          v.ops_cuadrilla LIKE ? OR
          v.cuadrilla LIKE ?
        )`);
        params.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
      } else {
        whereClauses.push(`(
          CAST(v.orden_id AS CHAR) LIKE ? OR
          v.ticket LIKE ? OR
          v.cliente LIKE ? OR
          v.telefono LIKE ? OR
          v.ops_num_doc LIKE ? OR
          v.ops_codi_segui_clien LIKE ? OR
          v.ops_codi_clien LIKE ? OR
          v.ops_cuadrilla LIKE ? OR
          v.cuadrilla LIKE ?
        )`);
        params.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
      }
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const countCacheKey = `ord_cnt_v2_${startDate}_${endDate}_${service}_${cleanQ}_${ignoreDates}_${cleanFOrden}_${fCliente}_${fOperacion}_${fSector}_${fPartner}_${fEstadoOt}_${fWsp}_${fTracking}`;
    const cachedTotal = queryCache.get<number>(countCacheKey);

    const [total, idRowsRes]: [number, any] = await Promise.all([
      typeof cachedTotal === 'number'
        ? Promise.resolve(cachedTotal)
        : pool
            .query(`SELECT COUNT(*) AS total FROM mat_funnel_casos_360 v ${whereSql}`, params)
            .then(([r]: any) => {
              const c = Number(r?.[0]?.total || 0);
              queryCache.set(countCacheKey, c, 60);
              return c;
            }),
      pool.query(
        `
        SELECT v.orden_id
        FROM mat_funnel_casos_360 v
        ${whereSql}
        ORDER BY v.orden_id DESC
        LIMIT ? OFFSET ?
        `,
        [...params, pageSize, offset]
      ),
    ]);

    const pageIds: number[] = (idRowsRes?.[0] || []).map((x: any) => Number(x.orden_id));
    const rows = await hydrateOrdersByIds(pageIds);

    return res.json({
      ok: true,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      orders: rows,
    });
  } catch (error: any) {
    console.error('❌ Error en /api/orders/search:', error.message);
    return res.status(500).json({ ok: false, error: error.message });
  }
});

export default router;