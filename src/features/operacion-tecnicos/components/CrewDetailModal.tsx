import React, { useState } from 'react';
import { X, ExternalLink, Clock } from 'lucide-react';
import { apiFetch } from '../../../config/api';
import { RealOrder } from '../../../types/dashboard';
import { CrewItem, EstadoSummaryItem } from '../types/tecnicos.types';

// === SEGMENTO: FICHA LATERAL DE TODAS LAS ÓRDENES Y ESTADOS DEL TÉCNICO ===
interface CrewDetailModalProps {
  crew: CrewItem | null;
  allStates: EstadoSummaryItem[];
  onClose: () => void;
  onSelectOrder?: (order: RealOrder) => void;
}

export function CrewDetailModal({
  crew,
  allStates,
  onClose,
  onSelectOrder,
}: CrewDetailModalProps) {
  const [loadingOrderId, setLoadingOrderId] = useState<number | null>(null);

  if (!crew) return null;

  const handleOpenFullOrder = async (ordenId: number) => {
    if (!onSelectOrder) return;
    setLoadingOrderId(ordenId);
    try {
      const res = await apiFetch<any>(
        `/api/orders/search?orden=${ordenId}&ignoreDates=true&page=1&pageSize=10`
      );
      const found = (res?.orders || []).find((o: any) => Number(o.orden_id) === Number(ordenId));
      if (found) onSelectOrder(found);
    } finally {
      setLoadingOrderId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border-l border-slate-200 h-full overflow-y-auto p-6 space-y-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-slate-100 pb-4">
          <div>
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-[#FFF0E5] text-[#FF5500]">
              {crew.partner} • {crew.zona}
            </span>
            <h3 className="text-lg font-black text-slate-900 mt-1">{crew.cuadrilla}</h3>
            {crew.motivo_parada && (
              <p
                className={`text-xs font-bold mt-1 ${
                  crew.estado_operativo === 'PROGRAMADA' ? 'text-indigo-600' : 'text-rose-600'
                }`}
              >
                {crew.motivo_parada}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Resumen de todos los estados del técnico */}
        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-extrabold text-slate-700 uppercase">
              Desglose de Estados Actuales (Total: {crew.total} OTs)
            </span>
            <span className="font-black text-[#FF5500]">
              Efectividad: {crew.efectividad_pct}%
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {allStates.map((st) => {
              const cnt = Number(crew.estados?.[st.estado] || 0);
              if (cnt === 0) return null;
              return (
                <div
                  key={st.estado}
                  className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-800 shadow-2xs"
                >
                  {st.estado}: <strong className="text-[#FF5500]">{cnt}</strong>
                </div>
              );
            })}
          </div>
        </div>

        {/* Listado de órdenes asignadas */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Órdenes Asignadas ({crew.ordenes.length})
          </h4>

          <div className="space-y-2">
            {crew.ordenes.map((ord) => (
              <div
                key={ord.orden_id}
                className="p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleOpenFullOrder(ord.orden_id)}
                      className="inline-flex items-center gap-1 font-black text-[#FF5500] hover:underline cursor-pointer"
                    >
                      <span>
                        {loadingOrderId === ord.orden_id ? 'Abriendo...' : `#${ord.orden_id}`}
                      </span>
                      <ExternalLink size={11} />
                    </button>
                    <span className="text-[10.5px] font-bold text-slate-500">{ord.ticket}</span>
                    <span className="px-2 py-0.5 rounded-md bg-orange-50 text-[#FF5500] font-bold text-[10px]">
                      {ord.servicio}
                    </span>
                  </div>
                  <div className="font-bold text-slate-900 truncate max-w-sm">{ord.cliente}</div>
                  <div className="text-[10.5px] text-slate-500">
                    {ord.sector} • {ord.distrito}
                    {ord.motivo_fin ? ` • ${ord.motivo_fin}` : ''}
                  </div>
                </div>

                <div className="text-right space-y-1 tabular-nums">
                  <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-900 text-white font-extrabold text-[10px]">
                    {ord.estado_ot}
                  </span>
                  <div className="text-[10.5px] text-slate-600 flex items-center justify-end gap-1">
                    <Clock size={11} className="text-indigo-600" />
                    <span>{ord.tramo || 'Sin tramo'}</span>
                  </div>
                  {(ord.hora_llegada || ord.hora_fin) && (
                    <div className="text-[10px] text-slate-500">
                      Ini: {ord.hora_llegada || '--:--'} • Fin: {ord.hora_fin || '--:--'}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}