import {
  CheckCircle2,
  Bot,
  Database,
  BarChart3,
  Users,
  RotateCcw,
  Calendar,
  Search,
  UserCheck,
  Clock,
  ShieldCheck,
} from 'lucide-react';
import type {
  TelegramCargoBreakdown,
  TelegramCargoFilter,
  TelegramIntervalMinutes,
  TelegramSummaryResponse,
} from '../types/telegram.types';

// === SEGMENTO: TIPOS Y PROPIEDADES DE CABECERA CON FILTRO POR CARGO ===
export type BotTelegramTab = 'graficos' | 'datos' | 'homologacion';

function formatActiveSlotChip(slotMin: number, intervalMinutes: TelegramIntervalMinutes): string {
  const startH = String(Math.floor(slotMin / 60)).padStart(2, '0');
  const startM = String(slotMin % 60).padStart(2, '0');
  const endTotal = Math.min(1439, slotMin + intervalMinutes - 1);
  const endH = String(Math.floor(endTotal / 60)).padStart(2, '0');
  const endM = String(endTotal % 60).padStart(2, '0');
  return `${startH}:${startM} - ${endH}:${endM}`;
}

interface TelegramUnifiedHeaderProps {
  activeTab: BotTelegramTab;
  onChangeTab: (tab: BotTelegramTab) => void;
  filteredTotal?: number;
  summary?: TelegramSummaryResponse;
  byCargo?: TelegramCargoBreakdown;
  loadingSummary: boolean;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  activeService?: string;
  activeSearch: string;
  cargoFilter: TelegramCargoFilter;
  onChangeCargo: (cargo: TelegramCargoFilter) => void;
  estadoFilter: string;
  onToggleEstado: (e: string) => void;
  tipoFilter: string;
  onToggleTipo: (t: string) => void;
  asesorFilter: string;
  onClearAsesor: () => void;
  horaFilter: number | null;
  intervalMinutes: TelegramIntervalMinutes;
  onClearHora: () => void;
  onlyAuto: boolean;
  onClearOnlyAuto: () => void;
  hasLocalPills: boolean;
  onClearLocalPills: () => void;
}

export function TelegramUnifiedHeader({
  activeTab,
  onChangeTab,
  filteredTotal,
  summary,
  byCargo,
  loadingSummary,
  startDate,
  endDate,
  ignoreDates,
  activeService = 'Todos los servicios',
  activeSearch,
  cargoFilter,
  onChangeCargo,
  estadoFilter,
  onToggleEstado,
  tipoFilter,
  onToggleTipo,
  asesorFilter,
  onClearAsesor,
  horaFilter,
  intervalMinutes,
  onClearHora,
  onlyAuto,
  onClearOnlyAuto,
  hasLocalPills,
  onClearLocalPills,
}: TelegramUnifiedHeaderProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const currentCount = filteredTotal ?? summary?.unifiedTotal ?? 0;

  return (
    <div className="space-y-3.5">
      {/* === SEGMENTO: BARRA PRINCIPAL DE BOT TELEGRAM Y PESTAÑAS === */}
      <div className="bg-white border border-slate-100 rounded-2xl px-5 py-3.5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[#FFF0E5] text-[#FF5500]">
              <Bot size={19} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-slate-900">Bot Telegram</h3>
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

          {/* SELECTOR DE PESTAÑAS */}
          <div className="inline-flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => onChangeTab('graficos')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-extrabold transition cursor-pointer ${
                activeTab === 'graficos'
                  ? 'bg-white text-[#FF5500] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 size={13} />
              <span>Panel y Gráficos</span>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('datos')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-extrabold transition cursor-pointer ${
                activeTab === 'datos'
                  ? 'bg-white text-[#FF5500] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Database size={13} />
              <span>Base de Datos</span>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                  activeTab === 'datos'
                    ? 'bg-[#FFF0E5] text-[#FF5500]'
                    : 'bg-slate-200/80 text-slate-700'
                }`}
              >
                {fmt(currentCount)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onChangeTab('homologacion')}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-[11.5px] font-extrabold transition cursor-pointer ${
                activeTab === 'homologacion'
                  ? 'bg-white text-[#FF5500] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users size={13} />
              <span>Homologación</span>
            </button>
          </div>
        </div>

        {/* CHIPS DE FILTROS ACTIVOS Y RANGO */}
        <div className="flex flex-wrap items-center gap-2">
          {onlyAuto && (
            <button
              type="button"
              onClick={onClearOnlyAuto}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white font-bold text-[11px] cursor-pointer"
            >
              <Bot size={11} />
              <span>Solo Autoaprobadas ✕</span>
            </button>
          )}

          {cargoFilter !== 'TODOS' && (
            <button
              type="button"
              onClick={() => onChangeCargo('TODOS')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-white font-bold text-[11px] cursor-pointer ${
                cargoFilter === 'Supervisor' ? 'bg-violet-600' : 'bg-sky-600'
              }`}
            >
              <ShieldCheck size={11} />
              <span>Cargo: {cargoFilter} ✕</span>
            </button>
          )}

          {asesorFilter !== 'TODOS' && (
            <button
              type="button"
              onClick={onClearAsesor}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-sky-600 text-white font-bold text-[11px] cursor-pointer"
            >
              <UserCheck size={11} />
              <span>Persona: {asesorFilter === 'SIN_ASESOR' ? 'Sin asesor' : asesorFilter} ✕</span>
            </button>
          )}

          {horaFilter !== null && (
            <button
              type="button"
              onClick={onClearHora}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FF5500] text-white font-bold text-[11px] cursor-pointer"
            >
              <Clock size={11} />
              <span>Tramo: {formatActiveSlotChip(horaFilter, intervalMinutes)} ✕</span>
            </button>
          )}

          {activeService && activeService !== 'Todos los servicios' && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] border border-orange-200 font-extrabold text-[11px]">
              {activeService}
            </span>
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

      {/* === SEGMENTO: PÍLDORAS DE FILTRO POR CARGO, ESTADO Y TIPO EN LAS 3 PESTAÑAS === */}
      {(
        <div className="bg-white border border-slate-100 rounded-2xl p-3.5 shadow-2xs flex flex-wrap items-center gap-4 text-xs">
          {/* FILTRO DE CARGO (ASESOR / SUPERVISOR) */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-bold uppercase text-slate-400 mr-1">
              Cargo:
            </span>
            <button
              type="button"
              onClick={() => onChangeCargo('TODOS')}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer ${
                cargoFilter === 'TODOS'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => onChangeCargo('Asesor')}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer tabular-nums ${
                cargoFilter === 'Asesor'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-sky-50/70 text-sky-700 border-sky-200 hover:bg-sky-100'
              }`}
            >
              Asesor {byCargo ? `(${fmt(byCargo.Asesor.casos)})` : ''}
            </button>
            <button
              type="button"
              onClick={() => onChangeCargo('Supervisor')}
              className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition cursor-pointer tabular-nums ${
                cargoFilter === 'Supervisor'
                  ? 'bg-violet-600 text-white border-violet-600'
                  : 'bg-violet-50/70 text-violet-700 border-violet-200 hover:bg-violet-100'
              }`}
            >
              Supervisor {byCargo ? `(${fmt(byCargo.Supervisor.casos)})` : ''}
            </button>
          </div>

          {(summary?.byEstado?.length || 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-l border-slate-200 pl-4">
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