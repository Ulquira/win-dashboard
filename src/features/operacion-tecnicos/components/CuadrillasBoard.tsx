import React from 'react';
import { Search, Layers, ClipboardList, AlertCircle, Clock } from 'lucide-react';
import { CrewItem, CrewOperationalState, CrewQuickFilter } from '../types/tecnicos.types';

// === SEGMENTO: TABLERO TÁCTICO DE CUADRILLAS (MODO TARJETAS Y MODO TABLA) ===
interface CuadrillasBoardProps {
  crews: CrewItem[];
  zonesList: string[];
  quickFilter: CrewQuickFilter;
  onChangeQuickFilter: (f: CrewQuickFilter) => void;
  zonaFilter: string;
  onChangeZona: (z: string) => void;
  localSearch: string;
  onChangeLocalSearch: (s: string) => void;
  layoutMode: 'CARDS' | 'TABLE';
  onChangeLayoutMode: (m: 'CARDS' | 'TABLE') => void;
  onSelectCrew: (crew: CrewItem) => void;
}

const STATE_BADGE: Record<CrewOperationalState, { label: string; cls: string }> = {
  SIN_MOVIMIENTO: { label: 'SIN MOVIMIENTO', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  PARADA: { label: 'PARADA', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  EN_EJECUCION: { label: 'EN RUTA / SITIO', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  COMPLETADA: { label: 'COMPLETADA', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  SOLO_QUIEBRES: { label: 'SOLO QUIEBRES', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
};

export function CuadrillasBoard({
  crews,
  zonesList,
  quickFilter,
  onChangeQuickFilter,
  zonaFilter,
  onChangeZona,
  localSearch,
  onChangeLocalSearch,
  layoutMode,
  onChangeLayoutMode,
  onSelectCrew,
}: CuadrillasBoardProps) {
  const pct = (n?: number | null) =>
    n === null || n === undefined ? '-' : `${n.toFixed(1).replace('.', ',')}%`;

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* BARRA DE HERRAMIENTAS DE CUADRILLAS */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'TODAS' as CrewQuickFilter, label: 'Todas' },
            { id: 'SIN_MOVIMIENTO' as CrewQuickFilter, label: '🔴 Sin Movimiento' },
            { id: 'PARADA' as CrewQuickFilter, label: '🟠 Paradas' },
            { id: 'EN_EJECUCION' as CrewQuickFilter, label: '🔵 En Ejecución' },
            { id: 'COMPLETADA' as CrewQuickFilter, label: '🟢 Completadas' },
            { id: 'INCUMPLE_PRIMER_TRAMO' as CrewQuickFilter, label: '⏱️ Falla 1er Tramo' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeQuickFilter(tab.id)}
              className={`px-2.5 py-1.5 rounded-xl font-bold text-[11px] transition cursor-pointer ${
                quickFilter === tab.id
                  ? 'bg-[#FF5500] text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-48">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Filtrar cuadrilla..."
              value={localSearch}
              onChange={(e) => onChangeLocalSearch(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
            />
          </div>

          <select
            value={zonaFilter}
            onChange={(e) => onChangeZona(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:border-[#FF5500]"
          >
            <option value="TODAS">Todas las zonas</option>
            {zonesList.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeLayoutMode('CARDS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'CARDS' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Layers size={12} /> Tarjetas
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode('TABLE')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Tabla
            </button>
          </div>
        </div>
      </div>

      {/* VISTA TARJETAS MEJORADA PARA CUADRILLAS */}
      {layoutMode === 'CARDS' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 max-h-[620px] overflow-y-auto pr-1">
          {crews.map((c) => {
            const st = STATE_BADGE[c.estado_operativo];
            return (
              <div
                key={c.cuadrilla}
                onClick={() => onSelectCrew(c)}
                className="border border-slate-200/80 hover:border-[#FF5500] rounded-2xl p-4 bg-white hover:shadow-md transition cursor-pointer space-y-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-xs text-slate-900 truncate" title={c.cuadrilla}>
                      {c.cuadrilla}
                    </div>
                    <div className="text-[10.5px] text-slate-500 font-semibold truncate">
                      {c.partner} • {c.zona}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border shrink-0 ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                {c.motivo_parada && (
                  <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50/70 border border-rose-200/70 text-[10.5px] text-rose-800 font-semibold">
                    <AlertCircle size={12} className="shrink-0 text-rose-600" />
                    <span className="truncate" title={c.motivo_parada}>{c.motivo_parada}</span>
                  </div>
                )}

                {/* Barra de Avance Multicolor */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[10.5px] font-bold">
                    <span className="text-slate-600">
                      Avance: <strong className="text-slate-900">{pct(c.avance_pct)}</strong>
                    </span>
                    <span className="tabular-nums text-slate-500">
                      <strong className="text-emerald-700">{c.finalizadas} fin</strong> •{' '}
                      <strong className="text-sky-700">{c.en_curso} ruta</strong> •{' '}
                      <strong className="text-amber-700">{c.agendadas} pend</strong>
                    </span>
                  </div>
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    <div className="bg-emerald-500 h-full" style={{ width: `${(c.finalizadas / c.total) * 100}%` }} />
                    <div className="bg-sky-500 h-full" style={{ width: `${(c.en_curso / c.total) * 100}%` }} />
                    <div className="bg-rose-400 h-full" style={{ width: `${(c.canceladas / c.total) * 100}%` }} />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[10.5px] tabular-nums">
                  <div>
                    <span className="text-slate-400 block">1er Tramo</span>
                    <strong className="text-indigo-700">{pct(c.primer_tramo_pct)}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block">En Tramo</span>
                    <strong className="text-emerald-700">{pct(c.tramo_pct)}</strong>
                  </div>
                  <div className="text-right">
                    <span className="text-slate-400 block">1er Inicio / Últ.</span>
                    <strong className="text-slate-700 inline-flex items-center gap-0.5">
                      <Clock size={10} /> {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
                    </strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VISTA TABLA DETALLADA */
        <div className="overflow-x-auto max-h-[620px]">
          <table className="w-full text-xs min-w-[1050px]">
            <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-2.5 text-left">Cuadrilla</th>
                <th className="py-2.5 px-2 text-left">Partner / Zona</th>
                <th className="py-2.5 px-2 text-center">Estado</th>
                <th className="py-2.5 px-2 text-center">Carga (Fin / Ruta / Pend / Canc)</th>
                <th className="py-2.5 px-2 text-right">% Avance</th>
                <th className="py-2.5 px-2 text-right">1er Tramo</th>
                <th className="py-2.5 px-2 text-right">Llegada en Tramo</th>
                <th className="py-2.5 px-2.5 text-left">Diagnóstico / Actividad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {crews.map((c) => {
                const st = STATE_BADGE[c.estado_operativo];
                return (
                  <tr
                    key={c.cuadrilla}
                    onClick={() => onSelectCrew(c)}
                    className="hover:bg-slate-50 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-2.5 font-extrabold text-slate-900">{c.cuadrilla}</td>
                    <td className="py-2.5 px-2 text-slate-600">
                      <div className="font-bold text-slate-800">{c.partner}</div>
                      <div className="text-[10px] text-slate-400">{c.zona}</div>
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center font-semibold">
                      <span className="font-black text-slate-900">{c.total}</span>:{' '}
                      <span className="text-emerald-700">{c.finalizadas}</span> /{' '}
                      <span className="text-sky-700">{c.en_curso}</span> /{' '}
                      <span className="text-amber-700">{c.agendadas}</span> /{' '}
                      <span className="text-rose-600">{c.canceladas}</span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-black text-[#FF5500]">{pct(c.avance_pct)}</td>
                    <td className="py-2.5 px-2 text-right font-bold text-indigo-700">{pct(c.primer_tramo_pct)}</td>
                    <td className="py-2.5 px-2 text-right font-bold text-emerald-700">{pct(c.tramo_pct)}</td>
                    <td className="py-2.5 px-2.5 text-[11px] text-slate-600 max-w-[260px] truncate">
                      {c.motivo_parada || `Inicio ${c.primer_inicio_hm || '-'} • Últ. ${c.ultima_actividad_hm || '-'}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {crews.length === 0 && (
        <div className="py-10 text-center text-xs text-slate-400">
          No se encontraron cuadrillas con los filtros seleccionados.
        </div>
      )}
    </div>
  );
}