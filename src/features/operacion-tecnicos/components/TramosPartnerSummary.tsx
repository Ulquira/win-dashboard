import React from 'react';
import { Clock, Layers } from 'lucide-react';
import { PartnerCrewSummary, TramoSummaryItem } from '../types/tecnicos.types';

// === SEGMENTO: MATRIZ DE CUMPLIMIENTO POR TRAMO Y RANKING POR PARTNER ===
interface TramosPartnerSummaryProps {
  byTramo: TramoSummaryItem[];
  byPartner: PartnerCrewSummary[];
  selectedPartner: string;
  onSelectPartner: (partner: string) => void;
}

export function TramosPartnerSummary({
  byTramo,
  byPartner,
  selectedPartner,
  onSelectPartner,
}: TramosPartnerSummaryProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number) => `${Number(n || 0).toFixed(1).replace('.', ',')}%`;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* BLOQUE IZQUIERDO: LLEGADA VS ORDEN ASIGNADA POR TRAMO HORARIO */}
      <div className="lg:col-span-5 bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Clock size={16} className="text-[#FF5500]" />
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Cumplimiento por Tramo Horario
              </h3>
              <p className="text-[10.5px] text-slate-400">
                Llegada real del técnico vs. ventana horaria asignada
              </p>
            </div>
          </div>
        </div>

        {byTramo.length > 0 ? (
          <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
            {byTramo.map((t) => (
              <div
                key={t.tramo}
                className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/70 space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-slate-900">{t.tramo}</span>
                    {t.isFirstTramo && (
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-extrabold bg-indigo-100 text-indigo-800">
                        1er Tramo
                      </span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold tabular-nums ${
                      t.cumplimiento_pct >= 85
                        ? 'bg-emerald-100 text-emerald-800'
                        : t.cumplimiento_pct >= 65
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-rose-100 text-rose-800'
                    }`}
                  >
                    {pct(t.cumplimiento_pct)} cumple
                  </span>
                </div>

                <div className="w-full h-2 bg-slate-200/80 rounded-full overflow-hidden flex">
                  <div
                    className="bg-emerald-500 h-full"
                    style={{ width: `${(t.en_tramo / Math.max(1, t.total)) * 100}%` }}
                    title={`En tramo: ${t.en_tramo}`}
                  />
                  <div
                    className="bg-amber-500 h-full"
                    style={{ width: `${(t.fuera_tramo / Math.max(1, t.total)) * 100}%` }}
                    title={`Llegada tardía: ${t.fuera_tramo}`}
                  />
                  <div
                    className="bg-rose-500 h-full"
                    style={{ width: `${(t.vencidas / Math.max(1, t.total)) * 100}%` }}
                    title={`Vencida sin llegada: ${t.vencidas}`}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between text-[10.5px] text-slate-500 tabular-nums">
                  <span>Asignadas: <strong>{fmt(t.total)}</strong></span>
                  <span className="text-emerald-700 font-bold">En tramo: {fmt(t.en_tramo)}</span>
                  <span className="text-amber-700 font-semibold">Tarde: {fmt(t.fuera_tramo)}</span>
                  <span className="text-rose-700 font-semibold">Sin llegar: {fmt(t.vencidas)}</span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-10 text-center text-xs text-slate-400">
            No se registran tramos horarios específicos en las órdenes del filtro actual.
          </div>
        )}
      </div>

      {/* BLOQUE DERECHO: CONTROL DE ASISTENCIA, PARADAS Y TRAMOS POR PARTNER */}
      <div className="lg:col-span-7 bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Layers size={16} className="text-[#FF5500]" />
            <div>
              {/* === SEGMENTO: CONTROL POR PARTNER CON INASISTENCIA (SIN MOV. + FULL REGESTIÓN / ANULADAS) === */}
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Control de Cuadrillas por Partner
              </h3>
              <p className="text-[10.5px] text-slate-400">
                Sin Mov. incluye no salidas a campo y full Regestión / anuladas (inasistencia) • Clic para filtrar
              </p>
            </div>
          </div>
          {selectedPartner !== 'TODOS' && (
            <button
              type="button"
              onClick={() => onSelectPartner('TODOS')}
              className="px-2.5 py-1 rounded-lg bg-[#FFF0E5] text-[#FF5500] font-bold text-[11px] cursor-pointer"
            >
              Filtro: {selectedPartner} ✕
            </button>
          )}
        </div>

        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[10px] font-bold uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2 px-2.5 text-left">Partner</th>
                <th className="py-2 px-2 text-center">Asistencia</th>
                <th className="py-2 px-2 text-center">Sin Mov.</th>
                <th className="py-2 px-2 text-center">Paradas</th>
                <th className="py-2 px-2 text-right">1er Tramo</th>
                <th className="py-2 px-2 text-right">En Tramo</th>
                <th className="py-2 px-2.5 text-right">Avance OT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {byPartner.map((p) => {
                const active = selectedPartner === p.partner;
                return (
                  <tr
                    key={p.partner}
                    onClick={() => onSelectPartner(active ? 'TODOS' : p.partner)}
                    className={`cursor-pointer transition ${
                      active ? 'bg-[#FFF0E5]/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-2.5 font-extrabold text-slate-900">{p.partner}</td>
                    <td className="py-2.5 px-2 text-center">
                      <span className="font-bold text-slate-800">
                        {p.asistencia}/{p.cuadrillas_carga}
                      </span>{' '}
                      <span className="text-[10px] text-emerald-700 font-bold">
                        ({pct(p.asistencia_pct)})
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      {p.sin_movimiento > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-extrabold text-[10.5px]">
                          {p.sin_movimiento}
                        </span>
                      ) : (
                        <span className="text-slate-300">0</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      {p.paradas > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-extrabold text-[10.5px]">
                          {p.paradas}
                        </span>
                      ) : (
                        <span className="text-slate-300">0</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold text-indigo-700">
                      {pct(p.primer_tramo_pct)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-bold text-emerald-700">
                      {pct(p.cumplimiento_tramo_pct)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right">
                      <span className="font-extrabold text-[#FF5500]">{pct(p.avance_pct)}</span>{' '}
                      <span className="text-[10px] text-slate-400">
                        ({fmt(p.finalizadas)}/{fmt(p.total_ordenes)})
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}