import React from 'react';
import { Check } from 'lucide-react';
import type { CrewOperationalState } from '../types/tecnicos.types';

// === SEGMENTO: PROPIEDADES DEL POPOVER FLOTANTE DE FILTROS ===
export type ColumnPopoverKey = 'cuadrilla' | 'partner' | 'estado' | 'num_col' | null;

export interface NumFilterTarget {
  id: string;
  label: string;
}

interface CuadrillasColumnPopoverProps {
  openPopover: ColumnPopoverKey;
  coords: { top: number; left: number } | null;
  activeNumTarget: NumFilterTarget | null;
  localSearch: string;
  onChangeLocalSearch: (s: string) => void;
  partnerSearch: string;
  onChangePartnerSearch: (s: string) => void;
  filteredPartnerOptions: string[];
  selectedPartners: string[];
  onTogglePartner: (p: string) => void;
  onClearPartners: () => void;
  stateBadges: Record<CrewOperationalState, { label: string; cls: string }>;
  selectedEstadosOperativos: CrewOperationalState[];
  onToggleEstadoOp: (st: CrewOperationalState) => void;
  onClearEstadosOp: () => void;
  numMinFilters: Record<string, string>;
  onSetNumMin: (keyId: string, val: string) => void;
  onClose: () => void;
}

// === SEGMENTO: COMPONENTE POPOVER FLOTANTE SIN RECORTE POR SCROLL ===
export function CuadrillasColumnPopover({
  openPopover,
  coords,
  activeNumTarget,
  localSearch,
  onChangeLocalSearch,
  partnerSearch,
  onChangePartnerSearch,
  filteredPartnerOptions,
  selectedPartners,
  onTogglePartner,
  onClearPartners,
  stateBadges,
  selectedEstadosOperativos,
  onToggleEstadoOp,
  onClearEstadosOp,
  numMinFilters,
  onSetNumMin,
  onClose,
}: CuadrillasColumnPopoverProps) {
  if (!openPopover || !coords) return null;

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      style={{ top: coords.top, left: coords.left }}
      className="fixed z-50 w-60 bg-white border border-slate-200 rounded-2xl shadow-2xl p-3 text-xs text-slate-700 space-y-2.5"
    >
      {openPopover === 'cuadrilla' && (
        <>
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
              onClick={onClose}
              className="text-[#FF5500] font-medium cursor-pointer"
            >
              Listo
            </button>
          </div>
        </>
      )}

      {openPopover === 'partner' && (
        <>
          <input
            type="text"
            autoFocus
            placeholder="Buscar partner..."
            value={partnerSearch}
            onChange={(e) => onChangePartnerSearch(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
          />
          <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
            {filteredPartnerOptions.map((p) => {
              const checked = selectedPartners.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onTogglePartner(p)}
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
              onClick={onClearPartners}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#FF5500] font-medium cursor-pointer"
            >
              Listo
            </button>
          </div>
        </>
      )}

      {openPopover === 'estado' && (
        <>
          <div className="space-y-1">
            {(Object.keys(stateBadges) as CrewOperationalState[]).map((stKey) => {
              const checked = selectedEstadosOperativos.includes(stKey);
              return (
                <button
                  key={stKey}
                  type="button"
                  onClick={() => onToggleEstadoOp(stKey)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-left cursor-pointer ${
                    checked ? 'bg-[#FFF0E5] text-[#FF5500] font-medium' : 'hover:bg-slate-50'
                  }`}
                >
                  <span>{stateBadges[stKey].label}</span>
                  {checked && <Check size={13} />}
                </button>
              );
            })}
          </div>
          <div className="flex justify-between pt-1 border-t border-slate-100 text-[11px]">
            <button
              type="button"
              onClick={onClearEstadosOp}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#FF5500] font-medium cursor-pointer"
            >
              Listo
            </button>
          </div>
        </>
      )}

      {openPopover === 'num_col' && activeNumTarget && (
        <>
          <div>
            <label className="block text-[10.5px] text-slate-500 mb-1">
              {activeNumTarget.label} — Valor mínimo
            </label>
            <input
              type="number"
              autoFocus
              min={0}
              placeholder="Ej. 1"
              value={numMinFilters[activeNumTarget.id] || ''}
              onChange={(e) => onSetNumMin(activeNumTarget.id, e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#FF5500]"
            />
          </div>
          <div className="flex justify-between text-[11px]">
            <button
              type="button"
              onClick={() => onSetNumMin(activeNumTarget.id, '')}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              Limpiar
            </button>
            <button
              type="button"
              onClick={onClose}
              className="text-[#FF5500] font-medium cursor-pointer"
            >
              Listo
            </button>
          </div>
        </>
      )}
    </div>
  );
}