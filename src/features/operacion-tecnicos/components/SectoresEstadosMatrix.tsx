import React, { useState, useMemo } from 'react';
import { MapPin, Search } from 'lucide-react';
import {
  EstadoCategory,
  EstadoSummaryItem,
  SectorEstadosItem,
} from '../types/tecnicos.types';

// === SEGMENTO: MATRIZ DE SECTORES CON FILTROS POR COLUMNA Y TÍTULOS RESUMIDOS ===
interface SectoresEstadosMatrixProps {
  sectors: SectorEstadosItem[];
  allStates: EstadoSummaryItem[];
  selectedSector: string;
  onSelectSector: (sector: string) => void;
  searchSector: string;
  onChangeSearchSector: (val: string) => void;
}

const COL_STYLE: Record<EstadoCategory, string> = {
  FIN: 'text-emerald-700 font-semibold',
  CURSO: 'text-sky-700 font-medium',
  PEND: 'text-indigo-700 font-medium',
  REGESTION: 'text-amber-700 font-medium',
  CANCEL: 'text-rose-600 font-medium',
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
  const [minTechs, setMinTechs] = useState<string>('');
  const [minTotal, setMinTotal] = useState<string>('');
  const [minEff, setMinEff] = useState<string>('');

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
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <MapPin size={16} />
          </div>
          <h3 className="text-sm font-bold text-slate-900">
            Sectores Operativos ({fmt(visibleSectors.length)})
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedSector !== 'TODAS' && (
            <button
              type="button"
              onClick={() => onSelectSector('TODAS')}
              className="px-2.5 py-1.5 rounded-xl bg-[#FFF0E5] text-[#FF5500] font-semibold text-xs cursor-pointer"
            >
              {selectedSector} ✕
            </button>
          )}

          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-52">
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
      </div>

      <div className="overflow-x-auto max-h-[500px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs min-w-[1020px]">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="py-2 px-3 text-left">Sector</th>
              <th className="py-2 px-2 text-center">Téc.</th>
              <th className="py-2 px-2.5 text-right bg-slate-100/70 text-slate-800">Total</th>
              {allStates.map((st) => (
                <th
                  key={st.estado}
                  title={st.estado}
                  className="py-2 px-2 text-right whitespace-nowrap"
                >
                  {shortSectorCol(st.estado)}
                </th>
              ))}
              <th className="py-2 px-2 text-right">Sin Téc.</th>
              <th className="py-2 px-2.5 text-right">Fin / Téc.</th>
              <th className="py-2 px-3 text-right">% Efect.</th>
            </tr>

            {/* FILA DE FILTROS POR COLUMNA */}
            <tr className="bg-slate-100/80 border-b border-slate-200 text-[10px] normal-case">
              <th className="py-1.5 px-3 text-left font-normal text-slate-400">Clic = filtrar</th>
              <th className="py-1.5 px-1.5 text-center font-normal">
                <input
                  type="number"
                  min={0}
                  placeholder="Mín."
                  value={minTechs}
                  onChange={(e) => setMinTechs(e.target.value)}
                  className="w-12 bg-white border border-slate-200 rounded-lg px-1 py-1 text-[10.5px] text-center text-slate-700 focus:outline-none"
                />
              </th>
              <th className="py-1.5 px-2 text-right font-normal">
                <input
                  type="number"
                  min={0}
                  placeholder="Mín."
                  value={minTotal}
                  onChange={(e) => setMinTotal(e.target.value)}
                  className="w-14 bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-[10.5px] text-right text-slate-700 focus:outline-none"
                />
              </th>
              {allStates.map((st) => (
                <th key={st.estado} className="py-1.5 px-1.5 text-right font-normal text-slate-300">
                  -
                </th>
              ))}
              <th className="py-1.5 px-1.5 text-right font-normal text-slate-300">-</th>
              <th className="py-1.5 px-1.5 text-right font-normal text-slate-300">-</th>
              <th className="py-1.5 px-2 text-right font-normal">
                <input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="% mín."
                  value={minEff}
                  onChange={(e) => setMinEff(e.target.value)}
                  className="w-14 bg-white border border-slate-200 rounded-lg px-1.5 py-1 text-[10.5px] text-right text-slate-700 focus:outline-none"
                />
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
            <tfoot className="sticky bottom-0 bg-slate-900 text-white font-semibold text-xs tabular-nums">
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
    </div>
  );
}