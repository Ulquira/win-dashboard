import { Router, Request, Response } from 'express';
import { pool } from '../config/db';
import {
  buildStrictOrderTypeSql,
  classifyOrderServiceType,
  cleanPartnerName,
  getVirtualTipoOperacionSql,
} from '../domain/index';
import { enforceRoleServiceScope } from '../auth/middleware';
import {
  loadTipoServicioCacheIfNeeded,
  getServicioToTipoMap,
  syncMatFunnelIncremental,
  withSingleFlightSwr,
  resolveProductosFromServiceFilter,
} from '../services/matFunnel.sync';
import { ensureEncuestaOrdenIdBackfill } from './csat';

const router = Router();

// === SEGMENTO: METADATOS CACHEADOS DE LOGS_TRAKING PARA PRIMER INGRESO EFECTIVO ===
interface LogsTrakingMeta {
  ready: boolean;
  tableName: string;
  hasOrigen: boolean;
  hasDetalles: boolean;
  tokenCollation: string | null;
}

let logsTrakingMetaCache: LogsTrakingMeta | null = null;

async function ensureLogsTrakingMeta(): Promise<LogsTrakingMeta> {
  if (logsTrakingMetaCache) return logsTrakingMetaCache;
  try {
    const [tRows]: any = await pool.query(
      `SELECT TABLE_NAME AS table_name
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE()
         AND LOWER(TABLE_NAME) = 'logs_traking'
       LIMIT 1`
    );
    const rawTable = tRows?.[0]?.table_name ? String(tRows[0].table_name).trim() : '';
    if (!rawTable || !/^[A-Za-z0-9_]+$/.test(rawTable)) {
      return {
        ready: false,
        tableName: 'logs_traking',
        hasOrigen: false,
        hasDetalles: false,
        tokenCollation: null,
      };
    }

    const [cRows]: any = await pool.query(`SHOW FULL COLUMNS FROM \`${rawTable}\``);
    const colMap = new Map<string, any>();
    for (const c of cRows || []) {
      colMap.set(String(c.Field || '').trim().toLowerCase(), c);
    }

    const rawCollation = colMap.get('token')?.Collation
      ? String(colMap.get('token').Collation).trim()
      : '';
    const safeCollation = /^[A-Za-z0-9_]+$/.test(rawCollation) ? rawCollation : null;

    const meta: LogsTrakingMeta = {
      ready: colMap.has('evento') && colMap.has('token') && colMap.has('ordenid'),
      tableName: rawTable,
      hasOrigen: colMap.has('origen'),
      hasDetalles: colMap.has('detalles'),
      tokenCollation: safeCollation,
    };
    logsTrakingMetaCache = meta;
    return meta;
  } catch (err: any) {
    console.warn('⚠️ Aviso inspeccionando logs_traking:', err.message);
    return {
      ready: false,
      tableName: 'logs_traking',
      hasOrigen: false,
      hasDetalles: false,
      tokenCollation: null,
    };
  }
}

