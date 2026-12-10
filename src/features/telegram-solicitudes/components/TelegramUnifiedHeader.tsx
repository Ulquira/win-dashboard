import { CheckCircle2, Database, RotateCcw, Calendar } from 'lucide-react';
import type { TelegramSummaryResponse } from '../types/telegram.types';

// === SEGMENTO: CABECERA ÚNICA DE LA BASE PRINCIPAL Y FILTROS DE ESTADO / TIPO ===
interface TelegramUnifiedHeaderProps {
  summary?: TelegramSummaryResponse;
  loadingSummary: boolean;
  estadoFilter: string;
  onToggleEstado: (e: string) => void;
  tipoFilter: string;
  onToggleTipo: (t: string) => void;
  startDate: string;
  endDate: string;
  onChangeDates: (start: string, end: string) => void;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
}

export function TelegramUnifiedHeader({
  summary,
  loadingSummary,
  estadoFilter,
  onToggleEstado,
  tipoFilter,
  onToggleTipo,
  startDate,
  endDate,
  onChangeDates,
  hasActiveFilters,
  onClearFilters,
}: TelegramUnifiedHeaderProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  return (
    <div className="space-y-4">
      {/* === SEGMENTO: RESUMEN DE BASE PRINCIPAL Y FILTRO DE FECHAS === */}
      <div className="bg-white border border-slate-100 rounded-2xl px-5 py-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-wrap items-center justify-between gap-4 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="p-2.5 rounded-xl bg-[#FFF0E5] text-[#FF5500]">
            <Database size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900">Solicitudes Telegram</h3>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[10.5px]">
                <CheckCircle2 size={11} />
                Conectado
              </span>
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              Total consolidado:{' '}
              <strong className="text-[#FF5500] font-extrabold tabular-nums">
                {loadingSummary && !summary ? '...' : fmt(summary?.unifiedTotal)}
              </strong>{' '}
              solicitudes
            </div>
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar filtros
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-[11px] text-slate-600">
            <Calendar size={13} className="text-[#FF5500]" />
            <input
              type="date"
              value={startDate}
              onChange={(e) => onChangeDates(e.target.value, endDate || e.target.value)}
              className="bg-transparent focus:outline-none text-slate-800"
            />
            <span>—</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onChangeDates(startDate || e.target.value, e.target.value)}
              className="bg-transparent focus:outline-none text-slate-800"
            />
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => onChangeDates('', '')}
                className="text-rose-600 font-bold pl-1 cursor-pointer"
                title="Ver todo el historial"
              >
                ✕
              </button>
            )}
          </div>
        </div>
      </div>

      {/* === SEGMENTO: FILTROS RÁPIDOS POR ESTADO Y TIPO DE SOLICITUD === */}
      {((summary?.byEstado?.length || 0) > 0 || (summary?.byTipoSolicitud?.length || 0) > 0) && (
        <div className="bg-white border border-slate-100 rounded-2xl p-3.5 shadow-2xs flex flex-wrap items-center gap-4 text-xs">
          {(summary?.byEstado?.length || 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-bold uppercase text-slate-400 mr-1">
                Estado:
              </span>
              {summary!.byEstado.map((item) => {
                const active = estadoFilter.toLowerCase() === item.label.toLowerCase();
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onToggleEstado(item.label)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition cursor-pointer tabular-nums ${
                      active
                        ? 'bg-[#FF5500] text-white border-[#FF5500]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label} ({fmt(item.total)})
                  </button>
                );
              })}
            </div>
          )}

          {(summary?.byTipoSolicitud?.length || 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-l border-slate-200 pl-4">
              <span className="text-[10.5px] font-bold uppercase text-slate-400 mr-1">
                Tipo:
              </span>
              {summary!.byTipoSolicitud.map((item) => {
                const active = tipoFilter.toLowerCase() === item.label.toLowerCase();
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => onToggleTipo(item.label)}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition cursor-pointer tabular-nums ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {item.label} ({fmt(item.total)})
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}