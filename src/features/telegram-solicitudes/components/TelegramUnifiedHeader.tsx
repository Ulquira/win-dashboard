import { CheckCircle2, Database, Layers, RotateCcw, Calendar } from 'lucide-react';
import type {
  TelegramOriginFilter,
  TelegramSummaryResponse,
  TelegramTableName,
} from '../types/telegram.types';

// === SEGMENTO: TARJETAS DE UNIVERSO UNIFICADO Y FILTROS RÁPIDOS DE ESTADO / TIPO ===
interface TelegramUnifiedHeaderProps {
  summary?: TelegramSummaryResponse;
  loadingSummary: boolean;
  origen: TelegramOriginFilter;
  onSelectOrigen: (o: TelegramOriginFilter) => void;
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
  origen,
  onSelectOrigen,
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
  const tables = summary?.tables || [];

  return (
    <div className="space-y-4">
      {/* === SEGMENTO: BANNER DE CONEXIÓN Y SELECTOR DE FECHAS OPCIONAL === */}
      <div className="bg-white border border-slate-100 rounded-2xl px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
            <CheckCircle2 size={12} />
            SQL Server Unificado (3 tablas)
          </span>
          <span className="text-slate-600 font-medium">
            Base: <strong className="text-slate-900">{summary?.database || 'telegram-bot-db_Copiar'}</strong>
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar filtros
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-[11px] text-slate-600">
            <Calendar size={12} className="text-[#FF5500]" />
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

      {/* === SEGMENTO: 4 TARJETAS (BASE UNIFICADA + 3 TABLAS FUENTE) === */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <button
          type="button"
          onClick={() => onSelectOrigen('ALL')}
          className={`text-left rounded-2xl p-4 border transition cursor-pointer flex flex-col justify-between gap-2 ${
            origen === 'ALL'
              ? 'bg-[#FFF0E5]/80 border-[#FF5500] ring-2 ring-orange-100 shadow-sm'
              : 'bg-white border-slate-100 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
              <Layers size={14} className="text-[#FF5500]" />
              Consolidado Total
            </span>
            <span className="px-2 py-0.5 rounded-full bg-[#FF5500] text-white text-[10px] font-bold">
              UNION ALL
            </span>
          </div>
          <div className="flex items-baseline justify-between pt-1">
            <span className="text-2xl font-black text-[#FF5500] tabular-nums">
              {loadingSummary && !summary ? '...' : fmt(summary?.unifiedTotal)}
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              {summary?.unifiedColumns?.length ?? 0} cols homologadas
            </span>
          </div>
        </button>

        {(['solicitudes3', 'solicitudes2', 'solicitudes'] as TelegramTableName[]).map((tblName) => {
          const meta = tables.find((t) => t.table === tblName);
          const isSelected = origen === tblName;
          return (
            <button
              key={tblName}
              type="button"
              onClick={() => onSelectOrigen(isSelected ? 'ALL' : tblName)}
              className={`text-left rounded-2xl p-4 border transition cursor-pointer flex flex-col justify-between gap-2 ${
                isSelected
                  ? 'bg-[#FFF0E5]/70 border-[#FF5500] ring-2 ring-orange-100 shadow-sm'
                  : 'bg-white border-slate-100 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Database size={13} className={isSelected ? 'text-[#FF5500]' : 'text-slate-400'} />
                  dbo.{tblName}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">
                  {meta?.columnsCount ?? 0} cols
                </span>
              </div>
              <div className="flex items-baseline justify-between pt-1">
                <span className="text-2xl font-black text-slate-900 tabular-nums">
                  {loadingSummary && !meta ? '...' : fmt(meta?.total)}
                </span>
                <span className="text-[11px] text-slate-500">registros</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* === SEGMENTO: PÍLDORAS DE DISTRIBUCIÓN POR ESTADO Y TIPO DE SOLICITUD === */}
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