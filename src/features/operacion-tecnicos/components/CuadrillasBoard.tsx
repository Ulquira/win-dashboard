import React, { useState, useMemo } from 'react';
import {
  Search,
  Layers,
  ClipboardList,
  Download,
  Clock,
  AlertTriangle,
  Filter,
} from 'lucide-react';
import {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
} from '../types/tecnicos.types';

// === SEGMENTO: TIPOS Y CONSTANTES DE PRESENTACIÓN COMPACTA ===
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
  SIN_MOVIMIENTO: { label: 'SIN MOV.', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  PARADA: { label: 'PARADA', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  EN_EJECUCION: { label: 'EN RUTA', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  COMPLETADA: { label: 'COMPLETA', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  SOLO_QUIEBRES: { label: 'QUIEBRES', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  SIN_ASIGNAR: { label: 'SIN TÉC.', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
};

const COL_TEXT_COLOR: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-semibold',
  CURSO: 'text-sky-700 font-medium',
  PEND: 'text-indigo-700 font-medium',
  REGESTION: 'text-amber-700 font-medium',
  CANCEL: 'text-rose-600 font-medium',
};

function shortHeaderLabel(raw: string): string {
  const up = String(raw || '').trim().toUpperCase();
  if (up.includes('FINALIZ')) return 'Fin.';
  if (up.includes('INICIAD')) return 'Inic.';
  if (up.includes('CAMINO')) return 'Camino';
  if (up.includes('AGEND')) return 'Agend.';
  if (up.includes('PEND')) return 'Pend.';
  if (up.includes('REGEST')) return 'Regest.';
  if (up.includes('CANCEL')) return 'Canc.';
  return raw.length > 10 ? `${raw.slice(0, 9)}.` : raw;
}

// === SEGMENTO: TABLERO DE PRODUCTIVIDAD CON FILTROS POR COLUMNA Y ALERTA >2 CANCELADAS ===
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
  const [colPartner, setColPartner] = useState<string>('TODOS');
  const [colCondicion, setColCondicion] = useState<string>('TODOS');
  const [colMinTotal, setColMinTotal] = useState<string>('');
  const [onlyCancelAlert, setOnlyCancelAlert] = useState<boolean>(false);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number | null) =>
    n === null || n === undefined ? '-' : `${n.toFixed(1).replace('.', ',')}%`;

  const partnerOptions = useMemo(() => {
    const s = new Set<string>();
    for (const c of crews) {
      if (c.partner) s.add(c.partner);
    }
    return Array.from(s).sort();
  }, [crews]);

  const visibleCrews = useMemo(() => {
    const minTot = Number(colMinTotal || 0);
    return crews.filter((c) => {
      if (colPartner !== 'TODOS' && c.partner !== colPartner) return false;
      if (colCondicion !== 'TODOS' && c.estado_operativo !== colCondicion) return false;
      if (minTot > 0 && c.total < minTot) return false;
      if (onlyCancelAlert && c.canceladas <= 2) return false;
      return true;
    });
  }, [crews, colPartner, colCondicion, colMinTotal, onlyCancelAlert]);

  const cancelAlertCount = useMemo(
    () => crews.filter((c) => c.canceladas > 2).length,
    [crews]
  );

  const totalsByState: Record<string, number> = {};
  let grandTotal = 0;
  let grandFin = 0;
  for (const c of visibleCrews) {
    grandTotal += c.total;
    grandFin += c.finalizadas;
    for (const st of allStates) {
      totalsByState[st.estado] =
        (totalsByState[st.estado] || 0) + Number(c.estados?.[st.estado] || 0);
    }
  }

  const handleExportCsv = () => {
    const headers = [
      'Cuadrilla',
      'Partner',
      'Sector',
      'Estado',
      'Alerta >2 Canc.',
      'Total',
      ...allStates.map((s) => s.estado),
      '% Prod.',
      '% Avance',
    ];
    const lines = [headers.join(';')];
    for (const c of visibleCrews) {
      const row = [
        `"${c.cuadrilla.replace(/"/g, '""')}"`,
        `"${c.partner}"`,
        `"${c.zona}"`,
        STATE_BADGE[c.estado_operativo].label,
        c.canceladas > 2 ? 'SI' : 'NO',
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
    a.download = `Productividad_Cuadrillas.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* === SEGMENTO: CABECERA COMPACTA Y CONTROLES === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex items-center gap-2.5">
          <h3 className="text-sm font-bold text-slate-900">
            Productividad Técnicos ({fmt(visibleCrews.length)})
          </h3>
          {cancelAlertCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyCancelAlert((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-semibold border transition cursor-pointer ${
                onlyCancelAlert
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
              }`}
            >
              <AlertTriangle size={11} />
              <span>&gt;2 Canceladas: {cancelAlertCount}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-48">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar cuadrilla..."
              value={localSearch}
              onChange={(e) => onChangeLocalSearch(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
            />
          </div>

          <select
            value={zonaFilter}
            onChange={(e) => onChangeZona(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:border-[#FF5500]"
          >
            <option value="TODAS">Todos sectores</option>
            {zonesList.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] cursor-pointer"
          >
            <Download size={12} /> CSV
          </button>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeLayoutMode('TABLE')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Tabla
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode('CARDS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'CARDS' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Layers size={12} /> Tarjetas
            </button>
          </div>
        </div>
      </div>

      {/* === SEGMENTO: FILTROS RÁPIDOS DE ESTADO OPERATIVO === */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {[
          { id: 'TODAS' as CrewQuickFilter, label: 'Todos' },
          { id: 'EN_EJECUCION' as CrewQuickFilter, label: 'En Ruta' },
          { id: 'SIN_MOVIMIENTO' as CrewQuickFilter, label: 'Sin Mov.' },
          { id: 'PARADA' as CrewQuickFilter, label: 'Parados' },
          { id: 'COMPLETADA' as CrewQuickFilter, label: 'Completos' },
          { id: 'SIN_ASIGNAR' as CrewQuickFilter, label: 'Sin Téc.' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeQuickFilter(tab.id)}
            className={`px-2.5 py-1 rounded-xl font-semibold text-[11px] transition cursor-pointer ${
              quickFilter === tab.id
                ? 'bg-[#FF5500] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* === SEGMENTO: TABLA CON FILTROS POR COLUMNA Y ALERTA >2 CANCELADAS === */}
      {layoutMode === 'TABLE' ? (
        <div className="overflow-x-auto max-h-[560px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs min-w-[1060px]">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="py-2 px-3 text-left">Cuadrilla</th>
                <th className="py-2 px-2.5 text-left">Partner / Sector</th>
                <th className="py-2 px-2 text-center">Estado</th>
                <th className="py-2 px-2.5 text-right bg-slate-100/70 text-slate-800">Total</th>
                {allStates.map((st) => (
                  <th
                    key={st.estado}
                    title={st.estado}
                    className="py-2 px-2 text-right whitespace-nowrap"
                  >
                    {shortHeaderLabel(st.estado)}
                  </th>
                ))}
                <th className="py-2 px-2.5 text-right">% Prod.</th>
                <th className="py-2 px-2.5 text-right">Horarios</th>
              </tr>

              {/* FILA DE FILTROS POR COLUMNA */}
              <tr className="bg-slate-100/80 border-b border-slate-200 text-[10px] normal-case">
                <th className="py-1.5 px-3 text-left font-normal text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    <Filter size={10} /> Clic fila = detalle
                  </span>
                </th>
                <th className="py-1.5 px-2 text-left font-normal">
                  <select
                    value={colPartner}
                    onChange={(e) => setColPartner(e.target.value)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-[10.5px] text-slate-700 focus:outline-none"
                  >
                    <option value="TODOS">Partner: Todos</option>
                    {partnerOptions.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </th>
                <th className="py-1.5 px-2 text-center font-normal">
                  <select
                    value={colCondicion}
                    onChange={(e) => setColCondicion(e.target.value)}
                    className="bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-[10.5px] text-slate-700 focus:outline-none"
                  >
                    <option value="TODOS">Todos</option>
                    {Object.entries(STATE_BADGE).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </select>
                </th>
                <th className="py-1.5 px-2 text-right font-normal">
                  <input
                    type="number"
                    min={0}
                    placeholder="Mín."
                    value={colMinTotal}
                    onChange={(e) => setColMinTotal(e.target.value)}
                    className="w-14 bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-[10.5px] text-right text-slate-700 focus:outline-none"
                  />
                </th>
                {allStates.map((st) => {
                  const isCancelCol = st.category === 'CANCEL';
                  return (
                    <th key={st.estado} className="py-1.5 px-1.5 text-right font-normal">
                      {isCancelCol ? (
                        <button
                          type="button"
                          onClick={() => setOnlyCancelAlert((v) => !v)}
                          title="Filtrar técnicos con más de 2 canceladas"
                          className={`px-1.5 py-0.5 rounded-md text-[10px] border cursor-pointer ${
                            onlyCancelAlert
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                          }`}
                        >
                          &gt;2
                        </button>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </th>
                  );
                })}
                <th className="py-1.5 px-2 text-right font-normal text-slate-400">-</th>
                <th className="py-1.5 px-2 text-right font-normal text-slate-400">Ini / Últ</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 tabular-nums font-normal">
              {visibleCrews.map((c) => {
                const st = STATE_BADGE[c.estado_operativo];
                const hasCancelAlert = c.canceladas > 2;

                return (
                  <tr
                    key={c.cuadrilla}
                    onClick={() => onSelectCrew(c)}
                    className={`cursor-pointer transition ${
                      hasCancelAlert
                        ? 'bg-rose-50/75 hover:bg-rose-100/70'
                        : c.is_unassigned
                          ? 'bg-violet-50/30 hover:bg-slate-50'
                          : 'hover:bg-slate-50'
                    }`}
                  >
                    <td
                      className="py-2.5 px-3 font-normal text-slate-800 max-w-[240px] truncate"
                      title={c.cuadrilla}
                    >
                      <div className="flex items-center gap-1.5">
                        {hasCancelAlert && (
                          <span
                            title={`Alerta: ${c.canceladas} canceladas`}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9.5px] font-semibold shrink-0"
                          >
                            <AlertTriangle size={10} /> {c.canceladas} canc.
                          </span>
                        )}
                        <span className="truncate">{c.cuadrilla}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-2.5 font-normal">
                      <div className="text-slate-800">{c.partner}</div>
                      <div className="text-[10px] text-slate-400 truncate max-w-[170px]">{c.zona}</div>
                    </td>
                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right font-semibold text-slate-900 bg-slate-50/60">
                      {fmt(c.total)}
                    </td>
                    {allStates.map((col) => {
                      const val = Number(c.estados?.[col.estado] || 0);
                      const alertCell = col.category === 'CANCEL' && val > 2;
                      return (
                        <td
                          key={col.estado}
                          className={`py-2.5 px-2 text-right ${
                            alertCell
                              ? 'text-rose-700 font-semibold bg-rose-100/70'
                              : val > 0
                                ? COL_TEXT_COLOR[col.category]
                                : 'text-slate-300'
                          }`}
                        >
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                      <span className="font-semibold text-[#FF5500]">{pct(c.efectividad_pct)}</span>
                      <span className="text-[10px] text-slate-400 block">Av. {pct(c.avance_pct)}</span>
                    </td>
                    <td className="py-2.5 px-2.5 text-right text-[10.5px] text-slate-600 whitespace-nowrap">
                      {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {visibleCrews.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-900 text-white font-semibold text-xs tabular-nums">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 text-left text-[10.5px]">
                    Total ({fmt(visibleCrews.length)})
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
        /* === SEGMENTO: VISTA TARJETAS SIN NEGRITA EN CUADRILLA Y CON ALERTA >2 CANCELADAS === */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 max-h-[560px] overflow-y-auto pr-1">
          {visibleCrews.map((c) => {
            const st = STATE_BADGE[c.estado_operativo];
            const hasCancelAlert = c.canceladas > 2;
            return (
              <div
                key={c.cuadrilla}
                onClick={() => onSelectCrew(c)}
                className={`border rounded-2xl p-4 hover:shadow-md transition cursor-pointer space-y-3 ${
                  hasCancelAlert
                    ? 'border-rose-300 bg-rose-50/50 hover:border-rose-500'
                    : 'border-slate-200/80 bg-white hover:border-[#FF5500]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-normal text-slate-900 truncate">{c.cuadrilla}</div>
                    <div className="text-[10.5px] text-slate-500 truncate">
                      {c.partner} • {c.zona}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hasCancelAlert && (
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-rose-600 text-white">
                        &gt;2 Canc. ({c.canceladas})
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10.5px] tabular-nums">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-semibold">
                    Total: {c.total}
                  </span>
                  {allStates.map((s) => {
                    const cnt = Number(c.estados?.[s.estado] || 0);
                    if (cnt === 0) return null;
                    return (
                      <span
                        key={s.estado}
                        className={`px-2 py-0.5 rounded-lg font-medium ${
                          s.category === 'CANCEL' && cnt > 2
                            ? 'bg-rose-200 text-rose-900'
                            : 'bg-slate-100 text-slate-800'
                        }`}
                      >
                        {shortHeaderLabel(s.estado)}: {cnt}
                      </span>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[10.5px] tabular-nums">
                  <span>
                    Prod.: <strong className="text-[#FF5500]">{pct(c.efectividad_pct)}</strong>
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