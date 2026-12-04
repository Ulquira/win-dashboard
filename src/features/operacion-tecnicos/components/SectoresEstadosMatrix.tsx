import React, { useState, useMemo, useRef, useEffect } from 'react';
import { MapPin, Search, Filter, RotateCcw } from 'lucide-react';
import {
  EstadoCategory,
  EstadoSummaryItem,
  SectorEstadosItem,
} from '../types/tecnicos.types';

// === SEGMENTO: MATRIZ DE SECTORES CON FILTROS POPOVER POR COLUMNA ===
interface SectoresEstadosMatrixProps {
  sectors: SectorEstadosItem[];
  allStates: EstadoSummaryItem[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
  searchSector: string;
  onChangeSearchSector: (val: string) => void;
}

// === SEGMENTO: POPOVER FLOTANTE SIN RECORTE EN SECTORES ===
type SectorColPopover = 'techs' | 'total' | 'eff' | null;
interface SectorPopoverCoords {
  top: number;
  left: number;
}

const COL_STYLE: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-medium',
  CURSO: 'text-sky-700 font-normal',
  PEND: 'text-indigo-700 font-normal',
  REGESTION: 'text-amber-700 font-normal',
  CANCEL: 'text-rose-600 font-normal',
};

function shortSectorCol(raw: string): string {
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

export function SectoresEstadosMatrix({
  sectors,
  allStates,
  selectedSector,
  onSelectSector,
  searchSector,
  onChangeSearchSector,
}: SectoresEstadosMatrixProps) {
  const [openPopover, setOpenPopover] = useState<SectorColPopover>(null);
  const [popoverCoords, setPopoverCoords] = useState<SectorPopoverCoords | null>(null);
  const [minTechs, setMinTechs] = useState<string>('');
  const [minTotal, setMinTotal] = useState<string>('');
  const [minEff, setMinEff] = useState<string>('');

  const boxRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setOpenPopover(null);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  const toggleSectorPopover = (
    key: Exclude<SectorColPopover, null>,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    if (openPopover === key) {
      setOpenPopover(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    setPopoverCoords({
      top: rect.bottom + 6,
      left: Math.max(12, Math.min(rect.left, window.innerWidth - 200)),
    });
    setOpenPopover(key);
  };

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const pct = (n?: number) => `${Number(n || 0).toFixed(1).replace('.', ',')}%`;

  const visibleSectors = useMemo(() => {
    const tMin = Number(minTechs || 0);
    const totMin = Number(minTotal || 0);
    const effMin = Number(minEff || 0);

    return sectors.filter((s) => {
      if (tMin > 0 && s.tecnicos_activos < tMin) return false;
      if (totMin > 0 && s.total < totMin) return false;
      if (effMin > 0 && s.efectividad_pct < effMin) return false;
      return true;
    });
  }, [sectors, minTechs, minTotal, minEff]);

  const hasFilters =
    Boolean(searchSector.trim()) ||
    selectedSector !== 'TODAS' ||
    Number(minTechs || 0) > 0 ||
    Number(minTotal || 0) > 0 ||
    Number(minEff || 0) > 0;

  const clearFilters = () => {
    onChangeSearchSector('');
    onSelectSector('TODAS');
    setMinTechs('');
    setMinTotal('');
    setMinEff('');
    setOpenPopover(null);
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

  return (
    <div
      ref={boxRef}
      className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <MapPin size={16} />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            Sectores Operativos ({fmt(visibleSectors.length)})
          </h3>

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

        <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-52 focus-within:border-[#FF5500]">
          <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
          <input
            type="text"
            placeholder="Buscar sector..."
            value={searchSector}
            onChange={(e) => onChangeSearchSector(e.target.value)}
            className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
          />
        </div>
      </div>

      <div ref={scrollRef} className="overflow-x-auto max-h-[500px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs min-w-[1020px]">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-3 text-left">Sector</th>

              <th className="py-2.5 px-2 text-center">
                <button
                  type="button"
                  onClick={(e) => toggleSectorPopover('techs', e)}
                  className={`inline-flex items-center gap-1 uppercase cursor-pointer ${
                    Number(minTechs || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>Téc.</span>
                  <Filter size={10} className={Number(minTechs || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'} />
                </button>
              </th>

              <th className="py-2.5 px-2.5 text-right bg-slate-100/70 text-slate-800">
                <button
                  type="button"
                  onClick={(e) => toggleSectorPopover('total', e)}
                  className={`inline-flex items-center justify-end gap-1 uppercase cursor-pointer ${
                    Number(minTotal || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-700'
                  }`}
                >
                  <span>Total</span>
                  <Filter size={10} className={Number(minTotal || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'} />
                </button>
              </th>

              {allStates.map((st) => (
                <th
                  key={st.estado}
                  title={st.estado}
                  className="py-2.5 px-2 text-right whitespace-nowrap"
                >
                  {shortSectorCol(st.estado)}
                </th>
              ))}

              <th className="py-2.5 px-2 text-right whitespace-nowrap">Sin Téc.</th>
              <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Fin / Téc.</th>

              <th className="py-2.5 px-3 text-right whitespace-nowrap">
                <button
                  type="button"
                  onClick={(e) => toggleSectorPopover('eff', e)}
                  className={`inline-flex items-center justify-end gap-1 uppercase cursor-pointer ${
                    Number(minEff || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <span>% Efect.</span>
                  <Filter size={10} className={Number(minEff || 0) > 0 ? 'text-[#FF5500]' : 'text-slate-400'} />
                </button>
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 tabular-nums font-normal">
            {visibleSectors.map((sec) => {
              const active = selectedSector === sec.sector;
              return (
                <tr
                  key={sec.sector}
                  onClick={() => onSelectSector(active ? 'TODAS' : sec.sector)}
                  className={`cursor-pointer transition ${
                    active ? 'bg-[#FFF0E5]/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="py-2.5 px-3 font-normal text-slate-900 whitespace-nowrap">
                    {sec.sector}
                  </td>
                  <td className="py-2.5 px-2 text-center text-slate-700">
                    {fmt(sec.tecnicos_activos)}
                  </td>
                  <td className="py-2.5 px-2.5 text-right font-semibold text-slate-900 bg-slate-50/60">
                    {fmt(sec.total)}
                  </td>
                  {allStates.map((col) => {
                    const cnt = Number(sec.estados?.[col.estado] || 0);
                    return (
                      <td
                        key={col.estado}
                        className={`py-2.5 px-2 text-right ${
                          cnt > 0 ? COL_STYLE[col.category] : 'text-slate-300'
                        }`}
                      >
                        {cnt > 0 ? fmt(cnt) : '0'}
                      </td>
                    );
                  })}
                  <td className="py-2.5 px-2 text-right text-violet-700">
                    {sec.sin_asignar > 0 ? fmt(sec.sin_asignar) : '0'}
                  </td>
                  <td className="py-2.5 px-2.5 text-right text-slate-700">
                    {sec.fin_por_tecnico}{' '}
                    <span className="text-[10px] text-slate-400">({sec.ots_por_tecnico})</span>
                  </td>
                  <td className="py-2.5 px-3 text-right w-36">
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
            })}
          </tbody>

          {visibleSectors.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-900 text-white font-medium text-xs tabular-nums">
              <tr>
                <td colSpan={2} className="py-2.5 px-3 text-left text-[10.5px]">
                  Total ({fmt(visibleSectors.length)})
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

      {openPopover && popoverCoords && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ top: popoverCoords.top, left: popoverCoords.left }}
          className="fixed z-50 w-48 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 text-xs text-slate-700 space-y-2"
        >
          {openPopover === 'techs' && (
            <>
              <label className="block text-[11px] text-slate-500">Mín. técnicos activos</label>
              <input
                type="number"
                autoFocus
                min={0}
                placeholder="Ej. 5"
                value={minTechs}
                onChange={(e) => setMinTechs(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-xs focus:outline-none focus:border-[#FF5500]"
              />
              <div className="flex justify-between text-[11px]">
                <button type="button" onClick={() => setMinTechs('')} className="text-slate-400 cursor-pointer">
                  Limpiar
                </button>
                <button type="button" onClick={() => setOpenPopover(null)} className="text-[#FF5500] font-medium cursor-pointer">
                  Listo
                </button>
              </div>
            </>
          )}

          {openPopover === 'total' && (
            <>
              <label className="block text-[11px] text-slate-500">Mínimo de órdenes</label>
              <input
                type="number"
                autoFocus
                min={0}
                placeholder="Ej. 20"
                value={minTotal}
                onChange={(e) => setMinTotal(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-xs focus:outline-none focus:border-[#FF5500]"
              />
              <div className="flex justify-between text-[11px]">
                <button type="button" onClick={() => setMinTotal('')} className="text-slate-400 cursor-pointer">
                  Limpiar
                </button>
                <button type="button" onClick={() => setOpenPopover(null)} className="text-[#FF5500] font-medium cursor-pointer">
                  Listo
                </button>
              </div>
            </>
          )}

          {openPopover === 'eff' && (
            <>
              <label className="block text-[11px] text-slate-500">% efectividad mínimo</label>
              <input
                type="number"
                autoFocus
                min={0}
                max={100}
                placeholder="Ej. 30"
                value={minEff}
                onChange={(e) => setMinEff(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2 py-1 text-xs focus:outline-none focus:border-[#FF5500]"
              />
              <div className="flex justify-between text-[11px]">
                <button type="button" onClick={() => setMinEff('')} className="text-slate-400 cursor-pointer">
                  Limpiar
                </button>
                <button type="button" onClick={() => setOpenPopover(null)} className="text-[#FF5500] font-medium cursor-pointer">
                  Listo
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}