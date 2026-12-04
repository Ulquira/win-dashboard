import React from 'react';
import {
  ClipboardList,
  Users,
  TrendingUp,
  CheckCircle2,
  UserX,
  AlertTriangle,
} from 'lucide-react';
import {
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
  TecnicosKpis,
} from '../types/tecnicos.types';

// === SEGMENTO: KPIS DE PRODUCTIVIDAD Y BARRA COMPLETA DE TODOS LOS ESTADOS OT ===
interface TecnicosKpiStripProps {
  kpis?: TecnicosKpis;
  allStates: EstadoSummaryItem[];
  quickFilter: CrewQuickFilter;
  estadoFilter: string;
  onSelectFilter: (filter: CrewQuickFilter) => void;
  onSelectEstado: (estado: string) => void;
}

const CAT_STYLES: Record<EstadoCategory, { pill: string; bar: string }> = {
  FIN: { pill: 'bg-emerald-50 text-emerald-800 border-emerald-200', bar: 'bg-emerald-500' },
  CURSO: { pill: 'bg-sky-50 text-sky-800 border-sky-200', bar: 'bg-sky-500' },
  PEND: { pill: 'bg-indigo-50 text-indigo-800 border-indigo-200', bar: 'bg-indigo-500' },
  REGESTION: { pill: 'bg-amber-50 text-amber-800 border-amber-200', bar: 'bg-amber-500' },
  CANCEL: { pill: 'bg-rose-50 text-rose-800 border-rose-200', bar: 'bg-rose-500' },
};

export function TecnicosKpiStrip({
  kpis,
  allStates,
  quickFilter,
  estadoFilter,
  onSelectFilter,
  onSelectEstado,
}: TecnicosKpiStripProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number) => `${Number(n || 0).toFixed(1).replace('.', ',')}%`;
  const toggleQuick = (target: CrewQuickFilter) =>
    onSelectFilter(quickFilter === target ? 'TODAS' : target);

  return (
    <div className="space-y-4">
      {/* 1. 6 KPIS EJECUTIVOS DE PRODUCTIVIDAD DE CAMPO (CERO WSP) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
        <button
          type="button"
          onClick={() => onSelectFilter('TODAS')}
          className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
            quickFilter === 'TODAS' ? 'border-[#FF5500] ring-2 ring-orange-100' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
            <span>Total Órdenes Carga</span>
            <ClipboardList size={16} className="text-[#FF5500]" />
          </div>
          <div className="mt-2 text-2xl font-black text-slate-900 tabular-nums">
            {fmt(kpis?.total_ordenes)}
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            {fmt(kpis?.ordenes_asignadas)} con téc. • {fmt(kpis?.ordenes_sin_asignar)} sin asignar
          </div>
        </button>

        <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
            <span>Técnicos / Cuadrillas</span>
            <Users size={16} className="text-sky-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-slate-900 tabular-nums">
              {fmt(kpis?.cuadrillas_con_carga)}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
              {pct(kpis?.asistencia_pct)} activos
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            {fmt(kpis?.sectores_activos)} sectores • {fmt(kpis?.partners_activos)} partners
          </div>
        </div>

        <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
          <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
            <span>Productividad / Técnico</span>
            <TrendingUp size={16} className="text-[#FF5500]" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-[#FF5500] tabular-nums">
              {kpis?.prod_fin_por_tecnico ?? 0}
            </span>
            <span className="text-[10.5px] font-bold text-slate-600">
              fin / téc
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            Carga media: <strong>{kpis?.prod_carga_por_tecnico ?? 0}</strong> OTs por técnico
          </div>
        </div>

        <button
          type="button"
          onClick={() => toggleQuick('COMPLETADA')}
          className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
            quickFilter === 'COMPLETADA' ? 'border-emerald-500 ring-2 ring-emerald-100' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
            <span>Efectividad (Finalizadas)</span>
            <CheckCircle2 size={16} className="text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-emerald-700 tabular-nums">
              {fmt(kpis?.total_finalizadas)}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
              {pct(kpis?.efectividad_global_pct)}
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            Avance total gestión: {pct(kpis?.avance_global_pct)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => toggleQuick('SIN_MOVIMIENTO')}
          className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
            quickFilter === 'SIN_MOVIMIENTO' ? 'border-rose-500 ring-2 ring-rose-100' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-rose-700">
            <span>Téc. Sin Movimiento</span>
            <UserX size={16} className="text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-rose-700 tabular-nums">
              {fmt(kpis?.cuadrillas_sin_movimiento)}
            </span>
            <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700">
              {fmt(kpis?.ordenes_retenidas_sin_mov)} OTs
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            Con carga pendiente sin iniciar
          </div>
        </button>

        <button
          type="button"
          onClick={() => toggleQuick('PARADA')}
          className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
            quickFilter === 'PARADA' ? 'border-amber-500 ring-2 ring-amber-100' : 'border-slate-100'
          }`}
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-amber-700">
            <span>Téc. Parados / En Ruta</span>
            <AlertTriangle size={16} className="text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-black text-amber-700 tabular-nums">
              {fmt(kpis?.cuadrillas_paradas)}
            </span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-sky-50 text-sky-700">
              {fmt(kpis?.cuadrillas_en_ejecucion)} en ruta
            </span>
          </div>
          <div className="text-[10.5px] text-slate-500 mt-1">
            {fmt(kpis?.total_agendadas)} pend. • {fmt(kpis?.total_regestion)} regestión
          </div>
        </button>
      </div>

      {/* 2. DISTRIBUCIÓN COMPLETA DE TODOS LOS ESTADOS OT ACTUALES (CLICABLES) */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-extrabold text-slate-900">
            Todos los Estados de Órdenes Actuales ({allStates.length} estados detectados)
          </div>
          {estadoFilter !== 'TODOS' && (
            <button
              type="button"
              onClick={() => onSelectEstado('TODOS')}
              className="px-2.5 py-1 rounded-lg bg-[#FFF0E5] text-[#FF5500] font-bold text-[11px] cursor-pointer"
            >
              Estado activo: {estadoFilter} ✕
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {allStates.map((st) => {
            const style = CAT_STYLES[st.category] || CAT_STYLES.PEND;
            const active = estadoFilter === st.estado;
            return (
              <button
                key={st.estado}
                type="button"
                onClick={() => onSelectEstado(active ? 'TODOS' : st.estado)}
                className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                  active
                    ? 'border-[#FF5500] ring-2 ring-orange-100 bg-[#FFF0E5]/40'
                    : `${style.pill} hover:opacity-90`
                }`}
              >
                <div className="text-[10.5px] font-extrabold uppercase truncate" title={st.estado}>
                  {st.estado}
                </div>
                <div className="mt-1 flex items-baseline justify-between tabular-nums">
                  <span className="text-lg font-black text-slate-900">{fmt(st.total)}</span>
                  <span className="text-[11px] font-extrabold">{pct(st.pct)}</span>
                </div>
                <div className="w-full h-1.5 bg-white/80 rounded-full overflow-hidden mt-1.5">
                  <div className={`h-full ${style.bar}`} style={{ width: `${Math.min(100, st.pct)}%` }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}