import React from 'react';
import { Search, Layers, ClipboardList, Download, Clock } from 'lucide-react';
import {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
} from '../types/tecnicos.types';

// === SEGMENTO: MATRIZ DE PRODUCTIVIDAD DE TÉCNICOS CON TODOS SUS ESTADOS ACTUALES ===
interface CuadrillasBoardProps {
  crews: CrewItem[];
  allStates: EstadoSummaryItem[];
  zonesList: string[];
  quickFilter: CrewQuickFilter;
  onChangeQuickFilter: (f: CrewQuickFilter) => void;
  zonaFilter: string;
  onChangeZona: (z: string) => void;
  localSearch: string;
  onChangeLocalSearch: (s: string) => void;
  layoutMode: 'TABLE' | 'CARDS';
  onChangeLayoutMode: (m: 'TABLE' | 'CARDS') => void;
  onSelectCrew: (crew: CrewItem) => void;
}

const STATE_BADGE: Record<CrewOperationalState, { label: string; cls: string }> = {
  SIN_MOVIMIENTO: { label: 'SIN MOVIMIENTO', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  PARADA: { label: 'PARADA', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  EN_EJECUCION: { label: 'EN RUTA / SITIO', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  COMPLETADA: { label: 'COMPLETADA', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  SOLO_QUIEBRES: { label: 'SOLO QUIEBRES', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  SIN_ASIGNAR: { label: 'BOLSA SIN TÉC.', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
};

const COL_TEXT_COLOR: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-extrabold',
  CURSO: 'text-sky-700 font-bold',
  PEND: 'text-indigo-700 font-bold',
  REGESTION: 'text-amber-700 font-bold',
  CANCEL: 'text-rose-600 font-semibold',
};

export function CuadrillasBoard({
  crews,
  allStates,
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
  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number | null) =>
    n === null || n === undefined ? '-' : `${n.toFixed(1).replace('.', ',')}%`;

  const totalsByState: Record<string, number> = {};
  let grandTotal = 0;
  let grandFin = 0;
  for (const c of crews) {
    grandTotal += c.total;
    grandFin += c.finalizadas;
    for (const st of allStates) {
      totalsByState[st.estado] = (totalsByState[st.estado] || 0) + Number(c.estados?.[st.estado] || 0);
    }
  }

  const handleExportCsv = () => {
    const headers = [
      'Tecnico / Cuadrilla',
      'Partner',
      'Sector Principal',
      'Condicion',
      'Total OTs',
      ...allStates.map((s) => s.estado),
      '% Efectividad',
      '% Avance',
    ];
    const lines = [headers.join(';')];
    for (const c of crews) {
      const row = [
        `"${c.cuadrilla.replace(/"/g, '""')}"`,
        `"${c.partner}"`,
        `"${c.zona}"`,
        STATE_BADGE[c.estado_operativo].label,
        c.total,
        ...allStates.map((s) => Number(c.estados?.[s.estado] || 0)),
        c.efectividad_pct,
        c.avance_pct,
      ];
      lines.push(row.join(';'));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Productividad_Tecnicos_Estados.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900">
            1. Productividad por Técnico / Cuadrilla (Todos los Estados Actuales)
          </h3>
          <p className="text-[11px] text-slate-400">
            Haz clic en cualquier técnico para inspeccionar todas sus órdenes actuales ({fmt(crews.length)} filas)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-52">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar técnico o partner..."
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
            <option value="TODAS">Todos los sectores</option>
            {zonesList.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer"
          >
            <Download size={12} /> Exportar CSV
          </button>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeLayoutMode('TABLE')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Matriz Estados
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode('CARDS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'CARDS' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Layers size={12} /> Tarjetas
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {[
          { id: 'TODAS' as CrewQuickFilter, label: 'Todos' },
          { id: 'EN_EJECUCION' as CrewQuickFilter, label: 'En Ruta / Sitio' },
          { id: 'SIN_MOVIMIENTO' as CrewQuickFilter, label: 'Sin Movimiento' },
          { id: 'PARADA' as CrewQuickFilter, label: 'Parados' },
          { id: 'COMPLETADA' as CrewQuickFilter, label: 'Carga Completada' },
          { id: 'SIN_ASIGNAR' as CrewQuickFilter, label: 'Bolsa Sin Técnico' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeQuickFilter(tab.id)}
            className={`px-2.5 py-1 rounded-xl font-bold text-[11px] transition cursor-pointer ${
              quickFilter === tab.id
                ? 'bg-[#FF5500] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {layoutMode === 'TABLE' ? (
        <div className="overflow-x-auto max-h-[560px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs min-w-[1100px]">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-left">Técnico / Cuadrilla</th>
                <th className="py-2.5 px-2.5 text-left">Partner / Sector</th>
                <th className="py-2.5 px-2 text-center">Condición</th>
                <th className="py-2.5 px-2.5 text-right bg-slate-100/80 text-slate-900">Total OTs</th>
                {allStates.map((st) => (
                  <th key={st.estado} className="py-2.5 px-2 text-right whitespace-nowrap">
                    {st.estado}
                  </th>
                ))}
                <th className="py-2.5 px-2.5 text-right">% Productividad</th>
                <th className="py-2.5 px-2.5 text-right">Inicio / Últ.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {crews.map((c) => {
                const st = STATE_BADGE[c.estado_operativo];
                return (
                  <tr
                    key={c.cuadrilla}
                    onClick={() => onSelectCrew(c)}
                    className={`hover:bg-orange-50/40 cursor-pointer transition ${
                      c.is_unassigned ? 'bg-violet-50/30' : ''
                    }`}
                  >
                    <td className="py-2.5 px-3 font-extrabold text-slate-900 max-w-[230px] truncate" title={c.cuadrilla}>
                      {c.cuadrilla}
                    </td>
                    <td className="py-2.5 px-2.5">
                      <div className="font-bold text-slate-800">{c.partner}</div>
                      <div className="text-[10px] text-slate-400 truncate max-w-[180px]">{c.zona}</div>
                    </td>
                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-black text-slate-900 bg-slate-50/70">
                      {fmt(c.total)}
                    </td>
                    {allStates.map((col) => {
                      const val = Number(c.estados?.[col.estado] || 0);
                      return (
                        <td
                          key={col.estado}
                          className={`py-2.5 px-2 text-right ${
                            val > 0 ? COL_TEXT_COLOR[col.category] : 'text-slate-300'
                          }`}
                        >
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <span className="font-black text-[#FF5500]">{pct(c.efectividad_pct)}</span>
                      <span className="text-[10px] text-slate-400 block">Avance {pct(c.avance_pct)}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-[10.5px] text-slate-600 whitespace-nowrap">
                      {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {crews.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-900 text-white font-extrabold text-xs tabular-nums">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 text-left uppercase text-[10.5px]">
                    Total Filtrado ({fmt(crews.length)} filas)
                  </td>
                  <td className="py-2.5 px-2.5 text-right">{fmt(grandTotal)}</td>
                  {allStates.map((st) => (
                    <td key={st.estado} className="py-2.5 px-2 text-right">
                      {fmt(totalsByState[st.estado] || 0)}
                    </td>
                  ))}
                  <td className="py-2.5 px-2.5 text-right text-amber-300">
                    {grandTotal > 0 ? pct((grandFin / grandTotal) * 100) : '0,0%'}
                  </td>
                  <td className="py-2.5 px-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 max-h-[560px] overflow-y-auto pr-1">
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
                    <div className="font-extrabold text-xs text-slate-900 truncate">{c.cuadrilla}</div>
                    <div className="text-[10.5px] text-slate-500 font-semibold truncate">
                      {c.partner} • {c.zona}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border shrink-0 ${st.cls}`}>
                    {st.label}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10.5px] tabular-nums">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-extrabold">
                    Total: {c.total}
                  </span>
                  {allStates.map((s) => {
                    const cnt = Number(c.estados?.[s.estado] || 0);
                    if (cnt === 0) return null;
                    return (
                      <span
                        key={s.estado}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-bold"
                      >
                        {s.estado}: {cnt}
                      </span>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[10.5px] tabular-nums">
                  <span>
                    Productividad: <strong className="text-[#FF5500]">{pct(c.efectividad_pct)}</strong>
                  </span>
                  <span className="text-slate-500 inline-flex items-center gap-1">
                    <Clock size={11} /> {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}