import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Layers,
  ClipboardList,
  Download,
  Clock,
  Filter,
  RotateCcw,
  Check,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
} from '../types/tecnicos.types';

// === SEGMENTO: TIPOS DE ORDENAMIENTO Y FILTROS DE TABLA ===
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

type SortDirection = 'asc' | 'desc';
type SortField =
  | { kind: 'cuadrilla' }
  | { kind: 'partner' }
  | { kind: 'estado_op' }
  | { kind: 'total' }
  | { kind: 'prod' }
  | { kind: 'state_col'; estado: string };

type ColumnPopoverKey = 'cuadrilla' | 'partner' | 'estado' | 'num_col' | null;

interface PopoverCoords {
  top: number;
  left: number;
}

interface NumFilterTarget {
  id: string;
  label: string;
  getValue: (c: CrewItem) => number;
}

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

function getSortKeyId(field: SortField): string {
  if (field.kind === 'state_col') return `state:${field.estado}`;
  return field.kind;
}

function getCrewSortValue(c: CrewItem, field: SortField): string | number {
  switch (field.kind) {
    case 'cuadrilla':
      return String(c.cuadrilla || '').toLowerCase();
    case 'partner':
      return `${c.partner || ''} ${c.zona || ''}`.toLowerCase();
    case 'estado_op':
      return STATE_BADGE[c.estado_operativo]?.label.toLowerCase() || '';
    case 'total':
      return Number(c.total || 0);
    case 'prod':
      return Number(c.efectividad_pct || 0);
    case 'state_col':
      return Number(c.estados?.[field.estado] || 0);
  }
}

