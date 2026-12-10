import {
  CheckCircle2,
  Database,
  RotateCcw,
  Calendar,
  Search,
  UserCheck,
  Clock,
  BarChart3,
} from 'lucide-react';
import type { TelegramSummaryResponse } from '../types/telegram.types';

// === SEGMENTO: CABECERA CONECTADA AL FILTRO GLOBAL Y CHIPS DINÁMICOS ===
interface TelegramUnifiedHeaderProps {
  summary?: TelegramSummaryResponse;
  loadingSummary: boolean;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  activeSearch: string;
  estadoFilter: string;
  onToggleEstado: (e: string) => void;
  tipoFilter: string;
  onToggleTipo: (t: string) => void;
  asesorFilter: string;
  onClearAsesor: () => void;
  horaFilter: number | null;
  onClearHora: () => void;
  showControlPanel: boolean;
  onToggleControlPanel: () => void;
  hasLocalPills: boolean;
  onClearLocalPills: () => void;
}

export function TelegramUnifiedHeader({
  summary,
  loadingSummary,
  startDate,
  endDate,
  ignoreDates,
  activeSearch,
  estadoFilter,
  onToggleEstado,
  tipoFilter,
  onToggleTipo,
  asesorFilter,
  onClearAsesor,
  horaFilter,
  onClearHora,
  showControlPanel,
  onToggleControlPanel,
  hasLocalPills,
  onClearLocalPills,
}: TelegramUnifiedHeaderProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  return (
    <div className="space-y-3.5">
      <div className="bg-white border border-slate-100 rounded-2xl px-5 py-3.5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-wrap items-center justify-between gap-3 text-xs">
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
              Universo en rango:{' '}
              <strong className="text-[#FF5500] font-extrabold tabular-nums">
                {loadingSummary && !summary ? '...' : fmt(summary?.unifiedTotal)}
              </strong>{' '}
              solicitudes
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {asesorFilter !== 'TODOS' && (
            <button
              type="button"
              onClick={onClearAsesor}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-600 text-white font-bold text-[11px] cursor-pointer"
            >
              <UserCheck size={11} />
              <span>Asesor: {asesorFilter === 'SIN_ASESOR' ? 'Sin asesor' : asesorFilter} ✕</span>
            </button>
          )}

          {horaFilter !== null && (
            <button
              type="button"
              onClick={onClearHora}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF5500] text-white font-bold text-[11px] cursor-pointer"
            >
              <Clock size={11} />
              <span>
                Hora: {String(horaFilter).padStart(2, '0')}:00 -{' '}
                {String(horaFilter).padStart(2, '0')}:59 ✕
              </span>
            </button>
          )}

          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px]">
            <Calendar size={12} className="text-[#FF5500]" />
            {ignoreDates || (!startDate && !endDate)
              ? 'Todo el Historial'
              : `${startDate} al ${endDate}`}
          </span>

          {activeSearch && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-bold text-[11px]">
              <Search size={11} />
              {activeSearch}
            </span>
          )}

          <button
            type="button"
            onClick={onToggleControlPanel}
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl font-bold text-[11px] border transition cursor-pointer ${
              showControlPanel
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <BarChart3 size={12} />
            <span>{showControlPanel ? 'Ocultar Panel Control' : 'Ver Panel Control'}</span>
          </button>

          {hasLocalPills && (
            <button
              type="button"
              onClick={onClearLocalPills}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar filtros
            </button>
          )}
        </div>
      </div>

      {/* PÍLDORAS DE FILTRO RÁPIDO POR ESTADO Y TIPO DE SOLICITUD */}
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