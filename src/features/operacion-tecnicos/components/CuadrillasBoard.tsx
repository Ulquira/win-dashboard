import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Search,
  Layers,
  ClipboardList,
  Download,
  Clock,
  Filter,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  ChevronDown,
  Building2,
} from 'lucide-react';
import type {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
  EstadoCategory,
  EstadoSummaryItem,
} from '../types/tecnicos.types';
import {
  type CrewSortField,
  type SortDirection,
  getCrewSortKeyId,
  groupCrewsByPartner,
  shortStateLabel,
  sortCrewsList,
} from '../utils/pivotGrouping';
import {
  CuadrillasColumnPopover,
  type ColumnPopoverKey,
  type NumFilterTarget,
} from './CuadrillasColumnPopover';

// === SEGMENTO: CONFIGURACIÓN VISUAL Y PROPIEDADES DEL TABLERO ===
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
  SIN_MOVIMIENTO: { label: 'Sin mov.', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  PARADA: { label: 'Parada', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  PROGRAMADA: { label: 'Espera tramo', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  EN_EJECUCION: { label: 'En ruta', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
  COMPLETADA: { label: 'Completa', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  SOLO_QUIEBRES: { label: 'Quiebres', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  SIN_ASIGNAR: { label: 'Sin téc.', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
};

const BADGE_LABEL_MAP: Record<CrewOperationalState, string> = {
  SIN_MOVIMIENTO: STATE_BADGE.SIN_MOVIMIENTO.label,
  PARADA: STATE_BADGE.PARADA.label,
  PROGRAMADA: STATE_BADGE.PROGRAMADA.label,
  EN_EJECUCION: STATE_BADGE.EN_EJECUCION.label,
  COMPLETADA: STATE_BADGE.COMPLETADA.label,
  SOLO_QUIEBRES: STATE_BADGE.SOLO_QUIEBRES.label,
  SIN_ASIGNAR: STATE_BADGE.SIN_ASIGNAR.label,
};

const COL_TEXT_COLOR: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-medium',
  CURSO: 'text-sky-700 font-normal',
  PEND: 'text-indigo-700 font-normal',
  REGESTION: 'text-amber-700 font-normal',
  CANCEL: 'text-rose-600 font-normal',
};

// === SEGMENTO: TABLERO DINÁMICO PARTNER -> CUADRILLAS ===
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
  const [pivotByPartner, setPivotByPartner] = useState<boolean>(true);
  const [expandedPartners, setExpandedPartners] = useState<Record<string, boolean>>({});

  const [sortField, setSortField] = useState<CrewSortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [openPopover, setOpenPopover] = useState<ColumnPopoverKey>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number } | null>(null);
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

  const handleToggleSort = (field: CrewSortField, defaultDir: SortDirection = 'desc') => {
    const currentId = sortField ? getCrewSortKeyId(sortField) : null;
    const nextId = getCrewSortKeyId(field);
    if (currentId === nextId) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(defaultDir);
    }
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
    setPopoverCoords({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - popWidth - 16)),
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
    return q ? partnerOptions.filter((p) => p.toLowerCase().includes(q)) : partnerOptions;
  }, [partnerOptions, partnerSearch]);

  const getNumColValue = (c: CrewItem, keyId: string): number => {
    if (keyId === 'total') return Number(c.total || 0);
    if (keyId === 'prod') return Number(c.efectividad_pct || 0);
    if (keyId.startsWith('state:')) return Number(c.estados?.[keyId.slice(6)] || 0);
    return 0;
  };

  const activeNumFilterKeys = useMemo(
    () => Object.entries(numMinFilters).filter(([, v]) => String(v).trim() !== '' && Number(v) > 0),
    [numMinFilters]
  );

  // === SEGMENTO: FILTRADO BASE Y CONSTRUCCIÓN DE GRUPOS DINÁMICOS ===
  const filteredBaseCrews = useMemo(() => {
    return crews.filter((c) => {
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
  }, [crews, selectedPartners, selectedEstadosOperativos, activeNumFilterKeys]);

  const visibleCrews = useMemo(
    () => sortCrewsList(filteredBaseCrews, sortField, sortDir, BADGE_LABEL_MAP),
    [filteredBaseCrews, sortField, sortDir]
  );

  const partnerGroups = useMemo(
    () => groupCrewsByPartner(filteredBaseCrews, allStates, sortField, sortDir, BADGE_LABEL_MAP),
    [filteredBaseCrews, allStates, sortField, sortDir]
  );

  const allPartnersExpanded =
    partnerGroups.length > 0 && partnerGroups.every((g) => Boolean(expandedPartners[g.partner]));

  const toggleExpandAllPartners = () => {
    if (allPartnersExpanded) {
      setExpandedPartners({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of partnerGroups) next[g.partner] = true;
      setExpandedPartners(next);
    }
  };

  const togglePartnerRow = (partnerName: string) => {
    setExpandedPartners((prev) => ({ ...prev, [partnerName]: !prev[partnerName] }));
  };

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

  const setNumMinForKey = (keyId: string, val: string) => {
    setNumMinFilters((prev) => {
      const next = { ...prev };
      if (val === '' || Number(val) <= 0) delete next[keyId];
      else next[keyId] = val;
      return next;
    });
  };

  const renderSortArrow = (field: CrewSortField) => {
    if (!sortField || getCrewSortKeyId(sortField) !== getCrewSortKeyId(field)) return null;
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
      'Partner',
      'Cuadrilla',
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
          `"${c.partner}"`,
          `"${c.cuadrilla.replace(/"/g, '""')}"`,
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
    a.download = `Productividad_Partner_Cuadrillas.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCrewRow = (c: CrewItem, indented: boolean) => {
    const st = STATE_BADGE[c.estado_operativo];
    return (
      <tr
        key={c.cuadrilla}
        onClick={() => onSelectCrew(c)}
        className={`cursor-pointer transition ${
          c.is_unassigned ? 'bg-violet-50/30 hover:bg-slate-50' : 'hover:bg-slate-50/90'
        }`}
      >
        <td
          className={`py-2 px-3 font-normal text-slate-800 max-w-[270px] truncate ${
            indented ? 'pl-8 border-l-2 border-l-orange-200/80' : ''
          }`}
          title={c.cuadrilla}
        >
          {c.cuadrilla}
        </td>
        <td className="py-2 px-2.5 font-normal">
          {!indented && <div className="text-slate-800">{c.partner}</div>}
          <div className="text-[10.5px] text-slate-500 truncate max-w-[175px]">{c.zona}</div>
        </td>
        <td className="py-2 px-2 text-center whitespace-nowrap">
          <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-medium border ${st.cls}`}>
            {st.label}
          </span>
        </td>
        <td className="py-2 px-2.5 text-right font-semibold text-slate-900 bg-slate-50/60">
          {fmt(c.total)}
        </td>
        {allStates.map((col) => {
          const val = Number(c.estados?.[col.estado] || 0);
          return (
            <td
              key={col.estado}
              className={`py-2 px-2 text-right ${
                val > 0 ? COL_TEXT_COLOR[col.category] : 'text-slate-300'
              }`}
            >
              {val > 0 ? fmt(val) : '0'}
            </td>
          );
        })}
        <td className="py-2 px-2.5 text-right whitespace-nowrap">
          <span className="font-semibold text-[#FF5500]">{pct(c.efectividad_pct)}</span>
          <span className="text-[10px] text-slate-400 block">Av. {pct(c.avance_pct)}</span>
        </td>
        <td className="py-2 px-2.5 text-right text-[10.5px] text-slate-600 whitespace-nowrap">
          {c.primer_inicio_hm || '--:--'} / {c.ultima_actividad_hm || '--:--'}
        </td>
      </tr>
    );
  };

  return (
    <div
      ref={boardRef}
      className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4"
    >
      {/* === SEGMENTO: BARRA SUPERIOR DE CONTROLES Y MODO TABLA DINÁMICA === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            {pivotByPartner
              ? `${fmt(partnerGroups.length)} partners • ${fmt(visibleCrews.length)} cuad.`
              : `${fmt(visibleCrews.length)} cuadrillas`}
          </span>
          <h3 className="text-sm font-bold text-slate-900">Productividad Técnicos</h3>

          {layoutMode === 'TABLE' && pivotByPartner && partnerGroups.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandAllPartners}
              className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              {allPartnersExpanded ? 'Contraer todo' : 'Expandir todo'}
            </button>
          )}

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
              onClick={() => {
                onChangeLayoutMode('TABLE');
                setPivotByPartner(true);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' && pivotByPartner
                  ? 'bg-white text-[#FF5500] shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              <Building2 size={12} /> Por Partner
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeLayoutMode('TABLE');
                setPivotByPartner(false);
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                layoutMode === 'TABLE' && !pivotByPartner
                  ? 'bg-white text-[#FF5500] shadow-2xs'
                  : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Lista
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
          { id: 'PROGRAMADA' as CrewQuickFilter, label: 'Espera tramo' },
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

      {/* === SEGMENTO: TABLA DINÁMICA AGRUPADA O LISTA PLANA === */}
      {layoutMode === 'TABLE' ? (
        <div ref={scrollRef} className="overflow-x-auto max-h-[580px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs min-w-[1040px]">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-left">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        handleToggleSort(
                          pivotByPartner ? { kind: 'partner' } : { kind: 'cuadrilla' },
                          'asc'
                        )
                      }
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === (pivotByPartner ? 'partner' : 'cuadrilla')
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{pivotByPartner ? 'Partner / Cuadrilla' : 'Cuadrilla'}</span>
                      {renderSortArrow(pivotByPartner ? { kind: 'partner' } : { kind: 'cuadrilla' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openPopoverAt(pivotByPartner ? 'partner' : 'cuadrilla', e)}
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={
                          (pivotByPartner ? selectedPartners.length > 0 : Boolean(localSearch.trim()))
                            ? 'text-[#FF5500]'
                            : 'text-slate-400'
                        }
                      />
                    </button>
                  </div>
                </th>

                <th className="py-2.5 px-2.5 text-left">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'partner' }, 'asc')}
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'partner'
                          ? 'text-[#FF5500]'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <span>{pivotByPartner ? 'Sector / Cuad.' : 'Partner / Sector'}</span>
                      {renderSortArrow({ kind: 'partner' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => openPopoverAt('partner', e)}
                      className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                    >
                      <Filter
                        size={11}
                        className={selectedPartners.length > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                      />
                    </button>
                  </div>
                </th>

                <th className="py-2.5 px-2 text-center">
                  <div className="inline-flex items-center justify-center gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'estado_op' }, 'desc')}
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

                <th className="py-2.5 px-2.5 text-right bg-slate-100/70 text-slate-800">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'total' }, 'desc')}
                      className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                        sortField?.kind === 'total'
                          ? 'text-[#FF5500]'
                          : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      <span>Total</span>
                      {renderSortArrow({ kind: 'total' })}
                    </button>
                    <button
                      type="button"
                      onClick={(e) =>
                        openPopoverAt('num_col', e, { id: 'total', label: 'Total' })
                      }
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

                {allStates.map((st) => {
                  const keyId = `state:${st.estado}`;
                  const field: CrewSortField = { kind: 'state_col', estado: st.estado };
                  const isSorted = sortField && getCrewSortKeyId(sortField) === keyId;
                  const hasMin = Number(numMinFilters[keyId] || 0) > 0;

                  return (
                    <th
                      key={st.estado}
                      title={st.estado}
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
                          <span>{shortStateLabel(st.estado)}</span>
                          {renderSortArrow(field)}
                        </button>
                        <button
                          type="button"
                          onClick={(e) =>
                            openPopoverAt('num_col', e, {
                              id: keyId,
                              label: shortStateLabel(st.estado),
                            })
                          }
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

                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  <div className="inline-flex items-center justify-end gap-1">
                    <button
                      type="button"
                      onClick={() => handleToggleSort({ kind: 'prod' }, 'desc')}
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
                        openPopoverAt('num_col', e, { id: 'prod', label: '% Prod.' })
                      }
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
              {pivotByPartner
                ? partnerGroups.map((grp) => {
                    const isExpanded =
                      Boolean(localSearch.trim()) || Boolean(expandedPartners[grp.partner]);

                    return (
                      <React.Fragment key={grp.partner}>
                        {/* FILA PADRE: RESUMEN DINÁMICO DEL PARTNER */}
                        <tr
                          onClick={() => togglePartnerRow(grp.partner)}
                          className={`cursor-pointer transition select-none ${
                            isExpanded
                              ? 'bg-[#FFF0E5]/55 hover:bg-[#FFF0E5]/80'
                              : 'bg-slate-50/75 hover:bg-slate-100/80'
                          }`}
                        >
                          <td className="py-2.5 px-3 font-bold text-slate-900">
                            <div className="flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronDown size={15} className="text-[#FF5500] shrink-0" />
                              ) : (
                                <ChevronRight size={15} className="text-slate-400 shrink-0" />
                              )}
                              <span>{grp.partner}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-[11px] text-slate-600 font-medium">
                            {fmt(grp.crewsCount)}{' '}
                            {grp.crewsCount === 1 ? 'cuadrilla' : 'cuadrillas'}
                          </td>
                          <td className="py-2.5 px-2 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1 text-[10px]">
                              {grp.enRutaCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-800 font-semibold">
                                  {grp.enRutaCount} ruta
                                </span>
                              )}
                              {grp.paradasCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 font-semibold">
                                  {grp.paradasCount} par.
                                </span>
                              )}
                              {grp.programadasCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">
                                  {grp.programadasCount} esp.
                                </span>
                              )}
                              {grp.sinMovCount > 0 && (
                                <span className="px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 font-semibold">
                                  {grp.sinMovCount} s/m
                                </span>
                              )}
                              {grp.enRutaCount === 0 &&
                                grp.paradasCount === 0 &&
                                grp.sinMovCount === 0 && (
                                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
                                    Activas
                                  </span>
                                )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-bold text-slate-900 bg-slate-100/70">
                            {fmt(grp.total)}
                          </td>
                          {allStates.map((col) => {
                            const val = Number(grp.estados[col.estado] || 0);
                            return (
                              <td
                                key={col.estado}
                                className={`py-2.5 px-2 text-right font-semibold ${
                                  val > 0 ? COL_TEXT_COLOR[col.category] : 'text-slate-300 font-normal'
                                }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                            <span className="font-bold text-[#FF5500]">
                              {pct(grp.efectividad_pct)}
                            </span>
                            <span className="text-[10px] text-slate-500 block">
                              Av. {pct(grp.avance_pct)}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right text-[10.5px] text-slate-600 whitespace-nowrap font-medium">
                            {grp.primer_inicio_hm || '--:--'} / {grp.ultima_actividad_hm || '--:--'}
                          </td>
                        </tr>

                        {/* FILAS HIJAS: CUADRILLAS DEL PARTNER */}
                        {isExpanded && grp.crews.map((c) => renderCrewRow(c, true))}
                      </React.Fragment>
                    );
                  })
                : visibleCrews.map((c) => renderCrewRow(c, false))}
            </tbody>

            {visibleCrews.length > 0 && (
              <tfoot className="sticky bottom-0 bg-slate-900 text-white font-medium text-xs tabular-nums">
                <tr>
                  <td colSpan={3} className="py-2.5 px-3 text-left text-[10.5px]">
                    Total ({fmt(partnerGroups.length)} partners • {fmt(visibleCrews.length)} cuadrillas)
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
        /* === SEGMENTO: VISTA TARJETAS === */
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
                    <div className="text-xs font-normal text-slate-900 truncate">{c.cuadrilla}</div>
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
                        {shortStateLabel(s.estado)}: {cnt}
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

      <CuadrillasColumnPopover
        openPopover={openPopover}
        coords={popoverCoords}
        activeNumTarget={activeNumTarget}
        localSearch={localSearch}
        onChangeLocalSearch={onChangeLocalSearch}
        partnerSearch={partnerSearch}
        onChangePartnerSearch={setPartnerSearch}
        filteredPartnerOptions={filteredPartnerOptions}
        selectedPartners={selectedPartners}
        onTogglePartner={(p) =>
          setSelectedPartners((prev) =>
            prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
          )
        }
        onClearPartners={() => setSelectedPartners([])}
        stateBadges={STATE_BADGE}
        selectedEstadosOperativos={selectedEstadosOperativos}
        onToggleEstadoOp={(st) =>
          setSelectedEstadosOperativos((prev) =>
            prev.includes(st) ? prev.filter((x) => x !== st) : [...prev, st]
          )
        }
        onClearEstadosOp={() => setSelectedEstadosOperativos([])}
        numMinFilters={numMinFilters}
        onSetNumMin={setNumMinForKey}
        onClose={() => {
          setOpenPopover(null);
          setActiveNumTarget(null);
        }}
      />

      {visibleCrews.length === 0 && (
        <div className="py-8 text-center text-xs text-slate-400">
          No hay cuadrillas que coincidan con los filtros aplicados.
        </div>
      )}
    </div>
  );
}