// === SEGMENTO: TABLERO DE PRODUCTIVIDAD CON DOBLE ACCIÓN (ORDENAR AL CLIC + FILTRO EN EMBUDO) ===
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
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [openPopover, setOpenPopover] = useState<ColumnPopoverKey>(null);
  const [popoverCoords, setPopoverCoords] = useState<PopoverCoords | null>(null);
  const [activeNumTarget, setActiveNumTarget] = useState<NumFilterTarget | null>(null);

  const [selectedPartners, setSelectedPartners] = useState<string[]>([]);
  const [selectedEstadosOperativos, setSelectedEstadosOperativos] = useState<CrewOperationalState[]>([]);
  const [numMinFilters, setNumMinFilters] = useState<Record<string, string>>({});
  const [partnerSearch, setPartnerSearch] = useState<string>('');

  const boardRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boardRef.current && !boardRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
        setActiveNumTarget(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const closeOnScroll = () => {
      setOpenPopover(null);
      setActiveNumTarget(null);
    };
    el.addEventListener('scroll', closeOnScroll, { passive: true });
    return () => el.removeEventListener('scroll', closeOnScroll);
  }, []);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number | null) =>
    n === null || n === undefined ? '-' : `${n.toFixed(1).replace('.', ',')}%`;

  // === SEGMENTO: ORDENAMIENTO INVERSIBLE AL HACER CLIC EN LA ETIQUETA DE COLUMNA ===
  const handleToggleSort = (field: SortField, defaultDir: SortDirection = 'desc') => {
    const currentId = sortField ? getSortKeyId(sortField) : null;
    const nextId = getSortKeyId(field);
    if (currentId === nextId) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(defaultDir);
    }
  };

  const applySortDirection = (field: SortField, dir: SortDirection) => {
    setSortField(field);
    setSortDir(dir);
  };

  const openPopoverAt = (
    key: Exclude<ColumnPopoverKey, null>,
    e: React.MouseEvent<HTMLButtonElement>,
    numTarget?: NumFilterTarget
  ) => {
    e.stopPropagation();
    const nextTargetId = numTarget?.id || null;
    if (openPopover === key && (activeNumTarget?.id || null) === nextTargetId) {
      setOpenPopover(null);
      setActiveNumTarget(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const popWidth = key === 'partner' || key === 'cuadrilla' ? 256 : 210;
    const clampedLeft = Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 16));
    setPopoverCoords({
      top: rect.bottom + 6,
      left: clampedLeft,
    });
    setActiveNumTarget(numTarget || null);
    setOpenPopover(key);
  };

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

  const getNumColValue = (c: CrewItem, keyId: string): number => {
    if (keyId === 'total') return Number(c.total || 0);
    if (keyId === 'prod') return Number(c.efectividad_pct || 0);
    if (keyId.startsWith('state:')) {
      const estName = keyId.slice(6);
      return Number(c.estados?.[estName] || 0);
    }
    return 0;
  };

  const activeNumFilterKeys = useMemo(
    () => Object.entries(numMinFilters).filter(([, v]) => String(v).trim() !== '' && Number(v) > 0),
    [numMinFilters]
  );

  // === SEGMENTO: FILTRADO Y ORDENAMIENTO COMBINADO EN MEMORIA ===
  const visibleCrews = useMemo(() => {
    const filtered = crews.filter((c) => {
      if (selectedPartners.length > 0 && !selectedPartners.includes(c.partner)) return false;
      if (selectedEstadosOperativos.length > 0) {
        const matchesAny = selectedEstadosOperativos.some((st) => {
          if (st === 'EN_EJECUCION') {
            return c.estado_operativo === 'EN_EJECUCION' || Number(c.en_curso || 0) > 0;
          }
          if (st === 'PARADA') {
            return (
              c.estado_operativo === 'PARADA' &&
              Number(c.en_curso || 0) === 0 &&
              Number(c.agendadas || 0) > 0
            );
          }
          return c.estado_operativo === st;
        });
        if (!matchesAny) return false;
      }

      for (const [kId, rawMin] of activeNumFilterKeys) {
        if (getNumColValue(c, kId) < Number(rawMin)) return false;
      }

      return true;
    });

    if (!sortField) return filtered;

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (a.is_unassigned !== b.is_unassigned && sortField.kind !== 'cuadrilla') {
        return a.is_unassigned ? 1 : -1;
      }
      const va = getCrewSortValue(a, sortField);
      const vb = getCrewSortValue(b, sortField);
      if (typeof va === 'number' && typeof vb === 'number') {
        return (va - vb) * factor || String(a.cuadrilla).localeCompare(String(b.cuadrilla));
      }
      return String(va).localeCompare(String(vb), 'es') * factor;
    });
  }, [crews, selectedPartners, selectedEstadosOperativos, activeNumFilterKeys, sortField, sortDir]);

  const hasColumnFilters =
    Boolean(localSearch.trim()) ||
    selectedPartners.length > 0 ||
    selectedEstadosOperativos.length > 0 ||
    activeNumFilterKeys.length > 0 ||
    quickFilter !== 'TODAS' ||
    zonaFilter !== 'TODAS' ||
    Boolean(sortField);

  const clearColumnFilters = () => {
    onChangeLocalSearch('');
    onChangeQuickFilter('TODAS');
    onChangeZona('TODAS');
    setSelectedPartners([]);
    setSelectedEstadosOperativos([]);
    setNumMinFilters({});
    setPartnerSearch('');
    setSortField(null);
    setOpenPopover(null);
    setActiveNumTarget(null);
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

  const setNumMinForKey = (keyId: string, val: string) => {
    setNumMinFilters((prev) => {
      const next = { ...prev };
      if (val === '' || Number(val) <= 0) {
        delete next[keyId];
      } else {
        next[keyId] = val;
      }
      return next;
    });
  };

  const renderSortArrow = (field: SortField) => {
    const isSorted = sortField && getSortKeyId(sortField) === getSortKeyId(field);
    if (!isSorted) return null;
    return sortDir === 'asc' ? (
      <ArrowUp size={11} className="text-[#FF5500] shrink-0" />
    ) : (
      <ArrowDown size={11} className="text-[#FF5500] shrink-0" />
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
      ref={boardRef}
      className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4"
    >
      {/* === SEGMENTO: BARRA SUPERIOR DE FILTROS Y ACCIONES === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            {fmt(visibleCrews.length)} cuadrillas
          </span>
          <h3 className="text-sm font-bold text-slate-900">Productividad Técnicos</h3>

          {hasColumnFilters && (
            <button
              type="button"
              onClick={clearColumnFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar filtros y orden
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

      {/* === SEGMENTO: TABLA CON DOBLE ACCIÓN EN CABECERA (CLIC ORDENA / EMBUDO FILTRA) === */}
      {layoutMode === 'TABLE' ? (
        <div ref={scrollRef} className="overflow-x-auto max-h-[560px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs min-w-[1040px]">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-500">
              <tr>
                {/* Cuadrilla: clic ordena texto A-Z/Z-A, embudo filtra por texto */}
                <th className="py-2.5 px-3 text-left">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'cuadrilla' }, 'asc')}
                      title="Ordenar por cuadrilla (clic para invertir)"
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'cuadrilla'
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Cuadrilla</span>
                      {renderSortArrow({ kind: 'cuadrilla' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openPopoverAt('cuadrilla', e)}
                      title="Filtrar cuadrilla"
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={localSearch.trim() ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                    </button>
                  </div>
                </th>

                {/* Partner / Sector: clic ordena, embudo filtra selección */}
                <th className="py-2.5 px-2.5 text-left">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'partner' }, 'asc')}
                      title="Ordenar por partner / sector (clic para invertir)"
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'partner'
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Partner / Sector</span>
                      {renderSortArrow({ kind: 'partner' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openPopoverAt('partner', e)}
                      title="Filtrar por partner"
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={selectedPartners.length > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                    </button>
                  </div>
                </th>

                {/* Estado: clic ordena, embudo filtra condición */}
                <th className="py-2.5 px-2 text-center">
                  <div className="inline-flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'estado_op' }, 'asc')}
                      title="Ordenar por estado (clic para invertir)"
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'estado_op'
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>Estado</span>
                      {renderSortArrow({ kind: 'estado_op' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openPopoverAt('estado', e)}
                      title="Filtrar por estado"
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={
                          selectedEstadosOperativos.length > 0 ? 'text-[#FF5500]' : 'text-slate-400'
                        }
                      />
                    </button>
                  </div>
                </th>

                {/* Total: clic ordena mayor/menor e inverso, embudo filtra mínimo y ordena */}
                <th className="py-2.5 px-2.5 text-right bg-slate-100/70 text-slate-800">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'total' }, 'desc')}
                      title="Ordenar por Total (clic para invertir)"
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'total' ? 'text-[#FF5500]' : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <span>Total</span>
                      {renderSortArrow({ kind: 'total' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) =>
                        openPopoverAt('num_col', e, {
                          id: 'total',
                          label: 'Total',
                          getValue: (c) => Number(c.total || 0),
                        })
                      }
                      title="Filtrar u ordenar Total"
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={
                          Number(numMinFilters['total'] || 0) > 0
                            ? 'text-[#FF5500]'
                            : 'text-slate-400'
                        }
                      />
                    </button>
                  </div>
                </th>

                {/* Columnas numéricas de cada estado OT: clic ordena mayor/menor e inverso, embudo filtra mínimo */}
                {allStates.map((st) => {
                  const keyId = `state:${st.estado}`;
                  const field: SortField = { kind: 'state_col', estado: st.estado };
                  const isSorted = sortField && getSortKeyId(sortField) === keyId;
                  const hasMin = Number(numMinFilters[keyId] || 0) > 0;

                  return (
                    <th
                      key={st.estado}
                      title={`${st.estado} — Clic ordena mayor/menor o inverso, embudo filtra`}
                      className="py-2.5 px-2 text-right whitespace-nowrap"
                    >
                      <div className="inline-flex items-center justify-end gap-0.5">
                        <button
                          type="button"
                          onClick={() => handleToggleSort(field, 'desc')}
                          className={`inline-flex items-center gap-0.5 uppercase cursor-pointer ${
                            isSorted ? 'text-[#FF5500]' : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          <span>{shortHeaderLabel(st.estado)}</span>
                          {renderSortArrow(field)}
                        </button>
                        <button
                          type="button"
                          onClick={(e) =>
                            openPopoverAt('num_col', e, {
                              id: keyId,
                              label: shortHeaderLabel(st.estado),
                              getValue: (c) => Number(c.estados?.[st.estado] || 0),
                            })
                          }
                          title={`Filtrar u ordenar ${st.estado}`}
                          className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                        >
                          <Filter
                            size={10}
                            className={hasMin ? 'text-[#FF5500]' : 'text-slate-400'}
                          />
                        </button>
                      </div>
                    </th>
                  );
                })}

                {/* % Prod.: clic ordena mayor/menor e inverso, embudo filtra % mínimo */}
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'prod' }, 'desc')}
                      title="Ordenar por % Productividad (clic para invertir)"
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'prod'
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>% Prod.</span>
                      {renderSortArrow({ kind: 'prod' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) =>
                        openPopoverAt('num_col', e, {
                          id: 'prod',
                          label: '% Prod.',
                          getValue: (c) => Number(c.efectividad_pct || 0),
                        })
                      }
                      title="Filtrar u ordenar % Productividad"
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={10}
                        className={
                          Number(numMinFilters['prod'] || 0) > 0
                            ? 'text-[#FF5500]'
                            : 'text-slate-400'
                        }
                      />
                    </button>
                  </div>
                </th>

                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Horarios</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 tabular-nums font-normal">
              {visibleCrews.map((c) => {
                const st = STATE_BADGE[c.estado_operativo];

                return (
                  <tr
                    key={c.cuadrilla}
                    onClick={() => onSelectCrew(c)}
                    className={`cursor-pointer transition ${
                      c.is_unassigned ? 'bg-violet-50/30 hover:bg-slate-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td
                      className="py-2.5 px-3 font-normal text-slate-800 max-w-[260px] truncate"
                      title={c.cuadrilla}
                    >
                      {c.cuadrilla}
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
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5 max-h-[560px] overflow-y-auto pr-1">
          {visibleCrews.map((c) => {
            const st = STATE_BADGE[c.estado_operativo];
            return (
              <div
                key={c.cuadrilla}
                onClick={() => onSelectCrew(c)}
                className="border border-slate-200/80 bg-white hover:border-[#FF5500] rounded-2xl p-4 hover:shadow-md transition cursor-pointer space-y-3"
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
                  <span
                    className={`px-2 py-0.5 rounded-full text-[9.5px] font-medium border shrink-0 ${st.cls}`}
                  >
                    {st.label}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[10.5px] tabular-nums">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-medium">
                    Total: {c.total}
                  </span>
                  {allStates.map((s) => {
                    const cnt = Number(c.estados?.[s.estado] || 0);
                    if (cnt === 0) return null;
                    return (
                      <span
                        key={s.estado}
                        className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-800 font-normal"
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

      {/* === SEGMENTO: POPOVER FLOTANTE DE ORDENAMIENTO Y FILTRO POR COLUMNA === */}
      {openPopover && popoverCoords && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ top: popoverCoords.top, left: popoverCoords.left }}
          className="fixed z-50 w-60 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 text-xs text-slate-700 space-y-2.5"
        >
          {openPopover === 'cuadrilla' && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'cuadrilla' }, 'asc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  A → Z
                </button>
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'cuadrilla' }, 'desc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  Z → A
                </button>
              </div>
              <input
                type="text"
                autoFocus
                placeholder="Filtrar cuadrilla..."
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
            </>
          )}

          {openPopover === 'partner' && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'partner' }, 'asc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  A → Z
                </button>
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'partner' }, 'desc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  Z → A
                </button>
              </div>
              <input
                type="text"
                autoFocus
                placeholder="Buscar partner..."
                value={partnerSearch}
                onChange={(e) => setPartnerSearch(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
              />
              <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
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
                      {checked && <Check size={13} className="shrink-0" />}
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
            </>
          )}

          {openPopover === 'estado' && (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'estado_op' }, 'asc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  A → Z
                </button>
                <button
                  type="button"
                  onClick={() => applySortDirection({ kind: 'estado_op' }, 'desc')}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  Z → A
                </button>
              </div>
              <div className="space-y-1">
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
              </div>
              <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px]">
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
            </>
          )}

          {openPopover === 'num_col' && activeNumTarget && (
            <>
              <div className="text-[11px] font-semibold text-slate-800">
                {activeNumTarget.label} — Orden y filtro
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const f: SortField =
                      activeNumTarget.id === 'total'
                        ? { kind: 'total' }
                        : activeNumTarget.id === 'prod'
                          ? { kind: 'prod' }
                          : { kind: 'state_col', estado: activeNumTarget.id.slice(6) };
                    applySortDirection(f, 'desc');
                  }}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  Mayor a menor
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const f: SortField =
                      activeNumTarget.id === 'total'
                        ? { kind: 'total' }
                        : activeNumTarget.id === 'prod'
                          ? { kind: 'prod' }
                          : { kind: 'state_col', estado: activeNumTarget.id.slice(6) };
                    applySortDirection(f, 'asc');
                  }}
                  className="px-2 py-1.5 rounded-lg bg-slate-50 hover:bg-[#FFF0E5] hover:text-[#FF5500] border border-slate-200 text-[11px] font-medium cursor-pointer"
                >
                  Menor a mayor
                </button>
              </div>
              <div>
                <label className="block text-[10.5px] text-slate-500 mb-1">Valor mínimo</label>
                <input
                  type="number"
                  autoFocus
                  min={0}
                  placeholder="Ej. 1"
                  value={numMinFilters[activeNumTarget.id] || ''}
                  onChange={(e) => setNumMinForKey(activeNumTarget.id, e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
                />
              </div>
              <div className="flex justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setNumMinForKey(activeNumTarget.id, '')}
                  className="text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  Limpiar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOpenPopover(null);
                    setActiveNumTarget(null);
                  }}
                  className="text-[#FF5500] font-medium cursor-pointer"
                >
                  Listo
                </button>
              </div>
            </>
          )}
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