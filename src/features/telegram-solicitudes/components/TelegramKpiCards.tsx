import { ClipboardList, Users, Clock, Flame } from 'lucide-react';
import type { TelegramAnalyticsKpis } from '../types/telegram.types';
import { formatDurationSeconds } from '../utils/contextParser';

// === SEGMENTO: TARJETAS KPI DEL PANEL DE CONTROL DE ASESORES Y HORAS PICO ===
interface TelegramKpiCardsProps {
  kpis?: TelegramAnalyticsKpis;
  loading: boolean;
  selectedHora: number | null;
  onSelectPeakHour: (hora: number) => void;
}

export function TelegramKpiCards({
  kpis,
  loading,
  selectedHora,
  onSelectPeakHour,
}: TelegramKpiCardsProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const total = kpis?.totalSolicitudes || 0;
  const atendidas = kpis?.atendidasAsesor || 0;
  const atendidasPct = total > 0 ? ((atendidas / total) * 100).toFixed(1) : '0.0';
  const peak = kpis?.peakHour || null;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {/* KPI 1: VOLUMEN TOTAL DE SOLICITUDES */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span>Solicitudes Filtradas</span>
          <ClipboardList size={16} className="text-[#FF5500]" />
        </div>
        <div className="mt-2 text-2xl font-black text-slate-900 tabular-nums">
          {loading && !kpis ? '...' : fmt(total)}
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          Autoaprob. Bot: <strong>{fmt(kpis?.autoaprobadas)}</strong> • Sin asesor:{' '}
          <strong>{fmt(kpis?.sinAsesor)}</strong>
        </div>
      </div>

      {/* KPI 2: CASOS ATENDIDOS POR ASESOR */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span>Casos Atendidos (Asesores)</span>
          <Users size={16} className="text-sky-600" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-slate-900 tabular-nums">
            {loading && !kpis ? '...' : fmt(atendidas)}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200">
            {atendidasPct}% del total
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          <strong>{fmt(kpis?.asesoresActivos)}</strong> asesores activos • Prom:{' '}
          <strong>
            {kpis?.asesoresActivos ? (atendidas / kpis.asesoresActivos).toFixed(1) : '0'}
          </strong>{' '}
          casos/asesor
        </div>
      </div>

      {/* KPI 3: TIEMPO PROMEDIO POR CASO */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span>Tiempo Promedio Atención</span>
          <Clock size={16} className="text-emerald-600" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-emerald-700 tabular-nums">
            {loading && !kpis ? '...' : formatDurationSeconds(kpis?.avgRespuestaSeg)}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
            {kpis?.sla5MinPct ?? 0}% ≤ 5 min
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          Demoras &gt; 15 min / alertas: <strong className="text-rose-600">{fmt(kpis?.alertas15Min)}</strong>
        </div>
      </div>

      {/* KPI 4: HORA PICO PRINCIPAL (INTERACTIVA) */}
      <button
        type="button"
        disabled={!peak}
        onClick={() => peak && onSelectPeakHour(peak.hora)}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          peak && selectedHora === peak.hora
            ? 'border-[#FF5500] ring-2 ring-orange-100 bg-[#FFF0E5]/30'
            : 'border-slate-100 hover:border-orange-300'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold text-[#FF5500]">
          <span>Hora Pico Detectada</span>
          <Flame size={16} className="text-[#FF5500]" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-xl font-black text-slate-900 tabular-nums">
            {peak ? peak.label : 'Sin datos'}
          </span>
          {peak && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FFF0E5] text-[#FF5500]">
              {peak.pct}%
            </span>
          )}
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          {peak
            ? `${fmt(peak.total)} solicitudes en la hora • Clic para filtrar`
            : 'Selecciona un rango con registros'}
        </div>
      </button>
    </div>
  );
}