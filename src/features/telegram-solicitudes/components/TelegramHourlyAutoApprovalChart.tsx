import { useState, useMemo } from 'react';
import { Bot, Filter } from 'lucide-react';
import type { TelegramHoraMetric, TelegramIntervalMinutes } from '../types/telegram.types';

// === SEGMENTO: GRÁFICA DE AUTOAPROBACIÓN DEL BOT EMPATADA EN ALTURA 50/50 ===
interface TelegramHourlyAutoApprovalChartProps {
  byHora: TelegramHoraMetric[];
  totalAutoaprobadas: number;
  globalAutoPct: number;
  intervalMinutes: TelegramIntervalMinutes;
  selectedHora: number | null;
  onSelectHora: (hora: number) => void;
  onlyAuto: boolean;
  onToggleOnlyAuto: () => void;
}

const MAX_AUTO_BAR_PX = 185;
const TOP_LABEL_PX = 20;

export function TelegramHourlyAutoApprovalChart({
  byHora,
  totalAutoaprobadas,
  globalAutoPct,
  intervalMinutes,
  selectedHora,
  onSelectHora,
  onlyAuto,
  onToggleOnlyAuto,
}: TelegramHourlyAutoApprovalChartProps) {
  const [showAll24h, setShowAll24h] = useState<boolean>(false);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const visibleHours = useMemo(() => {
    if (showAll24h) return byHora;
    let firstIdx = -1;
    let lastIdx = -1;
    byHora.forEach((h, idx) => {
      if (h.total > 0 || h.autoaprobadas > 0 || selectedHora === h.hora) {
        if (firstIdx === -1) firstIdx = idx;
        lastIdx = idx;
      }
    });
    if (firstIdx !== -1 && lastIdx !== -1) {
      return byHora.slice(firstIdx, lastIdx + 1);
    }
    return byHora;
  }, [byHora, showAll24h, selectedHora]);

  const maxAuto = useMemo(
    () => Math.max(1, ...visibleHours.map((h) => h.autoaprobadas)),
    [visibleHours]
  );

  const peakAutoHour = useMemo(
    () =>
      visibleHours.reduce<TelegramHoraMetric | null>((best, cur) => {
        if (cur.autoaprobadas <= 0) return best;
        if (!best || cur.autoaprobadas > best.autoaprobadas) return cur;
        return best;
      }, null),
    [visibleHours]
  );

  const focused = useMemo(() => {
    if (hoveredHora !== null) return byHora.find((h) => h.hora === hoveredHora) || null;
    if (selectedHora !== null) return byHora.find((h) => h.hora === selectedHora) || null;
    return peakAutoHour || visibleHours[0] || null;
  }, [byHora, visibleHours, hoveredHora, selectedHora, peakAutoHour]);

  const rateLine = useMemo(() => {
    const n = Math.max(1, visibleHours.length);
    const usable = MAX_AUTO_BAR_PX - 18;
    const heights: number[] = [];
    const pts: string[] = [];

    visibleHours.forEach((h, idx) => {
      const x = (((idx + 0.5) / n) * 1000).toFixed(1);
      const yH = h.autoaprobacionPct > 0 ? 8 + Math.round((h.autoaprobacionPct / 100) * usable) : 3;
      heights.push(yH);
      pts.push(`${x},${MAX_AUTO_BAR_PX - yH}`);
    });

    return { heights, points: pts.join(' ') };
  }, [visibleHours]);

  const slotColMinPx = intervalMinutes === 60 ? 36 : 42;

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between space-y-3.5 h-full">
      <div className="space-y-3">
        {/* === SEGMENTO: CABECERA Y FILTRO DE AUTOAPROBACIÓN === */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600">
              <Bot size={16} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                  Autoaprobación Bot ({intervalMinutes === 60 ? '1h' : `${intervalMinutes}m`})
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10.5px] font-extrabold tabular-nums">
                  {fmt(totalAutoaprobadas)} ({globalAutoPct}%)
                </span>
              </div>
              <p className="text-[10.5px] text-slate-400">
                Volumen autoaprobado y % de automatización por tramo
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <button
              type="button"
              onClick={onToggleOnlyAuto}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold border cursor-pointer transition ${
                onlyAuto
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white text-emerald-700 border-emerald-200 hover:bg-emerald-50'
              }`}
            >
              <Filter size={11} />
              <span>{onlyAuto ? 'Solo Bot ✕' : 'Filtrar Bot'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAll24h((p) => !p)}
              className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold cursor-pointer"
            >
              {showAll24h ? 'Ventana activa' : 'Ver 24h'}
            </button>
          </div>
        </div>

        {/* CINTA DE DETALLE DEL TRAMO ENFOCADO */}
        {focused && (
          <div className="bg-emerald-50/50 border border-emerald-200/70 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
            <span className="font-black text-slate-900">{focused.label}</span>
            <span className="text-slate-700">
              Autoaprobadas: <strong className="text-emerald-800">{fmt(focused.autoaprobadas)}</strong> de{' '}
              <strong>{fmt(focused.total)}</strong> sol. (
              <strong className="text-emerald-700">{focused.autoaprobacionPct}%</strong>)
            </span>
          </div>
        )}
      </div>

      {/* === SEGMENTO: GRÁFICO HORIZONTAL DE BARRAS + LÍNEA DE % AUTOAPROBACIÓN === */}
      <div className="overflow-x-auto pb-1">
        <div
          className="flex items-end"
          style={{ minWidth: `${Math.max(480, visibleHours.length * slotColMinPx + 44)}px` }}
        >
          <div className="w-11 shrink-0 pb-1 pr-1.5 text-right space-y-1 text-[9.5px] font-extrabold select-none">
            <div className="text-slate-400">Tramo</div>
            <div className="text-emerald-700">% Bot</div>
          </div>

          <div className="relative flex-1">
            <div
              className="pointer-events-none absolute inset-x-0 flex flex-col justify-between"
              style={{ top: `${TOP_LABEL_PX}px`, height: `${MAX_AUTO_BAR_PX}px` }}
            >
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-slate-200 w-full" />
            </div>

            <svg
              viewBox={`0 0 1000 ${MAX_AUTO_BAR_PX}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-x-0 z-20 w-full overflow-visible"
              style={{ top: `${TOP_LABEL_PX}px`, height: `${MAX_AUTO_BAR_PX}px` }}
            >
              {visibleHours.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#0d9488"
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                  points={rateLine.points}
                />
              )}
            </svg>

            <div
              className="relative z-10 grid gap-0 items-end"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, visibleHours.length)}, minmax(${slotColMinPx}px, 1fr))`,
              }}
            >
              {visibleHours.map((h, idx) => {
                const isSelected = selectedHora === h.hora;
                const isPeak =
                  peakAutoHour !== null &&
                  peakAutoHour.hora === h.hora &&
                  h.autoaprobadas > 0;
                const barH =
                  h.autoaprobadas > 0
                    ? Math.max(5, Math.round((h.autoaprobadas / maxAuto) * MAX_AUTO_BAR_PX))
                    : 2;
                const shortLbl =
                  h.shortLabel || `${String(Math.floor(h.hora / 60)).padStart(2, '0')}h`;
                const dotH = rateLine.heights[idx];

                return (
                  <button
                    key={h.hora}
                    type="button"
                    onClick={() => onSelectHora(h.hora)}
                    onMouseEnter={() => setHoveredHora(h.hora)}
                    onMouseLeave={() => setHoveredHora(null)}
                    className={`w-full flex flex-col items-center cursor-pointer rounded-xl pb-1 transition ${
                      isSelected ? 'bg-emerald-50/80 ring-1 ring-emerald-500' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div
                      className="w-full flex items-end justify-center pb-1 shrink-0"
                      style={{ height: `${TOP_LABEL_PX}px` }}
                    >
                      <span
                        className={`text-[9.5px] leading-none font-extrabold tabular-nums ${
                          isPeak ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {h.autoaprobadas > 0 ? fmt(h.autoaprobadas) : ''}
                      </span>
                    </div>

                    <div
                      className="relative w-full flex flex-col justify-end items-center shrink-0"
                      style={{ height: `${MAX_AUTO_BAR_PX}px` }}
                    >
                      <div
                        className={`w-[58%] max-w-[24px] min-w-[11px] shrink-0 rounded-t-md transition-all duration-300 ${
                          h.autoaprobadas > 0
                            ? isPeak
                              ? 'bg-gradient-to-t from-emerald-600 to-emerald-400'
                              : 'bg-gradient-to-t from-teal-500/85 to-emerald-300/85'
                            : 'bg-slate-200/70'
                        }`}
                        style={{ height: `${barH}px` }}
                      />

                      {h.total > 0 && (
                        <span
                          className="pointer-events-none absolute z-30 w-2 h-2 rounded-full bg-teal-700 ring-2 ring-white shadow-xs"
                          style={{ bottom: `${dotH - 4}px` }}
                        />
                      )}
                    </div>

                    <div className="mt-1.5 w-full text-center space-y-1 tabular-nums leading-none">
                      <div
                        className={`text-[9.5px] ${
                          isSelected || isPeak
                            ? 'font-black text-emerald-700'
                            : 'font-bold text-slate-600'
                        }`}
                      >
                        {shortLbl}
                      </div>
                      <div className="text-[9px] font-bold text-teal-700">
                        {h.total > 0 ? `${h.autoaprobacionPct}%` : '-'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* PIE DE LEYENDA PARA EMPATAR CON PANEL DE ASESORES */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[10.5px] text-slate-500 tabular-nums">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            Pico Bot: {peakAutoHour ? `${peakAutoHour.label} (${fmt(peakAutoHour.autoaprobadas)})` : '-'}
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 font-semibold text-teal-700">
          <span className="w-2.5 h-0.5 bg-teal-600 rounded-full" />
          Curva % Automatización
        </span>
      </div>
    </div>
  );
}