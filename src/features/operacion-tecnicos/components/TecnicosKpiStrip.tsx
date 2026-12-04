import React from 'react';
import {
  Users,
  UserX,
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  TrendingUp,
} from 'lucide-react';
import { CrewQuickFilter, TecnicosKpis } from '../types/tecnicos.types';

// === SEGMENTO: 6 TARJETAS EJECUTIVAS INTERACTIVAS DE PULSO TÉCNICO ===
interface TecnicosKpiStripProps {
  kpis?: TecnicosKpis;
  quickFilter: CrewQuickFilter;
  onSelectFilter: (filter: CrewQuickFilter) => void;
}

export function TecnicosKpiStrip({
  kpis,
  quickFilter,
  onSelectFilter,
}: TecnicosKpiStripProps) {
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number) => `${Number(n || 0).toFixed(1).replace('.', ',')}%`;

  const toggle = (target: CrewQuickFilter) =>
    onSelectFilter(quickFilter === target ? 'TODAS' : target);

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
      {/* 1. Asistencia y Cuadrillas con Carga */}
      <button
        type="button"
        onClick={() => onSelectFilter('TODAS')}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          quickFilter === 'TODAS' ? 'border-[#FF5500] ring-2 ring-orange-100' : 'border-slate-100 hover:border-slate-200'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-600">
          <span>Asistencia Cuadrillas</span>
          <Users size={16} className="text-[#FF5500] shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline gap-2">
          <span className="text-2xl font-black text-slate-900 tabular-nums">
            {fmt(kpis?.cuadrillas_asistencia)}
          </span>
          <span className="text-xs text-slate-400 font-bold">
            / {fmt(kpis?.cuadrillas_con_carga)}
          </span>
          <span className="ml-auto px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
            {pct(kpis?.asistencia_pct)}
          </span>
        </div>
        <div className="text-[10.5px] text-slate-400 mt-1">
          Con actividad sobre carga asignada
        </div>
      </button>

      {/* 2. Sin Movimiento (No inicia nada teniendo carga) */}
      <button
        type="button"
        onClick={() => toggle('SIN_MOVIMIENTO')}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          quickFilter === 'SIN_MOVIMIENTO'
            ? 'border-rose-500 ring-2 ring-rose-100'
            : 'border-slate-100 hover:border-rose-200'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold text-rose-700">
          <span>Sin Movimiento (Carga)</span>
          <UserX size={16} className="text-rose-600 shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-rose-700 tabular-nums">
            {fmt(kpis?.cuadrillas_sin_movimiento)}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-50 text-rose-700 border border-rose-200">
            {fmt(kpis?.ordenes_retenidas_sin_mov)} OTs retenidas
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          No inician ninguna orden asignada
        </div>
      </button>

      {/* 3. Cuadrillas Paradas */}
      <button
        type="button"
        onClick={() => toggle('PARADA')}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          quickFilter === 'PARADA'
            ? 'border-amber-500 ring-2 ring-amber-100'
            : 'border-slate-100 hover:border-amber-200'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold text-amber-700">
          <span>Cuadrillas Paradas</span>
          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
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
          Detenidas con órdenes aún pendientes
        </div>
      </button>

      {/* 4. Cumplimiento Primer Tramo */}
      <button
        type="button"
        onClick={() => toggle('INCUMPLE_PRIMER_TRAMO')}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          quickFilter === 'INCUMPLE_PRIMER_TRAMO'
            ? 'border-indigo-500 ring-2 ring-indigo-100'
            : 'border-slate-100 hover:border-indigo-200'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold text-indigo-700">
          <span>Cumplimiento 1er Tramo</span>
          <CalendarClock size={16} className="text-indigo-600 shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-slate-900 tabular-nums">
            {pct(kpis?.primer_tramo_pct)}
          </span>
          <span className="text-[10.5px] font-bold text-indigo-700">
            {fmt(kpis?.primer_tramo_cumple)}/{fmt(kpis?.primer_tramo_eval)}
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          Puntualidad en arranque mañana
        </div>
      </button>

      {/* 5. Cumplimiento Órdenes (Llegada vs Orden en Tramo) */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700">
          <span>Llegada en Tramo</span>
          <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-slate-900 tabular-nums">
            {pct(kpis?.cumplimiento_tramo_pct)}
          </span>
          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">
            {fmt(kpis?.tramo_cumple)} en tramo
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          {fmt(kpis?.tramo_fuera)} tarde • {fmt(kpis?.tramo_vencido)} vencidas
        </div>
      </div>

      {/* 6. Avance Global de Cuadrillas */}
      <button
        type="button"
        onClick={() => toggle('COMPLETADA')}
        className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
          quickFilter === 'COMPLETADA'
            ? 'border-emerald-500 ring-2 ring-emerald-100'
            : 'border-slate-100 hover:border-emerald-200'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
          <span>Avance de Carga</span>
          <TrendingUp size={16} className="text-[#FF5500] shrink-0" />
        </div>
        <div className="mt-2 flex items-baseline justify-between">
          <span className="text-2xl font-black text-[#FF5500] tabular-nums">
            {pct(kpis?.avance_global_pct)}
          </span>
          <span className="text-[10.5px] font-bold text-slate-600">
            {kpis?.prod_fin_por_cuadrilla ?? 0} fin/cuad
          </span>
        </div>
        <div className="text-[10.5px] text-slate-500 mt-1">
          {fmt(kpis?.total_finalizadas)} fin • {fmt(kpis?.total_agendadas)} pend
        </div>
      </button>
    </div>
  );
}