import React, { useState } from 'react';
import { X, ExternalLink, Clock, CheckCircle2, AlertTriangle } from 'lucide-react';
import { apiFetch } from '../../../config/api';
import { RealOrder } from '../../../types/dashboard';
import { CrewItem } from '../types/tecnicos.types';

// === SEGMENTO: DRAWER TÁCTICO DE RUTA Y CUMPLIMIENTO DE TRAMOS POR CUADRILLA ===
interface CrewDetailModalProps {
  crew: CrewItem | null;
  onClose: () => void;
  onSelectOrder?: (order: RealOrder) => void;
}

export function CrewDetailModal({ crew, onClose, onSelectOrder }: CrewDetailModalProps) {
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
              <p className="text-xs font-bold text-rose-600 mt-1">{crew.motivo_parada}</p>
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

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Carga / Fin</div>
            <div className="text-base font-black text-slate-900 mt-0.5">
              {crew.finalizadas} / {crew.total} ({crew.avance_pct}%)
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">En Ruta / Pend.</div>
            <div className="text-base font-black text-sky-700 mt-0.5">
              {crew.en_curso} / <span className="text-amber-600">{crew.agendadas}</span>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">1er Tramo</div>
            <div className="text-base font-black text-indigo-700 mt-0.5">
              {crew.primer_tramo_pct !== null ? `${crew.primer_tramo_pct}%` : 'S/T'}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <div className="text-[10px] font-bold text-slate-400 uppercase">Llegada en Tramo</div>
            <div className="text-base font-black text-emerald-700 mt-0.5">
              {crew.tramo_pct !== null ? `${crew.tramo_pct}%` : 'S/T'}
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
             Secuencia de Órdenes Asignadas (Llegada vs. Tramo)
          </h4>

          <div className="space-y-2">
            {crew.ordenes.map((ord) => {
              const slaBadge =
                ord.sla_status === 'EN_TRAMO'
                  ? { txt: 'Llegó en Tramo', cls: 'bg-emerald-100 text-emerald-800' }
                  : ord.sla_status === 'FUERA_TRAMO'
                    ? { txt: `Tarde (+${ord.desvio_min} min)`, cls: 'bg-amber-100 text-amber-800' }
                    : ord.sla_status === 'SIN_LLEGADA_VENCIDA'
                      ? { txt: 'Tramo Vencido', cls: 'bg-rose-100 text-rose-800' }
                      : ord.sla_status === 'EN_VENTANA'
                        ? { txt: 'En Ventana Vigente', cls: 'bg-sky-100 text-sky-800' }
                        : { txt: 'Sin Tramo', cls: 'bg-slate-100 text-slate-500' };

              return (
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
                      {ord.distrito} • Estado OT: <strong>{ord.estado_ot}</strong>
                    </div>
                  </div>

                  <div className="text-right space-y-1 tabular-nums">
                    <div className="inline-flex items-center gap-1 text-[11px] font-extrabold text-slate-800">
                      <Clock size={12} className="text-indigo-600" />
                      <span>Tramo: {ord.tramo || 'No asignado'}</span>
                    </div>
                    <div className="text-[10.5px] text-slate-600">
                      Llegada: <strong>{ord.hora_llegada || '--:--'}</strong> • Fin:{' '}
                      <strong>{ord.hora_fin || '--:--'}</strong>
                    </div>
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${slaBadge.cls}`}>
                      {ord.sla_status === 'EN_TRAMO' ? <CheckCircle2 size={10} /> : <AlertTriangle size={10} />}
                      {slaBadge.txt}
                    </span>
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