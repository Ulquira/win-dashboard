import { ClipboardList, CheckCircle2, Clock, Users } from 'lucide-react';
import type {
  TelegramAnalyticsKpis,
  TelegramCargoFilter,
  TelegramHoraMetric,
} from '../types/telegram.types';
import { formatDurationSeconds } from '../utils/contextParser';

// === SEGMENTO: TARJETAS KPI ADAPTATIVAS SEGÚN FILTRO DE CARGO ===
interface TelegramKpiCardsProps {
  kpis?: TelegramAnalyticsKpis;
  byHora: TelegramHoraMetric[];
  cargoFilter?: TelegramCargoFilter;
  loading: boolean;
}

export function TelegramKpiCards({
  kpis,
  byHora,
  cargoFilter = 'TODOS',
  loading,
}: TelegramKpiCardsProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const total = kpis?.totalSolicitudes || 0;
  const atendidas = kpis?.atendidasAsesor || 0;
  const asesoresActivos = kpis?.asesoresActivos || 0;
  const atendidasPct = total > 0 ? ((atendidas / total) * 100).toFixed(1) : '0.0';
  const promPorAsesor = asesoresActivos > 0 ? (atendidas / asesoresActivos).toFixed(1) : '0.0';

  const rolePlural =
    cargoFilter === 'Supervisor'
      ? 'Supervisores'
      : cargoFilter === 'Asesor'
        ? 'Asesores'
        : 'Personal';
  const roleSingular =
    cargoFilter === 'Supervisor' ? 'supervisor' : 'asesor';

  const maxConcurrentHour = byHora.reduce<TelegramHoraMetric | null>((best, cur) => {
    if (cur.asesoresActivos <= 0) return best;
    if (!best || cur.asesoresActivos > best.asesoresActivos) return cur;
    return best;
  }, null);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {/* KPI 1: SOLICITUDES FILTRADAS */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span>Solicitudes Filtradas</span>
          <ClipboardList size={16} className="text-[#FF5500]" />
        </div>
        <div className="mt-2 text-2xl font-black text-slate-900 tabular-nums">
          {loading && !kpis ? '...' : fmt(total)}
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          Autoaprob. Bot: <strong className="text-emerald-700">{fmt(kpis?.autoaprobadas)}</strong> (
          {kpis?.autoaprobacionPct ?? 0}%) • Sin asesor: <strong>{fmt(kpis?.sinAsesor)}</strong>
        </div>
      </div>

      {/* KPI 2: CASOS ATENDIDOS */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
          <span>Casos Atendidos ({rolePlural})</span>
          <CheckCircle2 size={16} className="text-sky-600" />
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
          Tramo pico: <strong>{kpis?.peakHour?.label || '-'}</strong> (
          {fmt(kpis?.peakHour?.total)} sol.)
        </div>
      </div>

      {/* KPI 3: TIEMPO PROMEDIO ATENCIÓN (TMO) */}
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
          Demoras &gt; 15 min / alertas:{' '}
          <strong className="text-rose-600">{fmt(kpis?.alertas15Min)}</strong>
        </div>
      </div>

      {/* KPI 4: CANTIDAD DE ASESORES / SUPERVISORES */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-700">
          <span>
            Cantidad de {cargoFilter === 'TODOS' ? 'Asesores / Sup.' : rolePlural}
          </span>
          <Users size={16} className="text-indigo-600" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-indigo-700 tabular-nums">
            {loading && !kpis ? '...' : fmt(asesoresActivos)}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 tabular-nums">
            {promPorAsesor} casos / {roleSingular}
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          {maxConcurrentHour
            ? `Máx. simultáneos: ${maxConcurrentHour.asesoresActivos} en ${maxConcurrentHour.shortLabel || maxConcurrentHour.label}`
            : 'Sin personal activo en este filtro'}
        </div>
      </div>
    </div>
  );
}