// GET /api/dashboard -> Endpoint principal del Dashboard (Ejecutivo + Operativo)
router.get('/dashboard', async (req: Request, res: Response) => {
  const startTime = Date.now();
  const todayDefault = new Date().toLocaleDateString('en-CA');
  const {
    startDate = todayDefault,
    endDate = todayDefault,
    service: rawService = 'Todos los servicios',
    zone = 'Todas las zonas',
    refresh = 'false',
  } = req.query as Record<string, string>;
  const service = enforceRoleServiceScope(req, rawService);

  // Clave v6 con primer ingreso + ingresos totales por canal (seguimiento / app / invitado)
  const cacheKey = `dash_v6_${startDate}_${endDate}_${service}_${zone}`;

  try {
    const responsePayload = await withSingleFlightSwr(
      cacheKey,
      120,
      refresh === 'true',
      async () => {
        const [, , logsMeta] = await Promise.all([
          loadTipoServicioCacheIfNeeded(),
          ensureEncuestaOrdenIdBackfill(),
          ensureLogsTrakingMeta(),
        ]);
        if (refresh === 'true') {
          await syncMatFunnelIncremental(startDate, endDate);
        }

        const [ey, em, ed] = endDate.split('-').map(Number);
        const endTarget = new Date(ey, em - 1, ed);
        const min7D = new Date(endTarget);
        min7D.setDate(min7D.getDate() - 6);
        const min7StartStr = `${min7D.getFullYear()}-${String(min7D.getMonth() + 1).padStart(2, '0')}-${String(min7D.getDate()).padStart(2, '0')}`;
        const chartStartDate = startDate < min7StartStr ? startDate : min7StartStr;

        const extraFilters: string[] = [];
        const extraParams: any[] = [];
        const reprogFilters: string[] = [];
        const reprogParams: any[] = [];
        const encFilters: string[] = [];
        const encParams: any[] = [];

        const dashSrvFilter = buildStrictOrderTypeSql(service, getServicioToTipoMap(), 'v.tipo_operacion');
        if (dashSrvFilter.params.length > 0) {
          extraFilters.push(`AND ${dashSrvFilter.sql}`);
          extraParams.push(...dashSrvFilter.params);

          const { canonicalList, productosDelTipo } = resolveProductosFromServiceFilter(service, getServicioToTipoMap());
          const prods = productosDelTipo.length > 0 ? productosDelTipo : dashSrvFilter.params;
          const ph = prods.map(() => '?').join(',');

          let geoClauseR = '';
          const onlyLima = canonicalList.length > 0 && canonicalList.every((c) => c.includes('LIMA'));
          const onlyProv = canonicalList.length > 0 && canonicalList.every((c) => c.includes('PROV'));
          if (onlyLima) {
            geoClauseR = " AND (r.sector_operativo LIKE 'LIMA%' OR r.sector_operativo IS NULL)";
          } else if (onlyProv) {
            geoClauseR = " AND (r.sector_operativo NOT LIKE 'LIMA%' AND r.sector_operativo IS NOT NULL)";
          }

          reprogFilters.push(`AND UPPER(TRIM(r.producto_servicio)) IN (${ph})${geoClauseR}`);
          reprogParams.push(...prods.map((x) => x.toUpperCase()));

          encFilters.push(`AND ${dashSrvFilter.sql}`);
          encParams.push(...dashSrvFilter.params);
        }

        if (zone && zone !== 'Todas las zonas') {
          extraFilters.push(`AND v.sector_operativo = ?`);
          extraParams.push(zone);

          reprogFilters.push(`AND r.sector_operativo = ?`);
          reprogParams.push(zone);

          encFilters.push(`AND v.sector_operativo = ?`);
          encParams.push(zone);
        }

        const filterSql = extraFilters.join(' ');
        const virtualTipoSql = getVirtualTipoOperacionSql('v');
        const estadoExpr = `COALESCE(NULLIF(TRIM(v.estado_ot), ''), 'SIN ESTADO')`;
        const sectorExpr = `COALESCE(NULLIF(TRIM(v.sector_operativo), ''), 'SIN SECTOR')`;

        // === SEGMENTO: FILTRO DE LOGUEOS EFECTIVOS Y ATRIBUCIÓN FIRST-TOUCH POR ORIGEN ===
        const origenExprSql = logsMeta.hasOrigen ? 'l.origen' : "'seguimiento'";
        const effectiveEventSql = logsMeta.hasDetalles
          ? `(
              l.evento NOT IN (
                'apertura_enlace',
                'invitado_documento_tipificado',
                'solicitar_reenvio_codigo_wsp',
                'invitado_solicitar_codigo_wsp',
                'invitado_intento_login'
              )
              OR (
                l.evento = 'invitado_intento_login'
                AND (
                  l.detalles LIKE '%"resultado":"EXITOSO"%'
                  OR l.detalles LIKE '%"resultado": "EXITOSO"%'
                )
              )
            )`
          : `l.evento NOT IN (
              'apertura_enlace',
              'invitado_documento_tipificado',
              'solicitar_reenvio_codigo_wsp',
              'invitado_solicitar_codigo_wsp',
              'invitado_intento_login'
            )`;
        const tokenJoinProbeSql = logsMeta.tokenCollation
          ? `(o.token_tracking COLLATE ${logsMeta.tokenCollation})`
          : 'o.token_tracking';

        const [
          aggregatedResult,
          orderResult,
          reprogResult,
          encResult,
          origenResult,
        ]: any = await Promise.all([
          pool.query(
            `
            SELECT 
              DATE_FORMAT(v.fecha_solicitud_dia, '%Y-%m-%d') AS raw_date,
              MAX(DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m')) AS fecha,
              MAX(DATE_FORMAT(v.fecha_solicitud_dia, '%d/%m/%Y')) AS fecha_full,
              ${estadoExpr} AS estado_ot,
              ${sectorExpr} AS sector_operativo,
              ${virtualTipoSql} AS tipo_operacion,
              COUNT(*) AS total,
              SUM(CASE WHEN v.se_envio_wsp = 'SI' THEN 1 ELSE 0 END) AS enviados,
              SUM(CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'read' THEN 1 ELSE 0 END) AS leidos,
              SUM(CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'sent' THEN 1 ELSE 0 END) AS sent,
              SUM(CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'delivered' THEN 1 ELSE 0 END) AS delivered,
              SUM(CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'failed' THEN 1 ELSE 0 END) AS failed,
              SUM(CASE WHEN v.se_envio_wsp != 'SI' OR v.estado_wsp IS NULL OR TRIM(v.estado_wsp) = '' OR UPPER(TRIM(v.estado_wsp)) = 'NO ENVIADO' THEN 1 ELSE 0 END) AS no_enviado,
              SUM(CASE WHEN v.ingreso_tracking = 'SI' THEN 1 ELSE 0 END) AS tracking,
              SUM(CASE WHEN UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE') THEN 1 ELSE 0 END) AS sos_soporte,
              SUM(CASE WHEN v.ingreso_tracking = 'SI' AND UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) NOT IN ('SI', 'SÍ', '1', 'TRUE') THEN 1 ELSE 0 END) AS autogestionados,
              SUM(CASE WHEN v.reprogramo = 'SI' THEN 1 ELSE 0 END) AS reprogramaciones,
              SUM(CASE WHEN v.respondio_encuesta = 'SI' THEN 1 ELSE 0 END) AS encuestas,
              SUM(CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'read' AND COALESCE(v.ingreso_tracking, 'NO') != 'SI' THEN 1 ELSE 0 END) AS leidos_sin_ingreso,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) LIKE '%ALTO VALOR%' THEN 1 ELSE 0 END) AS av_total,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) LIKE '%ALTO VALOR%' AND v.se_envio_wsp = 'SI' THEN 1 ELSE 0 END) AS av_enviados,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) LIKE '%ALTO VALOR%' AND LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'read' THEN 1 ELSE 0 END) AS av_leidos,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) LIKE '%ALTO VALOR%' AND v.ingreso_tracking = 'SI' THEN 1 ELSE 0 END) AS av_tracking,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) NOT LIKE '%ALTO VALOR%' THEN 1 ELSE 0 END) AS pref_total,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) NOT LIKE '%ALTO VALOR%' AND v.se_envio_wsp = 'SI' THEN 1 ELSE 0 END) AS pref_enviados,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) NOT LIKE '%ALTO VALOR%' AND LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'read' THEN 1 ELSE 0 END) AS pref_leidos,
              SUM(CASE WHEN UPPER(COALESCE(v.producto, '')) NOT LIKE '%ALTO VALOR%' AND v.ingreso_tracking = 'SI' THEN 1 ELSE 0 END) AS pref_tracking
            FROM mat_funnel_casos_360 v
            WHERE v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?
            ${filterSql}
            GROUP BY
              v.fecha_solicitud_dia,
              ${estadoExpr},
              ${sectorExpr},
              ${virtualTipoSql}
            `,
            [chartStartDate, endDate, ...extraParams]
          ),
          Promise.resolve([[]]),
          pool
            .query(
              `
              SELECT COUNT(*) AS total_reprog
              FROM vw_reprogramaciones_detalle r
              WHERE r.fecha_registro >= ? AND r.fecha_registro < DATE_ADD(?, INTERVAL 1 DAY)
              ${reprogFilters.join(' ')}
              `,
              [startDate, endDate, ...reprogParams]
            )
            .catch((err: any) => {
              console.warn('⚠️ Error consultando vw_reprogramaciones_detalle:', err.message);
              return [[{ total_reprog: 0 }]];
            }),
          pool
            .query(
              `
              SELECT 
                COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER') AS partner_raw,
                ${virtualTipoSql} AS tipo_operacion,
                ${sectorExpr} AS sector_operativo,
                COUNT(DISTINCT ea.id) AS surveys,
                AVG(COALESCE(ea.satisfaccion_atencion, ea.satisfaccion_experiencia) + 0) AS avg_score
              FROM encuesta_app ea
              LEFT JOIN mat_funnel_casos_360 v ON v.orden_id = COALESCE(
                NULLIF(ea.orden_id_num, 0),
                CAST(NULLIF(TRIM(ea.orden_id), '') AS UNSIGNED)
              )
              WHERE ea.fecha_registro >= CONCAT(?, ' 00:00:00')
                AND ea.fecha_registro <= CONCAT(?, ' 23:59:59')
              ${encFilters.join(' ')}
              GROUP BY
                COALESCE(NULLIF(TRIM(v.ops_partner), ''), NULLIF(TRIM(v.partner), ''), 'SIN PARTNER'),
                ${virtualTipoSql},
                ${sectorExpr}
              ORDER BY avg_score DESC, surveys DESC
              `,
              [startDate, endDate, ...encParams]
            )
            .catch((err: any) => {
              console.warn('⚠️ Error consultando encuesta_app:', err.message);
              return [[]];
            }),
          logsMeta.ready
            ? pool
                .query(
                  `
                  WITH ordenes_rango AS (
                    SELECT
                      v.orden_id,
                      v.token_tracking,
                      v.ingreso_tracking,
                      DATE_FORMAT(v.fecha_solicitud_dia, '%Y-%m-%d') AS raw_date,
                      ${estadoExpr} AS estado_ot,
                      ${sectorExpr} AS sector_operativo,
                      ${virtualTipoSql} AS tipo_operacion,
                      CASE WHEN UPPER(COALESCE(v.producto, '')) LIKE '%ALTO VALOR%' THEN 1 ELSE 0 END AS es_av,
                      CASE WHEN LOWER(TRIM(COALESCE(v.estado_wsp, ''))) = 'read' THEN 1 ELSE 0 END AS es_read,
                      CASE WHEN UPPER(TRIM(COALESCE(v.pulso_soporte, 'NO'))) IN ('SI', 'SÍ', '1', 'TRUE') THEN 1 ELSE 0 END AS es_sos
                    FROM mat_funnel_casos_360 v
                    WHERE v.fecha_solicitud_dia >= ? AND v.fecha_solicitud_dia <= ?
                    ${filterSql}
                  ),
                  logs_efectivos AS (
                    SELECT
                      o.orden_id,
                      l.id,
                      l.\`timestamp\` AS ts,
                      ${origenExprSql} AS origen
                    FROM ordenes_rango o
                    INNER JOIN \`${logsMeta.tableName}\` l
                      ON l.OrdenId = o.orden_id
                    WHERE ${effectiveEventSql}

                    UNION ALL

                    SELECT
                      o.orden_id,
                      l.id,
                      l.\`timestamp\` AS ts,
                      ${origenExprSql} AS origen
                    FROM ordenes_rango o
                    INNER JOIN \`${logsMeta.tableName}\` l
                      ON l.OrdenId IS NULL
                     AND o.ingreso_tracking = 'SI'
                     AND o.token_tracking IS NOT NULL
                     AND o.token_tracking != ''
                     AND l.token = ${tokenJoinProbeSql}
                    WHERE ${effectiveEventSql}
                  ),
                  logs_orden AS (
                    SELECT
                      orden_id,
                      LOWER(TRIM(COALESCE(origen, 'seguimiento'))) AS canal,
                      ROW_NUMBER() OVER (
                        PARTITION BY orden_id
                        ORDER BY ts ASC, id ASC
                      ) AS rn
                    FROM logs_efectivos
                  ),
                  resumen_orden AS (
                    SELECT
                      orden_id,
                      MAX(CASE WHEN rn = 1 THEN canal END) AS primer_canal,
                      MAX(CASE WHEN canal NOT IN ('invitado', 'app') THEN 1 ELSE 0 END) AS uso_seguimiento,
                      MAX(CASE WHEN canal = 'app' THEN 1 ELSE 0 END) AS uso_app,
                      MAX(CASE WHEN canal = 'invitado' THEN 1 ELSE 0 END) AS uso_invitado
                    FROM logs_orden
                    GROUP BY orden_id
                  )
                  SELECT
                    o.raw_date,
                    o.estado_ot,
                    o.sector_operativo,
                    o.tipo_operacion,
                    COUNT(*) AS tracking_efectivo,
                    SUM(CASE WHEN o.es_sos = 0 THEN 1 ELSE 0 END) AS autogestionados_efectivos,
                    SUM(CASE WHEN o.es_av = 1 THEN 1 ELSE 0 END) AS av_tracking_efectivo,
                    SUM(CASE WHEN o.es_av = 0 THEN 1 ELSE 0 END) AS pref_tracking_efectivo,
                    SUM(CASE WHEN o.es_read = 1 THEN 1 ELSE 0 END) AS leidos_con_tracking_efectivo,
                    SUM(CASE WHEN p.primer_canal = 'invitado' THEN 1 ELSE 0 END) AS origen_invitado,
                    SUM(CASE WHEN p.primer_canal = 'app' THEN 1 ELSE 0 END) AS origen_app,
                    SUM(CASE WHEN p.primer_canal NOT IN ('invitado', 'app') THEN 1 ELSE 0 END) AS origen_seguimiento,
                    SUM(p.uso_invitado) AS alcance_invitado,
                    SUM(p.uso_app) AS alcance_app,
                    SUM(p.uso_seguimiento) AS alcance_seguimiento,
                    SUM(CASE WHEN (p.uso_seguimiento + p.uso_app + p.uso_invitado) > 1 THEN 1 ELSE 0 END) AS ordenes_multicanal
                  FROM ordenes_rango o
                  INNER JOIN resumen_orden p
                    ON p.orden_id = o.orden_id
                  GROUP BY
                    o.raw_date,
                    o.estado_ot,
                    o.sector_operativo,
                    o.tipo_operacion
                  `,
                  [chartStartDate, endDate, ...extraParams]
                )
                .then(([rows]: any) => ({ ok: true, rows: rows || [] }))
                .catch((err: any) => {
                  console.warn('⚠️ Error consultando primer ingreso en logs_traking:', err.message);
                  return { ok: false, rows: [] };
                })
            : Promise.resolve({ ok: false, rows: [] }),
        ]);

        const totalReprogReal = Number(reprogResult?.[0]?.[0]?.total_reprog || 0);

        const encRowsRaw: any[] = encResult?.[0] || [];
        const encuestasByService = encRowsRaw.map((r: any) => ({
          partner: cleanPartnerName(r.partner_raw),
          tipo_operacion: classifyOrderServiceType(r.tipo_operacion, r.tipo_operacion),
          sector_operativo: String(r.sector_operativo || 'SIN SECTOR').trim(),
          surveys: Number(r.surveys || 0),
          avg_score: Number(r.avg_score || 0),
        }));

        const partnerAggMap = new Map<string, { partner: string; surveys: number; sumPoints: number }>();
        for (const r of encuestasByService) {
          const pName = r.partner;
          const sv = r.surveys;
          const avg = r.avg_score;
          const cur = partnerAggMap.get(pName) || { partner: pName, surveys: 0, sumPoints: 0 };
          cur.surveys += sv;
          cur.sumPoints += avg * sv;
          partnerAggMap.set(pName, cur);
        }

        const encRows = Array.from(partnerAggMap.values())
          .map((p) => ({
            partner: p.partner,
            surveys: p.surveys,
            avg_score: p.surveys > 0 ? p.sumPoints / p.surveys : 0,
          }))
          .sort((a, b) => b.avg_score - a.avg_score || b.surveys - a.surveys);

        const totalEncuestasReal = encRows.reduce(
          (acc: number, r: any) => acc + Number(r.surveys || 0),
          0
        );

        const sumPonderada = encRows.reduce(
          (acc: number, r: any) => acc + Number(r.avg_score || 0) * Number(r.surveys || 0),
          0
        );
        const csatAvgGlobal = totalEncuestasReal > 0 ? sumPonderada / totalEncuestasReal : 0;

        const partnersRanking = (encRows || []).slice(0, 6).map((r: any, idx: number) => {
          const avg = Number(r.avg_score || 0);
          const csatPct = (avg / 5) * 100;
          return {
            rank: idx + 1,
            name: r.partner,
            surveys: Number(r.surveys || 0),
            score: avg.toFixed(1).replace('.', ','),
            csat: `${csatPct.toFixed(1).replace('.', ',')}%`,
          };
        });

        const rawAggregated: any[] = aggregatedResult[0] || [];

        // Fusionar conteos de logueos efectivos por origen al mismo grano (fecha, estado_ot, sector, tipo_operacion)
        const buildBucketKey = (item: any) =>
          `${String(item.raw_date || '').trim()}||${String(item.estado_ot || '').trim().toUpperCase()}||${String(item.sector_operativo || '').trim().toUpperCase()}||${String(item.tipo_operacion || '').trim().toUpperCase()}`;

        const origenMap = new Map<string, any>();
        if (origenResult?.ok && Array.isArray(origenResult.rows)) {
          for (const orow of origenResult.rows) {
            const bKey = buildBucketKey(orow);
            const cur = origenMap.get(bKey) || {
              tracking_efectivo: 0,
              autogestionados_efectivos: 0,
              av_tracking_efectivo: 0,
              pref_tracking_efectivo: 0,
              leidos_con_tracking_efectivo: 0,
              origen_seguimiento: 0,
              origen_app: 0,
              origen_invitado: 0,
              alcance_seguimiento: 0,
              alcance_app: 0,
              alcance_invitado: 0,
              ordenes_multicanal: 0,
            };
            cur.tracking_efectivo += Number(orow.tracking_efectivo || 0);
            cur.autogestionados_efectivos += Number(orow.autogestionados_efectivos || 0);
            cur.av_tracking_efectivo += Number(orow.av_tracking_efectivo || 0);
            cur.pref_tracking_efectivo += Number(orow.pref_tracking_efectivo || 0);
            cur.leidos_con_tracking_efectivo += Number(orow.leidos_con_tracking_efectivo || 0);
            cur.origen_seguimiento += Number(orow.origen_seguimiento || 0);
            cur.origen_app += Number(orow.origen_app || 0);
            cur.origen_invitado += Number(orow.origen_invitado || 0);
            cur.alcance_seguimiento += Number(orow.alcance_seguimiento || 0);
            cur.alcance_app += Number(orow.alcance_app || 0);
            cur.alcance_invitado += Number(orow.alcance_invitado || 0);
            cur.ordenes_multicanal += Number(orow.ordenes_multicanal || 0);
            origenMap.set(bKey, cur);
          }
        }

        const dailyMap = new Map<string, any>();
        const estadoOtMap = new Map<string, any>();
        const sectorMap = new Map<string, any>();
        const tipoOpMap = new Map<string, any>();

        for (const r of rawAggregated) {
          if (origenResult?.ok) {
            const bKey = buildBucketKey(r);
            const orig = origenMap.get(bKey);
            origenMap.delete(bKey);
            r.tracking = Number(orig?.tracking_efectivo || 0);
            r.autogestionados = Number(orig?.autogestionados_efectivos || 0);
            r.av_tracking = Number(orig?.av_tracking_efectivo || 0);
            r.pref_tracking = Number(orig?.pref_tracking_efectivo || 0);
            r.leidos_sin_ingreso = Math.max(
              0,
              Number(r.leidos || 0) - Number(orig?.leidos_con_tracking_efectivo || 0)
            );
            r.origen_seguimiento = Number(orig?.origen_seguimiento || 0);
            r.origen_app = Number(orig?.origen_app || 0);
            r.origen_invitado = Number(orig?.origen_invitado || 0);
            r.alcance_seguimiento = Number(orig?.alcance_seguimiento || 0);
            r.alcance_app = Number(orig?.alcance_app || 0);
            r.alcance_invitado = Number(orig?.alcance_invitado || 0);
            r.ordenes_multicanal = Number(orig?.ordenes_multicanal || 0);
          } else {
            r.origen_seguimiento = Number(r.tracking || 0);
            r.origen_app = 0;
            r.origen_invitado = 0;
            r.alcance_seguimiento = Number(r.tracking || 0);
            r.alcance_app = 0;
            r.alcance_invitado = 0;
            r.ordenes_multicanal = 0;
          }

          const tot = Number(r.total || 0);
          const env = Number(r.enviados || 0);
          const lei = Number(r.leidos || 0);
          const trk = Number(r.tracking || 0);

          const day = dailyMap.get(r.raw_date) || {
            raw_date: r.raw_date,
            fecha: r.fecha,
            fecha_full: r.fecha_full,
            total: 0,
            enviados: 0,
            leidos: 0,
            sent: 0,
            delivered: 0,
            failed: 0,
            no_enviado: 0,
            tracking: 0,
            origen_seguimiento: 0,
            origen_app: 0,
            origen_invitado: 0,
            alcance_seguimiento: 0,
            alcance_app: 0,
            alcance_invitado: 0,
            ordenes_multicanal: 0,
            sos_soporte: 0,
            autogestionados: 0,
            reprogramaciones: 0,
            encuestas: 0,
            leidos_sin_ingreso: 0,
            av_total: 0,
            av_enviados: 0,
            av_leidos: 0,
            av_tracking: 0,
            pref_total: 0,
            pref_enviados: 0,
            pref_leidos: 0,
            pref_tracking: 0,
          };
          day.total += tot;
          day.enviados += env;
          day.leidos += lei;
          day.sent += Number(r.sent || 0);
          day.delivered += Number(r.delivered || 0);
          day.failed += Number(r.failed || 0);
          day.no_enviado += Number(r.no_enviado || 0);
          day.tracking += trk;
          day.origen_seguimiento += Number(r.origen_seguimiento || 0);
          day.origen_app += Number(r.origen_app || 0);
          day.origen_invitado += Number(r.origen_invitado || 0);
          day.alcance_seguimiento += Number(r.alcance_seguimiento || 0);
          day.alcance_app += Number(r.alcance_app || 0);
          day.alcance_invitado += Number(r.alcance_invitado || 0);
          day.ordenes_multicanal += Number(r.ordenes_multicanal || 0);
          day.sos_soporte += Number(r.sos_soporte || 0);
          day.autogestionados += Number(r.autogestionados || 0);
          day.reprogramaciones += Number(r.reprogramaciones || 0);
          day.encuestas += Number(r.encuestas || 0);
          day.leidos_sin_ingreso += Number(r.leidos_sin_ingreso || 0);
          day.av_total += Number(r.av_total || 0);
          day.av_enviados += Number(r.av_enviados || 0);
          day.av_leidos += Number(r.av_leidos || 0);
          day.av_tracking += Number(r.av_tracking || 0);
          day.pref_total += Number(r.pref_total || 0);
          day.pref_enviados += Number(r.pref_enviados || 0);
          day.pref_leidos += Number(r.pref_leidos || 0);
          day.pref_tracking += Number(r.pref_tracking || 0);
          dailyMap.set(r.raw_date, day);

          if (r.raw_date >= startDate && r.raw_date <= endDate) {
            const st = estadoOtMap.get(r.estado_ot) || { estado_ot: r.estado_ot, total: 0, enviados: 0, leidos: 0, tracking: 0 };
            st.total += tot;
            st.enviados += env;
            st.leidos += lei;
            st.tracking += trk;
            estadoOtMap.set(r.estado_ot, st);

            const sec = sectorMap.get(r.sector_operativo) || { sector_operativo: r.sector_operativo, total: 0, enviados: 0, no_enviados: 0, tracking: 0, leidos: 0 };
            sec.total += tot;
            sec.enviados += env;
            sec.no_enviados += Number(r.no_enviado || 0);
            sec.tracking += trk;
            sec.leidos += lei;
            sectorMap.set(r.sector_operativo, sec);

            const top = tipoOpMap.get(r.tipo_operacion) || { tipo: r.tipo_operacion, total: 0, enviados: 0 };
            top.total += tot;
            top.enviados += env;
            tipoOpMap.set(r.tipo_operacion, top);
          }
        }

        const dailyRows = Array.from(dailyMap.values()).sort((a, b) => a.raw_date.localeCompare(b.raw_date));
        const kpiRowsInRange = dailyRows.filter(
          (r) => r.raw_date >= startDate && r.raw_date <= endDate
        );
        const byEstadoOt = Array.from(estadoOtMap.values()).sort((a, b) => b.total - a.total);
        const bySector = Array.from(sectorMap.values()).sort((a, b) => b.total - a.total);
        const byTipoOperacion = Array.from(tipoOpMap.values()).sort((a, b) => b.total - a.total);

        const kpis = kpiRowsInRange.reduce(
          (acc, row) => ({
            total_ordenes: acc.total_ordenes + Number(row.total || 0),
            whs_enviados: acc.whs_enviados + Number(row.enviados || 0),
            whs_leidos: acc.whs_leidos + Number(row.leidos || 0),
            whs_sent: acc.whs_sent + Number(row.sent || 0),
            whs_delivered: acc.whs_delivered + Number(row.delivered || 0),
            whs_failed: acc.whs_failed + Number(row.failed || 0),
            whs_no_enviado: acc.whs_no_enviado + Number(row.no_enviado || 0),
            ingreso_tracking: acc.ingreso_tracking + Number(row.tracking || 0),
            origen_seguimiento: acc.origen_seguimiento + Number(row.origen_seguimiento || 0),
            origen_app: acc.origen_app + Number(row.origen_app || 0),
            origen_invitado: acc.origen_invitado + Number(row.origen_invitado || 0),
            alcance_seguimiento: acc.alcance_seguimiento + Number(row.alcance_seguimiento || 0),
            alcance_app: acc.alcance_app + Number(row.alcance_app || 0),
            alcance_invitado: acc.alcance_invitado + Number(row.alcance_invitado || 0),
            ordenes_multicanal: acc.ordenes_multicanal + Number(row.ordenes_multicanal || 0),
            sos_soporte: acc.sos_soporte + Number(row.sos_soporte || 0),
            autogestionados: acc.autogestionados + Number(row.autogestionados || 0),
            reprogramaciones: acc.reprogramaciones + Number(row.reprogramaciones || 0),
            encuestas_respondidas: acc.encuestas_respondidas + Number(row.encuestas || 0),
            csat_avg: csatAvgGlobal,
            leidos_sin_ingreso: acc.leidos_sin_ingreso + Number(row.leidos_sin_ingreso || 0),
            av_total: acc.av_total + Number(row.av_total || 0),
            av_enviados: acc.av_enviados + Number(row.av_enviados || 0),
            av_leidos: acc.av_leidos + Number(row.av_leidos || 0),
            av_tracking: acc.av_tracking + Number(row.av_tracking || 0),
            pref_total: acc.pref_total + Number(row.pref_total || 0),
            pref_enviados: acc.pref_enviados + Number(row.pref_enviados || 0),
            pref_leidos: acc.pref_leidos + Number(row.pref_leidos || 0),
            pref_tracking: acc.pref_tracking + Number(row.pref_tracking || 0),
          }),
          {
            total_ordenes: 0,
            whs_enviados: 0,
            whs_leidos: 0,
            whs_sent: 0,
            whs_delivered: 0,
            whs_failed: 0,
            whs_no_enviado: 0,
            ingreso_tracking: 0,
            origen_seguimiento: 0,
            origen_app: 0,
            origen_invitado: 0,
            alcance_seguimiento: 0,
            alcance_app: 0,
            alcance_invitado: 0,
            ordenes_multicanal: 0,
            sos_soporte: 0,
            autogestionados: 0,
            reprogramaciones: 0,
            encuestas_respondidas: 0,
            csat_avg: csatAvgGlobal,
            leidos_sin_ingreso: 0,
            av_total: 0,
            av_enviados: 0,
            av_leidos: 0,
            av_tracking: 0,
            pref_total: 0,
            pref_enviados: 0,
            pref_leidos: 0,
            pref_tracking: 0,
          }
        );

        kpis.reprogramaciones = totalReprogReal || kpis.reprogramaciones;
        kpis.encuestas_respondidas = totalEncuestasReal;
        kpis.csat_avg = Number(csatAvgGlobal.toFixed(2));

        const ordersWithTipo = (orderResult[0] || []).map((o: any) => ({
          ...o,
          servicio_tipo: classifyOrderServiceType(o.producto, o.tipo_operacion),
        }));

        return {
          ok: true,
          rawAggregated,
          encuestasByService,
          kpis,
          evolution: dailyRows,
          dailyInRange: kpiRowsInRange,
          byEstadoOt,
          bySector,
          byTipoOperacion,
          orders: ordersWithTipo,
          partners: partnersRanking,
        };
      }
    );

    console.log(`✅ /api/dashboard completado en ${Date.now() - startTime}ms`);
    return res.json(responsePayload);
  } catch (error: any) {
    console.error('❌ Error SQL en /api/dashboard:', error.message);
    res.status(500).json({ ok: false, error: error.message });
  }
});

export default router;