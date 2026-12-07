import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  MapPin,
  Search,
  Filter,
  RotateCcw,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  ChevronDown,
  ClipboardList,
} from 'lucide-react';
import type {
  EstadoCategory,
  EstadoSummaryItem,
  SectorEstadosItem,
} from '../types/tecnicos.types';
import {
  type SectorSortField,
  type SortDirection,
  getSectorSortKeyId,
  groupSectorsByProvincia,
  shortStateLabel,
  sortSectorsList,
} from '../utils/pivotGrouping';

// === SEGMENTO: PROPIEDADES Y ESTILOS DE MATRIZ DE SECTORES ===
interface SectoresEstadosMatrixProps {
  sectors: SectorEstadosItem[];
  allStates: EstadoSummaryItem[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
  searchSector: string;
  onChangeSearchSector: (val: string) => void;
}

interface SectorNumTarget {
  id: string;
  label: string;
}

const COL_STYLE: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-medium',
  CURSO: 'text-sky-700 font-normal',
  PEND: 'text-indigo-700 font-normal',
  REGESTION: 'text-amber-700 font-normal',
  CANCEL: 'text-rose-600 font-normal',
};

// === SEGMENTO: TABLA DINÁMICA PROVINCIA -> SECTORES OPERATIVOS ===
export function SectoresEstadosMatrix({
  sectors,
  allStates,
  selectedSector,
  onSelectSector,
  searchSector,
  onChangeSearchSector,
}: SectoresEstadosMatrixProps) {
  const [pivotByProvincia, setPivotByProvincia] = useState<boolean>(true);
  const [expandedProvincias, setExpandedProvincias] = useState<Record<string, boolean>>({});

  const [sortField, setSortField] = useState<SectorSortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const [activeNumTarget, setActiveNumTarget] = useState<SectorNumTarget | null>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number } | null>(null);
  const [numMinFilters, setNumMinFilters] = useState<Record<string, string>>({});

  const boxRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setActiveNumTarget(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setActiveNumTarget(null);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number) => `${Number(n || 0).toFixed(1).replace('.', ',')}%`;

  const handleToggleSort = (field: SectorSortField, defaultDir: SortDirection = 'desc') => {
    const curId = sortField ? getSectorSortKeyId(sortField) : null;
    const nextId = getSectorSortKeyId(field);
    if (curId === nextId) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortDir(defaultDir);
    }
  };

  const toggleNumPopover = (target: SectorNumTarget, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (activeNumTarget?.id === target.id) {
      setActiveNumTarget(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setPopoverCoords({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 210)),
    });
    setActiveNumTarget(target);
  };

  const setNumMin = (keyId: string, val: string) => {
    setNumMinFilters((prev) => {
      const next = { ...prev };
      if (val === '' || Number(val) <= 0) delete next[keyId];
      else next[keyId] = val;
      return next;
    });
  };

  const activeNumFilterEntries = useMemo(
    () => Object.entries(numMinFilters).filter(([, v]) => String(v).trim() !== '' && Number(v) > 0),
    [numMinFilters]
  );

  // === SEGMENTO: FILTRADO Y AGRUPACIÓN POR PROVINCIA ===
  const filteredBaseSectors = useMemo(() => {
    return sectors.filter((s) => {
      for (const [kId, rawMin] of activeNumFilterEntries) {
        const minVal = Number(rawMin);
        if (kId === 'techs' && Number(s.tecnicos_activos || 0) < minVal) return false;
        if (kId === 'total' && Number(s.total || 0) < minVal) return false;
        if (kId === 'eff' && Number(s.efectividad_pct || 0) < minVal) return false;
        if (kId.startsWith('state:')) {
          const estName = kId.slice(6);
          if (Number(s.estados?.[estName] || 0) < minVal) return false;
        }
      }
      return true;
    });
  }, [sectors, activeNumFilterEntries]);

  const visibleSectors = useMemo(
    () => sortSectorsList(filteredBaseSectors, sortField, sortDir),
    [filteredBaseSectors, sortField, sortDir]
  );

  const provinciaGroups = useMemo(
    () => groupSectorsByProvincia(filteredBaseSectors, allStates, sortField, sortDir),
    [filteredBaseSectors, allStates, sortField, sortDir]
  );

  const allProvinciasExpanded =
    provinciaGroups.length > 0 &&
    provinciaGroups.every((g) => Boolean(expandedProvincias[g.provincia]));

  const toggleExpandAllProvincias = () => {
    if (allProvinciasExpanded) {
      setExpandedProvincias({});
    } else {
      const next: Record<string, boolean> = {};
      for (const g of provinciaGroups) next[g.provincia] = true;
      setExpandedProvincias(next);
    }
  };

  const toggleProvinciaRow = (prov: string) => {
    setExpandedProvincias((prev) => ({ ...prev, [prov]: !prev[prov] }));
  };

  const hasFilters =
    Boolean(searchSector.trim()) ||
    selectedSector !== 'TODAS' ||
    activeNumFilterEntries.length > 0 ||
    Boolean(sortField);

  const clearFilters = () => {
    onChangeSearchSector('');
    onSelectSector('TODAS');
    setNumMinFilters({});
    setSortField(null);
    setActiveNumTarget(null);
  };

  const renderArrow = (field: SectorSortField) => {
    if (!sortField || getSectorSortKeyId(sortField) !== getSectorSortKeyId(field)) return null;
    return sortDir === 'asc' ? (
      <ArrowUp size={10} className="text-[#FF5500] shrink-0" />
    ) : (
      <ArrowDown size={10} className="text-[#FF5500] shrink-0" />
    );
  };

  const sectorStateTotals: Record<string, number> = {};
  let totalOts = 0;
  let totalFin = 0;
  let totalSinAsignar = 0;

  for (const s of visibleSectors) {
    totalOts += s.total;
    totalFin += s.finalizadas;
    totalSinAsignar += s.sin_asignar;
    for (const st of allStates) {
      sectorStateTotals[st.estado] =
        (sectorStateTotals[st.estado] || 0) + Number(s.estados?.[st.estado] || 0);
    }
  }

  const renderSectorRow = (sec: SectorEstadosItem, indented: boolean) => {
    const active = selectedSector === sec.sector;
    return (
      <tr
        key={sec.sector}
        onClick={() => onSelectSector(active ? 'TODAS' : sec.sector)}
        className={`cursor-pointer transition ${
          active ? 'bg-[#FFF0E5]/70' : 'hover:bg-slate-50/90'
        }`}
      >
        <td
          className={`py-2 px-3 font-normal text-slate-800 whitespace-nowrap ${
            indented ? 'pl-8 border-l-2 border-l-orange-200/80' : ''
          }`}
        >
          {sec.sector}
        </td>
        <td className="py-2 px-2 text-center text-slate-700">{fmt(sec.tecnicos_activos)}</td>
        <td className="py-2 px-2.5 text-right font-semibold text-slate-900 bg-slate-50/60">
          {fmt(sec.total)}
        </td>
        {allStates.map((col) => {
          const cnt = Number(sec.estados?.[col.estado] || 0);
          return (
            <td
              key={col.estado}
              className={`py-2 px-2 text-right ${
                cnt > 0 ? COL_STYLE[col.category] : 'text-slate-300'
              }`}
            >
              {cnt > 0 ? fmt(cnt) : '0'}
            </td>
          );
        })}
        <td className="py-2 px-2 text-right text-violet-700">
          {sec.sin_asignar > 0 ? fmt(sec.sin_asignar) : '0'}
        </td>
        <td className="py-2 px-2.5 text-right text-slate-700">
          {sec.fin_por_tecnico}{' '}
          <span className="text-[10px] text-slate-400">({sec.ots_por_tecnico})</span>
        </td>
        <td className="py-2 px-3 text-right w-36">
          <div className="flex items-center justify-end gap-2">
            <div className="w-14 h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-500 rounded-full"
                style={{ width: `${Math.min(100, sec.efectividad_pct)}%` }}
              />
            </div>
            <span className="font-semibold text-emerald-700 w-11 text-right">
              {pct(sec.efectividad_pct)}
            </span>
          </div>
        </td>
      </tr>
    );
  };

  return (
    <div
      ref={boxRef}
      className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4"
    >
      {/* === SEGMENTO: CABECERA CON SELECTOR POR PROVINCIA / LISTA === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <MapPin size={16} />
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            {pivotByProvincia
              ? `${fmt(provinciaGroups.length)} provincias • ${fmt(visibleSectors.length)} sect.`
              : `${fmt(visibleSectors.length)} sectores`}
          </span>
          <h3 className="text-sm font-bold text-slate-900">Sectores Operativos</h3>

          {pivotByProvincia && provinciaGroups.length > 0 && (
            <button
              type="button"
              onClick={toggleExpandAllProvincias}
              className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              {allProvinciasExpanded ? 'Contraer todo' : 'Expandir todo'}
            </button>
          )}

          {selectedSector !== 'TODAS' && (
            <button
              type="button"
              onClick={() => onSelectSector('TODAS')}
              className="px-2.5 py-1 rounded-xl bg-[#FFF0E5] text-[#FF5500] font-medium text-xs cursor-pointer"
            >
              {selectedSector} ✕
            </button>
          )}

          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10.5px] font-medium cursor-pointer"
            >
              <RotateCcw size={11} /> Limpiar
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-52 focus-within:border-[#FF5500]">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar provincia o sector..."
              value={searchSector}
              onChange={(e) => onChangeSearchSector(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
            />
          </div>

          <div className="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setPivotByProvincia(true)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                pivotByProvincia ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <MapPin size={12} /> Por Provincia
            </button>
            <button
              type="button"
              onClick={() => setPivotByProvincia(false)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                !pivotByProvincia ? 'bg-white text-[#FF5500] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList size={12} /> Lista
            </button>
          </div>
        </div>
      </div>

      {/* === SEGMENTO: TABLA DINÁMICA PROVINCIA -> SECTORES === */}
      <div ref={scrollRef} className="overflow-x-auto max-h-[520px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs min-w-[1020px]">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-3 text-left">
                <button
                  type="button"
                  onClick={() => handleToggleSort({ kind: 'sector' }, 'asc')}
                  className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                    sortField?.kind === 'sector'
                      ? 'text-[#FF5500]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>{pivotByProvincia ? 'Provincia / Sector' : 'Sector'}</span>
                  {renderArrow({ kind: 'sector' })}
                </button>
              </th>

              <th className="py-2.5 px-2 text-center">
                <div className="inline-flex items-center justify-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'techs' }, 'desc')}
                    className={`inline-flex items-center gap-0.5 uppercase cursor-pointer ${
                      sortField?.kind === 'techs'
                        ? 'text-[#FF5500]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>Téc.</span>
                    {renderArrow({ kind: 'techs' })}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => toggleNumPopover({ id: 'techs', label: 'Téc.' }, e)}
                    className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Filter
                      size={10}
                      className={Number(numMinFilters['techs'] || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                    />
                  </button>
                </div>
              </th>

              <th className="py-2.5 px-2.5 text-right bg-slate-100/70 text-slate-800">
                <div className="inline-flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'total' }, 'desc')}
                    className={`inline-flex items-center gap-0.5 uppercase cursor-pointer ${
                      sortField?.kind === 'total'
                        ? 'text-[#FF5500]'
                        : 'text-slate-700 hover:text-slate-900'
                    }`}
                  >
                    <span>Total</span>
                    {renderArrow({ kind: 'total' })}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => toggleNumPopover({ id: 'total', label: 'Total' }, e)}
                    className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Filter
                      size={10}
                      className={Number(numMinFilters['total'] || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                    />
                  </button>
                </div>
              </th>

              {allStates.map((st) => {
                const keyId = `state:${st.estado}`;
                const field: SectorSortField = { kind: 'state_col', estado: st.estado };
                const isSorted = sortField && getSectorSortKeyId(sortField) === keyId;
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
                        {renderArrow(field)}
                      </button>
                      <button
                        type="button"
                        onClick={(e) =>
                          toggleNumPopover({ id: keyId, label: shortStateLabel(st.estado) }, e)
                        }
                        className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                      >
                        <Filter
                          size={10}
                          className={Number(numMinFilters[keyId] || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                        />
                      </button>
                    </div>
                  </th>
                );
              })}

              <th className="py-2.5 px-2 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleToggleSort({ kind: 'sin_tec' }, 'desc')}
                  className={`inline-flex items-center justify-end gap-0.5 uppercase cursor-pointer ${
                    sortField?.kind === 'sin_tec'
                      ? 'text-[#FF5500]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Sin Téc.</span>
                  {renderArrow({ kind: 'sin_tec' })}
                </button>
              </th>

              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => handleToggleSort({ kind: 'fin_tec' }, 'desc')}
                  className={`inline-flex items-center justify-end gap-0.5 uppercase cursor-pointer ${
                    sortField?.kind === 'fin_tec'
                      ? 'text-[#FF5500]'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Fin / Téc.</span>
                  {renderArrow({ kind: 'fin_tec' })}
                </button>
              </th>

              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <div className="inline-flex items-center justify-end gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleToggleSort({ kind: 'eff' }, 'desc')}
                    className={`inline-flex items-center gap-0.5 uppercase cursor-pointer ${
                      sortField?.kind === 'eff'
                        ? 'text-[#FF5500]'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>% Efect.</span>
                    {renderArrow({ kind: 'eff' })}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => toggleNumPopover({ id: 'eff', label: '% Efect.' }, e)}
                    className="p-0.5 rounded hover:bg-slate-200/70 cursor-pointer"
                  >
                    <Filter
                      size={10}
                      className={Number(numMinFilters['eff'] || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'}
                    />
                  </button>
                </div>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 tabular-nums font-normal">
            {pivotByProvincia
              ? provinciaGroups.map((grp) => {
                  const hasSelectedChild = grp.sectors.some((s) => s.sector === selectedSector);
                  const isExpanded =
                    Boolean(searchSector.trim()) ||
                    hasSelectedChild ||
                    Boolean(expandedProvincias[grp.provincia]);

                  return (
                    <React.Fragment key={grp.provincia}>
                      {/* FILA PADRE: PROVINCIA */}
                      <tr
                        onClick={() => toggleProvinciaRow(grp.provincia)}
                        className={`cursor-pointer transition select-none ${
                          isExpanded
                            ? 'bg-[#FFF0E5]/55 hover:bg-[#FFF0E5]/80'
                            : 'bg-slate-50/75 hover:bg-slate-100/80'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            {isExpanded ? (
                              <ChevronDown size={15} className="text-[#FF5500] shrink-0" />
                            ) : (
                              <ChevronRight size={15} className="text-slate-400 shrink-0" />
                            )}
                            <span>{grp.provincia}</span>
                            <span className="px-2 py-0.5 rounded-full bg-white/90 border border-slate-200 text-[10px] font-medium text-slate-500">
                              {grp.sectoresCount} {grp.sectoresCount === 1 ? 'sector' : 'sectores'}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-center font-semibold text-slate-800">
                          {fmt(grp.tecnicos_activos)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-bold text-slate-900 bg-slate-100/70">
                          {fmt(grp.total)}
                        </td>
                        {allStates.map((col) => {
                          const cnt = Number(grp.estados[col.estado] || 0);
                          return (
                            <td
                              key={col.estado}
                              className={`py-2.5 px-2 text-right font-semibold ${
                                cnt > 0 ? COL_STYLE[col.category] : 'text-slate-300 font-normal'
                              }`}
                            >
                              {cnt > 0 ? fmt(cnt) : '0'}
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-2 text-right font-semibold text-violet-700">
                          {grp.sin_asignar > 0 ? fmt(grp.sin_asignar) : '0'}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-semibold text-slate-800">
                          {grp.fin_por_tecnico}{' '}
                          <span className="text-[10px] text-slate-400 font-normal">
                            ({grp.ots_por_tecnico})
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right w-36">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-14 h-2 bg-slate-200/80 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-emerald-600 rounded-full"
                                style={{ width: `${Math.min(100, grp.efectividad_pct)}%` }}
                              />
                            </div>
                            <span className="font-bold text-emerald-800 w-11 text-right">
                              {pct(grp.efectividad_pct)}
                            </span>
                          </div>
                        </td>
                      </tr>

                      {/* FILAS HIJAS: SECTORES OPERATIVOS DE LA PROVINCIA */}
                      {isExpanded && grp.sectors.map((sec) => renderSectorRow(sec, true))}
                    </React.Fragment>
                  );
                })
              : visibleSectors.map((sec) => renderSectorRow(sec, false))}
          </tbody>

          {visibleSectors.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-900 text-white font-medium text-xs tabular-nums">
              <tr>
                <td colSpan={2} className="py-2.5 px-3 text-left text-[10.5px]">
                  Total ({fmt(provinciaGroups.length)} provincias • {fmt(visibleSectors.length)} sectores)
                </td>
                <td className="py-2.5 px-2.5 text-right">{fmt(totalOts)}</td>
                {allStates.map((st) => (
                  <td key={st.estado} className="py-2.5 px-2 text-right">
                    {fmt(sectorStateTotals[st.estado] || 0)}
                  </td>
                ))}
                <td className="py-2.5 px-2 text-right text-violet-300">{fmt(totalSinAsignar)}</td>
                <td className="py-2.5 px-2.5" />
                <td className="py-2.5 px-3 text-right text-emerald-300">
                  {totalOts > 0 ? pct((totalFin / totalOts) * 100) : '0,0%'}
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* === SEGMENTO: POPOVER FLOTANTE DE FILTRO MÍNIMO === */}
      {activeNumTarget && popoverCoords && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ top: popoverCoords.top, left: popoverCoords.left }}
          className="fixed z-50 w-52 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 text-xs text-slate-700 space-y-2"
        >
          <div>
            <label className="block text-[10.5px] text-slate-500 mb-1">
              {activeNumTarget.label} — Valor mínimo
            </label>
            <input
              type="number"
              autoFocus
              min={0}
              placeholder="Ej. 5"
              value={numMinFilters[activeNumTarget.id] || ''}
              onChange={(e) => setNumMin(activeNumTarget.id, e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-xs focus:outline-none focus:border-[#FF5500]"
            />
          </div>
          <div className="flex justify-between text-[11px]">
            <button
              type="button"
              onClick={() => setNumMin(activeNumTarget.id, '')}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={() => setActiveNumTarget(null)}
              className="text-[#FF5500] font-medium cursor-pointer"
            >
              Listo
            </button>
          </div>
        </div>
      )}
    </div>
  );
}