import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Layers,
  ClipboardList,
  Download,
  Clock,
  AlertTriangle,
  Filter,
  RotateCcw,
  Check,
} from 'lucide-react';
import {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
} from '../types/tecnicos.types';

// === SEGMENTO: TIPOS Y CONSTANTES COMPACTAS DE CUADRILLAS ===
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

type ColumnPopoverKey = 'cuadrilla' | 'partner' | 'estado' | 'total' | null;

const STATE_BADGE: Record<CrewOperationalState, { label: string; cls: string }> = {
  SIN_MOVIMIENTO: { label: 'Sin mov.', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  PARADA: { label: 'Parada', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  EN_EJECUCION: { label: 'En ruta', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  COMPLETADA: { label: 'Completa', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  SOLO_QUIEBRES: { label: 'Quiebres', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  SIN_ASIGNAR: { label: 'Sin téc.', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
};

const COL_TEXT_COLOR: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-medium',
  CURSO: 'text-sky-700 font-normal',
  PEND: 'text-indigo-700 font-normal',
  REGESTION: 'text-amber-700 font-normal',
  CANCEL: 'text-rose-600 font-normal',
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
  if (up.includes('ANUL')) return 'Anul.';
  return raw.length > 10 ? `${raw.slice(0, 9)}.` : raw;
}

// === SEGMENTO: TABLERO DE PRODUCTIVIDAD CON POPOVERS POR COLUMNA Y ALERTA >2 CANCELADAS ===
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
  const [openPopover, setOpenPopover] = useState<ColumnPopoverKey>(null);
  const [selectedPartners, setSelectedPartners] = useState<string[]>([]);
  const [selectedEstadosOperativos, setSelectedEstadosOperativos] = useState<CrewOperationalState[]>([]);
  const [minTotal, setMinTotal] = useState<string>('');
  const [onlyCancelAlert, setOnlyCancelAlert] = useState<boolean>(false);
  const [partnerSearch, setPartnerSearch] = useState<string>('');

  const tableRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (tableRef.current && !tableRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number | null) =>
    n === null || n === undefined ? '-' : `${n.toFixed(1).replace('.', ',')}%`;

  const partnerOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of crews) {
      if (c.partner) set.add(c.partner);
    }
    return Array.from(set).sort();
  }, [crews]);

  const filteredPartnerOptions = useMemo(() => {
    const q = partnerSearch.trim().toLowerCase();
    if (!q) return partnerOptions;
    return partnerOptions.filter((p) => p.toLowerCase().includes(q));
  }, [partnerOptions, partnerSearch]);

  // === SEGMENTO: FILTRADO PRECISO POR COLUMNA Y COHERENTE CON "EN RUTA" ===
  const visibleCrews = useMemo(() => {
    const minVal = Number(minTotal || 0);
    return crews.filter((c) => {
      if (selectedPartners.length > 0 && !selectedPartners.includes(c.partner)) return false;
      if (selectedEstadosOperativos.length > 0) {
        const matchesAny = selectedEstadosOperativos.some((st) =>
          st === 'EN_EJECUCION'
            ? c.estado_operativo === 'EN_EJECUCION' || Number(c.en_curso || 0) > 0
            : c.estado_operativo === st
        );
        if (!matchesAny) return false;
      }
      if (minVal > 0 && c.total < minVal) return false;
      if (onlyCancelAlert && c.canceladas <= 2) return false;
      return true;
    });
  }, [crews, selectedPartners, selectedEstadosOperativos, minTotal, onlyCancelAlert]);

  const cancelAlertCount = useMemo(
    () => crews.filter((c) => c.canceladas > 2).length,
    [crews]
  );

  // === SEGMENTO: LIMPIEZA DE FILTROS DE TABLA Y BARRA SUPERIOR ===
  const hasColumnFilters =
    Boolean(localSearch.trim()) ||
    selectedPartners.length > 0 ||
    selectedEstadosOperativos.length > 0 ||
    Number(minTotal || 0) > 0 ||
    onlyCancelAlert ||
    quickFilter !== 'TODAS' ||
    zonaFilter !== 'TODAS';

  const clearColumnFilters = () => {
    onChangeLocalSearch('');
    onChangeQuickFilter('TODAS');
    onChangeZona('TODAS');
    setSelectedPartners([]);
    setSelectedEstadosOperativos([]);
    setMinTotal('');
    setOnlyCancelAlert(false);
    setPartnerSearch('');
    setOpenPopover(null);
  };

  const togglePartner = (p: string) => {
    setSelectedPartners((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  const toggleEstadoOp = (st: CrewOperationalState) => {
    setSelectedEstadosOperativos((prev) =>
      prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]
    );
  };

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
      lines.push(
        [
          `"${c.cuadrilla.replace(/"/g, '""')}"`,
          `"${c.partner}"`,
          `"${c.zona}"`,
          STATE_BADGE[c.estado_operativo].label,
          c.canceladas > 2 ? 'SI' : 'NO',
          c.total,
          ...allStates.map((s) => Number(c.estados?.[s.estado] || 0)),
          c.efectividad_pct,
          c.avance_pct,
        ].join(';')
      );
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
    <div
      ref={tableRef}
      className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4"
    >
      {/* === SEGMENTO: BARRA SUPERIOR DE FILTROS Y ACCIONES === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            {fmt(visibleCrews.length)} cuadrillas
          </span>
          <h3 className="text-sm font-bold text-slate-900">Productividad Técnicos</h3>

          {cancelAlertCount > 0 && (
            <button
              type="button"
              onClick={() => setOnlyCancelAlert((v) => !v)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-medium border transition cursor-pointer ${
                onlyCancelAlert
                  ? 'bg-rose-600 text-white border-rose-600'
                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
              }`}
            >
              <AlertTriangle size={11} />
              <span>&gt;2 canceladas: {cancelAlertCount}</span>
            </button>
          )}

          {hasColumnFilters && (
            <button
              type="button"
              onClick={clearColumnFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar filtros
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-48 focus-within:border-[#FF5500]">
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
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-[#FF5500]"
          >
            <option value="TODAS">Todos sectores</option>
            {zonesList.map((z) => (
              <option key={z} value={z}>{z}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-medium text-[11px] cursor-pointer"
          >
            <Download size={12} /> CSV
          </button>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => onChangeLayoutMode('TABLE')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Tabla
            </button>
            <button
              type="button"
              onClick={() => onChangeLayoutMode('CARDS')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'CARDS' ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Layers size={12} /> Tarjetas
            </button>
          </div>
        </div>
      </div>

      {/* === SEGMENTO: FILTROS RÁPIDOS DE ACTIVIDAD === */}
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {[
          { id: 'TODAS' as CrewQuickFilter, label: 'Todos' },
          { id: 'EN_EJECUCION' as CrewQuickFilter, label: 'En ruta' },
          { id: 'SIN_MOVIMIENTO' as CrewQuickFilter, label: 'Sin mov.' },
          { id: 'PARADA' as CrewQuickFilter, label: 'Parados' },
          { id: 'COMPLETADA' as CrewQuickFilter, label: 'Completos' },
          { id: 'SIN_ASIGNAR' as CrewQuickFilter, label: 'Sin téc.' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => onChangeQuickFilter(tab.id)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-medium transition cursor-pointer ${
              quickFilter === tab.id
                ? 'bg-[#FF5500] text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* === SEGMENTO: TABLA CON FILTROS TIPO POPOVER EN CABECERA === */}
      {layoutMode === 'TABLE' ? (
        <div className="overflow-x-auto max-h-[560px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs min-w-[1060px]">
            <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-500">
              <tr>
                {/* Columna Cuadrilla */}
                <th className="py-2.5 px-3 text-left relative">
                  <button
                    type="button"
                    onClick={() =>
                      setOpenPopover(openPopover === 'cuadrilla' ? null : 'cuadrilla')
                    }
                    className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                      localSearch.trim() ? 'text-[#FF5500]' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Cuadrilla</span>
                    <Filter size={11} className={localSearch.trim() ? 'text-[#FF5500]' : 'text-slate-400'} />
                  </button>

                  {openPopover === 'cuadrilla' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-2 top-full mt-1 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40 normal-case font-normal text-slate-700 space-y-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        placeholder="Filtrar nombre de cuadrilla..."
                        value={localSearch}
                        onChange={(e) => onChangeLocalSearch(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
                      />
                      <div className="flex justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => onChangeLocalSearch('')}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          Limpiar
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenPopover(null)}
                          className="text-[#FF5500] font-medium cursor-pointer"
                        >
                          Listo
                        </button>
                      </div>
                    </div>
                  )}
                </th>

                {/* Columna Partner / Sector */}
                <th className="py-2.5 px-2.5 text-left relative">
                  <button
                    type="button"
                    onClick={() => setOpenPopover(openPopover === 'partner' ? null : 'partner')}
                    className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                      selectedPartners.length > 0
                        ? 'text-[#FF5500]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Partner / Sector</span>
                    <Filter
                      size={11}
                      className={selectedPartners.length > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                    />
                  </button>

                  {openPopover === 'partner' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-2 top-full mt-1 w-64 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40 normal-case font-normal text-slate-700 space-y-2"
                    >
                      <input
                        type="text"
                        placeholder="Buscar partner..."
                        value={partnerSearch}
                        onChange={(e) => setPartnerSearch(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
                      />
                      <div className="max-h-44 overflow-y-auto space-y-1">
                        {filteredPartnerOptions.map((p) => {
                          const checked = selectedPartners.includes(p);
                          return (
                            <button
                              key={p}
                              type="button"
                              onClick={() => togglePartner(p)}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left cursor-pointer ${
                                checked ? 'bg-[#FFF0E5] text-[#FF5500] font-medium' : 'hover:bg-slate-50'
                              }`}
                            >
                              <span className="truncate">{p}</span>
                              {checked && <Check size={13} />}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSelectedPartners([])}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          Limpiar
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenPopover(null)}
                          className="text-[#FF5500] font-medium cursor-pointer"
                        >
                          Listo
                        </button>
                      </div>
                    </div>
                  )}
                </th>

                {/* Columna Estado Operativo */}
                <th className="py-2.5 px-2 text-center relative">
                  <button
                    type="button"
                    onClick={() => setOpenPopover(openPopover === 'estado' ? null : 'estado')}
                    className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                      selectedEstadosOperativos.length > 0
                        ? 'text-[#FF5500]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Estado</span>
                    <Filter
                      size={11}
                      className={
                        selectedEstadosOperativos.length > 0 ? 'text-[#FF5500]' : 'text-slate-400'
                      }
                    />
                  </button>

                  {openPopover === 'estado' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-40 normal-case font-normal text-slate-700 space-y-1"
                    >
                      {(Object.keys(STATE_BADGE) as CrewOperationalState[]).map((stKey) => {
                        const checked = selectedEstadosOperativos.includes(stKey);
                        return (
                          <button
                            key={stKey}
                            type="button"
                            onClick={() => toggleEstadoOp(stKey)}
                            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left cursor-pointer ${
                              checked ? 'bg-[#FFF0E5] text-[#FF5500] font-medium' : 'hover:bg-slate-50'
                            }`}
                          >
                            <span>{STATE_BADGE[stKey].label}</span>
                            {checked && <Check size={13} />}
                          </button>
                        );
                      })}
                      <div className="flex justify-between pt-1 border-t border-slate-100 px-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setSelectedEstadosOperativos([])}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          Limpiar
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenPopover(null)}
                          className="text-[#FF5500] font-medium cursor-pointer"
                        >
                          Listo
                        </button>
                      </div>
                    </div>
                  )}
                </th>

                {/* Columna Total */}
                <th className="py-2.5 px-2.5 text-right bg-slate-100/70 text-slate-800 relative">
                  <button
                    type="button"
                    onClick={() => setOpenPopover(openPopover === 'total' ? null : 'total')}
                    className={`inline-flex items-center justify-end gap-1 uppercase cursor-pointer ${
                      Number(minTotal || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-700'
                    }`}
                  >
                    <span>Total</span>
                    <Filter
                      size={11}
                      className={Number(minTotal || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                    />
                  </button>

                  {openPopover === 'total' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-full mt-1 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-3 z-40 normal-case font-normal text-slate-700 space-y-2"
                    >
                      <label className="block text-[11px] text-slate-500">Mínimo de órdenes</label>
                      <input
                        type="number"
                        min={0}
                        placeholder="Ej. 3"
                        value={minTotal}
                        onChange={(e) => setMinTotal(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
                      />
                      <div className="flex justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() => setMinTotal('')}
                          className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        >
                          Limpiar
                        </button>
                        <button
                          type="button"
                          onClick={() => setOpenPopover(null)}
                          className="text-[#FF5500] font-medium cursor-pointer"
                        >
                          Listo
                        </button>
                      </div>
                    </div>
                  )}
                </th>

                {allStates.map((st) => {
                  const isCancelCol = st.estado.toUpperCase().includes('CANCEL');
                  return (
                    <th
                      key={st.estado}
                      title={st.estado}
                      className="py-2.5 px-2 text-right whitespace-nowrap"
                    >
                      <div className="inline-flex items-center justify-end gap-1">
                        <span>{shortHeaderLabel(st.estado)}</span>
                        {isCancelCol && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOnlyCancelAlert((v) => !v);
                            }}
                            title="Filtrar cuadrillas con más de 2 canceladas"
                            className={`px-1.5 py-0.5 rounded-md text-[9.5px] border cursor-pointer ${
                              onlyCancelAlert
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                            }`}
                          >
                            &gt;2
                          </button>
                        )}
                      </div>
                    </th>
                  );
                })}

                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">% Prod.</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Horarios</th>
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
                      className="py-2.5 px-3 font-normal text-slate-800 max-w-[250px] truncate"
                      title={c.cuadrilla}
                    >
                      <div className="flex items-center gap-1.5">
                        {hasCancelAlert && (
                          <span
                            title={`Alerta: ${c.canceladas} canceladas`}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9.5px] font-medium shrink-0"
                          >
                            <AlertTriangle size={10} /> {c.canceladas} canc.
                          </span>
                        )}
                        <span className="truncate">{c.cuadrilla}</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-2.5 font-normal">
                      <div className="text-slate-800">{c.partner}</div>
                      <div className="text-[10px] text-slate-400 truncate max-w-[170px]">
                        {c.zona}
                      </div>
                    </td>

                    <td className="py-2.5 px-2 text-center whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-medium border ${st.cls}`}
                      >
                        {st.label}
                      </span>
                    </td>

                    <td className="py-2.5 px-2.5 text-right font-semibold text-slate-900 bg-slate-50/60">
                      {fmt(c.total)}
                    </td>

                    {allStates.map((col) => {
                      const val = Number(c.estados?.[col.estado] || 0);
                      const isCancelCol = col.estado.toUpperCase().includes('CANCEL');
                      const alertCell = isCancelCol && val > 2;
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
                      <span className="text-[10px] text-slate-400 block">
                        Av. {pct(c.avance_pct)}
                      </span>
                    </td>

                    <td className="py-2.5 px-2.5 text-right text-[10.5px] text-slate-600 whitespace-nowrap">
                      {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
                    </td>
                  </tr>
                );
              })}
            </tbody>

            {visibleCrews.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-900 text-white font-medium text-xs tabular-nums">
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
                    <div className="text-xs font-normal text-slate-900 truncate">
                      {c.cuadrilla}
                    </div>
                    <div className="text-[10.5px] text-slate-500 truncate">
                      {c.partner} • {c.zona}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {hasCancelAlert && (
                      <span className="px-2 py-0.5 rounded-full text-[9.5px] font-medium bg-rose-600 text-white">
                        &gt;2 Canc. ({c.canceladas})
                      </span>
                    )}
                    <span
                      className={`px-2 py-0.5 rounded-full text-[9.5px] font-medium border ${st.cls}`}
                    >
                      {st.label}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10.5px] tabular-nums">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-medium">
                    Total: {c.total}
                  </span>
                  {allStates.map((s) => {
                    const cnt = Number(c.estados?.[s.estado] || 0);
                    if (cnt === 0) return null;
                    const cellAlert = s.estado.toUpperCase().includes('CANCEL') && cnt > 2;
                    return (
                      <span
                        key={s.estado}
                        className={`px-2 py-0.5 rounded-lg font-normal ${
                          cellAlert ? 'bg-rose-200 text-rose-900' : 'bg-slate-100 text-slate-800'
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
                    <Clock size={11} /> {c.primer_inicio_hm || '--:--'} /{' '}
                    {c.ultima_actividad_hm || '--:--'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {visibleCrews.length === 0 && (
        <div className="py-8 text-center text-xs text-slate-400">
          No hay cuadrillas que coincidan con los filtros aplicados.
        </div>
      )}
    </div>
  );
}