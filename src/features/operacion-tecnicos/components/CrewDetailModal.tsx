import React, { useRef } from 'react';
import { X, ExternalLink, Clock } from 'lucide-react';
import { apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type { CrewItem, EstadoSummaryItem } from '../types/tecnicos.types';

// === SEGMENTO: PROPIEDADES DEL DRAWER DE DETALLE DE CUADRILLA ===
interface CrewDetailModalProps {
  crew: CrewItem | null;
  allStates: EstadoSummaryItem[];
  startDate?: string;
  endDate?: string;
  onClose: () => void;
  onSelectOrder?: (order: RealOrder) => void;
}

// === SEGMENTO: MAPEO INSTANTÁNEO (0 MS) A REALORDER EN MEMORIA ===
function buildInstantRealOrder(rawOrder: any, crew: CrewItem): RealOrder {
  const ordenId = Number(rawOrder.orden_id || 0);
  const codisegui = String(
    rawOrder.codisegui || rawOrder.codi_segui_ot || rawOrder.ticket || ''
  ).trim();
  const servicio = String(
    rawOrder.servicio_tipo || rawOrder.servicio || crew.servicios?.[0] || ''
  ).trim();
  const sector = String(
    rawOrder.sector_operativo || rawOrder.sector || crew.zona || ''
  ).trim();

  return {
    orden_id: ordenId,
    ticket: codisegui,
    codi_segui_ot: codisegui,
    cliente: String(rawOrder.cliente || '-'),
    telefono: String(rawOrder.telefono || ''),
    numero_documento: String(rawOrder.numero_documento || ''),
    producto: String(rawOrder.producto || servicio || '-'),
    servicio_tipo: servicio,
    tipo_trabajo: String(
      rawOrder.subestado || rawOrder.motivo || rawOrder.tipo_trabajo || ''
    ),
    estado_ot: String(rawOrder.estado_ot || 'Sin estado'),
    fecha_solicitud_fmt: String(
      rawOrder.fecha_solicitud_fmt || rawOrder.fecha_sol || rawOrder.fecha || '-'
    ),
    sector_operativo: sector,
    distrito: String(rawOrder.distrito || '-'),
    direccion_cliente: String(rawOrder.direccion_cliente || rawOrder.direccion || ''),
    partner: crew.partner,
    proveedor_ot: crew.partner,
    cuadrilla: crew.cuadrilla,
    cuadrilla_completa: crew.cuadrilla,
    se_envio_wsp: String(rawOrder.se_envio_wsp || 'NO'),
    estado_wsp: String(rawOrder.estado_wsp || ''),
    ingreso_tracking: String(rawOrder.ingreso_tracking || 'NO'),
    link_tracking: String(rawOrder.link_tracking || ''),
  };
}

function getBadgeStyle(category?: string, estadoRaw?: string): string {
  const up = String(estadoRaw || '').toUpperCase();
  if (category === 'FIN' || up.includes('FINALIZ')) {
    return 'bg-slate-900 text-white';
  }
  if (category === 'CURSO' || up.includes('INICIAD') || up.includes('CAMINO')) {
    return 'bg-sky-600 text-white';
  }
  if (category === 'REGESTION' || up.includes('REGEST')) {
    return 'bg-amber-500 text-white';
  }
  if (category === 'CANCEL' || up.includes('CANCEL') || up.includes('ANUL')) {
    return 'bg-rose-600 text-white';
  }
  return 'bg-slate-900 text-white';
}

// === SEGMENTO: COMPONENTE MODAL LATERAL CON APERTURA INSTANTÁNEA ===
export function CrewDetailModal({
  crew,
  allStates,
  startDate,
  endDate,
  onClose,
  onSelectOrder,
}: CrewDetailModalProps) {
  const activeFetchIdRef = useRef<number | null>(null);

  if (!crew) return null;

  const handleOpenOrder = async (rawOrder: any) => {
    if (!onSelectOrder) return;
    const ordenId = Number(rawOrder.orden_id || 0);
    if (!ordenId) return;

    // 1. Abrir la ficha inmediatamente (0 ms) sin bloquear al usuario
    const instantOrder = buildInstantRealOrder(rawOrder, crew);
    activeFetchIdRef.current = ordenId;
    onSelectOrder(instantOrder);

    // 2. Hidratar datos completos en segundo plano usando el índice de fechas (~80 ms)
    try {
      const orderYmd = /^\d{4}-\d{2}-\d{2}$/.test(String(rawOrder.fecha_sol || ''))
        ? String(rawOrder.fecha_sol)
        : undefined;
      const effStart = orderYmd || startDate || '';
      const effEnd = orderYmd || endDate || '';
      const hasDateBounds = Boolean(effStart && effEnd);

      const fastParams = new URLSearchParams({
        ...(hasDateBounds ? { startDate: effStart, endDate: effEnd } : {}),
        service: 'Todos los servicios',
        q: String(ordenId),
        orden: String(ordenId),
        ignoreDates: hasDateBounds ? 'false' : 'true',
        page: '1',
        pageSize: '5',
      });

      const res: any = await apiFetch(`/api/orders/search?${fastParams.toString()}`);
      const list: RealOrder[] = Array.isArray(res?.orders) ? res.orders : [];
      let exact = list.find((item) => Number(item.orden_id) === ordenId);

      // Fallback sin fechas solo si la orden pertenece a otro periodo fuera del rango
      if (!exact && hasDateBounds) {
        const fallbackParams = new URLSearchParams({
          service: 'Todos los servicios',
          q: String(ordenId),
          orden: String(ordenId),
          ignoreDates: 'true',
          page: '1',
          pageSize: '5',
        });
        const resFallback: any = await apiFetch(
          `/api/orders/search?${fallbackParams.toString()}`
        );
        const fbList: RealOrder[] = Array.isArray(resFallback?.orders)
          ? resFallback.orders
          : [];
        exact = fbList.find((item) => Number(item.orden_id) === ordenId);
      }

      if (exact && activeFetchIdRef.current === ordenId) {
        onSelectOrder(exact);
      }
    } catch {
      // Si falla la hidratación opcional, la ficha ya está abierta con los datos base
    }
  };

  const activeStatePills = allStates.filter(
    (st) => Number(crew.estados?.[st.estado] || 0) > 0
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white h-full overflow-y-auto p-6 shadow-2xl border-l border-slate-200 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* === SEGMENTO: CABECERA DE LA CUADRILLA === */}
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-block px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10.5px] font-extrabold uppercase">
              {crew.partner} • {crew.zona}
            </span>
            <h3 className="text-lg font-black text-slate-900 leading-snug">
              {crew.cuadrilla}
            </h3>
            {crew.motivo_parada && (
              <p
                className={`text-xs font-bold mt-1 ${
                  crew.estado_operativo === 'PROGRAMADA'
                    ? 'text-indigo-600'
                    : crew.estado_operativo === 'PARADA'
                      ? 'text-amber-600'
                      : 'text-rose-600'
                }`}
              >
                {crew.motivo_parada}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer shrink-0"
          >
            <X size={16} />
          </button>
        </div>

        {/* === SEGMENTO: RESUMEN DE ESTADOS DE LA CUADRILLA === */}
        <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-slate-700 uppercase tracking-wide text-[11px]">
              Desglose de Estados Actuales (Total: {crew.total} OTs)
            </span>
            <span className="font-extrabold text-[#FF5500]">
              Efectividad: {crew.efectividad_pct}%
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeStatePills.map((st) => (
              <span
                key={st.estado}
                className="px-3 py-1 rounded-full bg-white border border-slate-200 text-xs font-bold text-slate-800 shadow-2xs"
              >
                {st.estado}:{' '}
                <strong className="text-[#FF5500]">
                  {Number(crew.estados?.[st.estado] || 0)}
                </strong>
              </span>
            ))}
          </div>
        </div>

        {/* === SEGMENTO: LISTADO DE ÓRDENES CON APERTURA EN 0 MS === */}
        <div className="space-y-3">
          <h4 className="text-xs font-extrabold text-slate-800 uppercase tracking-wide">
            Órdenes Asignadas ({crew.ordenes?.length || 0})
          </h4>

          <div className="space-y-2.5">
            {(crew.ordenes || []).map((o: any) => {
              const codisegui = o.codisegui || o.codi_segui_ot || o.ticket || '';
              const servicio = o.servicio_tipo || o.servicio || crew.servicios?.[0] || '';
              const sector = o.sector_operativo || o.sector || crew.zona || '-';
              const distrito = o.distrito || '-';
              const detalle =
                o.subestado ||
                o.motivo ||
                o.diagnostico ||
                o.tipo_trabajo ||
                o.observacion ||
                'Sin especificar';
              const tramo =
                o.tramo || o.tramo_label || o.tramo_horario || o.ventana_horaria || '';
              const ini =
                o.hora_inicio_hm ||
                o.inicio_hm ||
                o.llegada_hm ||
                o.hora_llegada ||
                '';
              const fin = o.hora_fin_hm || o.fin_hm || o.cierre_hm || '';

              return (
                <div
                  key={o.orden_id}
                  onClick={() => handleOpenOrder(o)}
                  className="border border-slate-200/80 hover:border-[#FF5500] bg-white rounded-2xl p-4 transition cursor-pointer shadow-2xs hover:shadow-md flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-1 font-extrabold text-[#FF5500]">
                        #{o.orden_id}
                        <ExternalLink size={12} />
                      </span>
                      {codisegui && (
                        <span className="text-slate-500 font-medium">{codisegui}</span>
                      )}
                      {servicio && (
                        <span className="px-2 py-0.5 rounded-md bg-[#FFF0E5] text-[#FF5500] text-[10px] font-extrabold uppercase">
                          {servicio}
                        </span>
                      )}
                    </div>

                    <div className="text-xs font-extrabold text-slate-900 uppercase truncate">
                      {o.cliente || '-'}
                    </div>

                    <div className="text-[11px] text-slate-500 truncate">
                      {sector} • {distrito} • {detalle}
                    </div>
                  </div>

                  <div className="text-right shrink-0 space-y-1">
                    <span
                      className={`inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-bold ${getBadgeStyle(
                        o.category,
                        o.estado_ot
                      )}`}
                    >
                      {o.estado_ot}
                    </span>

                    {tramo && (
                      <div className="text-[11px] text-slate-600 flex items-center justify-end gap-1">
                        <Clock size={11} className="text-indigo-500" />
                        <span>{tramo}</span>
                      </div>
                    )}

                    {(ini || fin) && (
                      <div className="text-[10px] text-slate-400 tabular-nums">
                        Ini: {ini || '--:--'} • Fin: {fin || '--:--'}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}