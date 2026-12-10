import { useState, useMemo } from 'react';
import { BarChart3, ArrowUpDown, Globe, Users, Clock, Timer } from 'lucide-react';
import type { TelegramHoraMetric, TelegramIntervalMinutes } from '../types/telegram.types';
import { formatDurationSeconds, getSlaDurationBadgeCls } from '../utils/contextParser';

// === SEGMENTO: PROPIEDADES Y FORMATEADOR COMPACTO DE TMO POR TRAMO ===
interface TelegramHourlyControlTableProps {
  byHora: TelegramHoraMetric[];
  selectedHora: number | null;
  onSelectHora: (hora: number) => void;
  intervalMinutes: TelegramIntervalMinutes;
  onChangeIntervalMinutes: (next: TelegramIntervalMinutes) => void;
  tzOffset: number;
  onChangeTzOffset: (offset: number) => void;
}

type DayShiftFilter = 'ALL' | 'MANANA' | 'TARDE' | 'NOCHE';

const MAX_BAR_HEIGHT_PX = 160;
const TOP_LABEL_HEIGHT_PX = 20;

const INTERVAL_OPTIONS: { value: TelegramIntervalMinutes; label: string }[] = [
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '1h' },
];

const SHIFT_OPTIONS: { value: DayShiftFilter; label: string }[] = [
  { value: 'ALL', label: 'Todo' },
  { value: 'MANANA', label: 'Mañana (06-12h)' },
  { value: 'TARDE', label: 'Tarde (12-18h)' },
  { value: 'NOCHE', label: 'Noche (18-24h)' },
];

function formatCompactTmo(sec: number | null): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '-';
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins >= 60) return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function TelegramHourlyControlTable({
  byHora,
  selectedHora,
  onSelectHora,
  intervalMinutes,
  onChangeIntervalMinutes,
  tzOffset,
  onChangeTzOffset,
}: TelegramHourlyControlTableProps) {
  const [sortByPeak, setSortByPeak] = useState<boolean>(false);
  const [showAll24h, setShowAll24h] = useState<boolean>(false);
  const [shiftFilter, setShiftFilter] = useState<DayShiftFilter>('ALL');
  const [showAsesoresLine, setShowAsesoresLine] = useState<boolean>(true);
  const [showTmoLine, setShowTmoLine] = useState<boolean>(true);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const visibleHours = useMemo(() => {
    let base = byHora;

    if (shiftFilter === 'MANANA') {
      base = byHora.filter((h) => h.hora >= 360 && h.hora < 720);
    } else if (shiftFilter === 'TARDE') {
      base = byHora.filter((h) => h.hora >= 720 && h.hora < 1080);
    } else if (shiftFilter === 'NOCHE') {
      base = byHora.filter((h) => h.hora >= 1080);
    } else if (!showAll24h) {
      let firstIdx = -1;
      let lastIdx = -1;
      byHora.forEach((h, idx) => {
        if (h.total > 0 || selectedHora === h.hora) {
          if (firstIdx === -1) firstIdx = idx;
          lastIdx = idx;
        }
      });
      if (firstIdx !== -1 && lastIdx !== -1) {
        base = byHora.slice(firstIdx, lastIdx + 1);
      }
    }

    const list = base.length > 0 ? base : byHora;
    if (!sortByPeak) return list;
    return [...list].filter((h) => h.total > 0 || selectedHora === h.hora).sort((a, b) => b.total - a.total || a.hora - b.hora);
  }, [byHora, showAll24h, shiftFilter, sortByPeak, selectedHora]);

  const maxHourTotal = useMemo(() => Math.max(1, ...visibleHours.map((h) => h.total)), [visibleHours]);
  const maxAsesores = useMemo(
    () => Math.max(1, ...visibleHours.map((h) => h.asesoresActivos)),
    [visibleHours]
  );
  const maxTmo = useMemo(
    () => Math.max(1, ...visibleHours.map((h) => h.avgRespuestaSeg || 0)),
    [visibleHours]
  );

  const focusedMetric = useMemo(() => {
    if (hoveredHora !== null) return byHora.find((h) => h.hora === hoveredHora) || null;
    if (selectedHora !== null) return byHora.find((h) => h.hora === selectedHora) || null;
    return visibleHours.find((h) => h.peakRank === 1) || byHora.find((h) => h.peakRank === 1) || visibleHours[0] || null;
  }, [byHora, visibleHours, hoveredHora, selectedHora]);

  // === SEGMENTO: CÁLCULO GEOMÉTRICO EXACTO DE LÍNEAS SVG (ASESORES Y TMO) ===
  const lineGeometry = useMemo(() => {
    const n = Math.max(1, visibleHours.length);
    const usableLineHeight = MAX_BAR_HEIGHT_PX - 22;

    const asesoresHeights: number[] = [];
    const tmoHeights: (number | null)[] = [];
    const asesoresPoints: string[] = [];
    const tmoSegments: string[][] = [];
    let currentTmoSeg: string[] = [];

    visibleHours.forEach((h, idx) => {
      const x = (((idx + 0.5) / n) * 1000).toFixed(1);
      const aH =
        h.asesoresActivos > 0
          ? 12 + Math.round((h.asesoresActivos / maxAsesores) * usableLineHeight)
          : 4;
      asesoresHeights.push(aH);
      asesoresPoints.push(`${x},${MAX_BAR_HEIGHT_PX - aH}`);

      if (h.avgRespuestaSeg !== null && h.avgRespuestaSeg > 0) {
        const tH = 12 + Math.round((h.avgRespuestaSeg / maxTmo) * usableLineHeight);
        tmoHeights.push(tH);
        currentTmoSeg.push(`${x},${MAX_BAR_HEIGHT_PX - tH}`);
      } else {
        tmoHeights.push(null);
        if (currentTmoSeg.length > 0) {
          tmoSegments.push(currentTmoSeg);
          currentTmoSeg = [];
        }
      }
    });

    if (currentTmoSeg.length > 0) tmoSegments.push(currentTmoSeg);
    return { asesoresHeights, tmoHeights, asesoresPoints: asesoresPoints.join(' '), tmoSegments };
  }, [visibleHours, maxAsesores, maxTmo]);

  const slotColMinPx = intervalMinutes === 60 ? 36 : 42;

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between space-y-3.5">
      {/* === SEGMENTO: CABECERA CON SELECTOR DINÁMICO DE INTERVALO (15M / 30M / 1H) Y TURNOS === */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <BarChart3 size={16} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Control Dinámico por Tramo, Asesores y TMO
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10px] font-extrabold">
                Cada {intervalMinutes === 60 ? '1 hora' : `${intervalMinutes} min`}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-400">
              Barras de solicitudes + curvas de asesores simultáneos y TMO • Clic en cualquier barra para filtrar
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          {/* SELECTOR DE GRANULARIDAD DE TIEMPO */}
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80">
            <span className="inline-flex items-center gap-1 pl-2 pr-1.5 text-[10px] font-bold text-slate-500">
              <Timer size={11} className="text-[#FF5500]" />
              Tramo:
            </span>
            {INTERVAL_OPTIONS.map((opt) => {
              const active = intervalMinutes === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => onChangeIntervalMinutes(opt.value)}
                  className={`px-2.5 py-1 rounded-lg font-extrabold cursor-pointer transition ${
                    active
                      ? 'bg-[#FF5500] text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* ZOOM RÁPIDO POR FRANJA DEL DÍA */}
          <div className="inline-flex items-center bg-slate-50 p-0.5 rounded-xl border border-slate-200/80">
            {SHIFT_OPTIONS.map((sh) => {
              const active = shiftFilter === sh.value;
              return (
                <button
                  key={sh.value}
                  type="button"
                  onClick={() => setShiftFilter(sh.value)}
                  className={`px-2 py-1 rounded-lg font-bold cursor-pointer transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {sh.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onChangeTzOffset(tzOffset === -5 ? 0 : -5)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
          >
            <Globe size={11} className="text-[#FF5500]" />
            <span>{tzOffset === -5 ? 'Perú (UTC-5)' : 'BD (UTC)'}</span>
          </button>

          <button
            type="button"
            onClick={() => setSortByPeak((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-semibold border cursor-pointer transition ${
              sortByPeak
                ? 'bg-[#FF5500] text-white border-[#FF5500]'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <ArrowUpDown size={11} />
            <span>{sortByPeak ? 'Ranking Picos' : 'Cronológico'}</span>
          </button>

          {shiftFilter === 'ALL' && (
            <button
              type="button"
              onClick={() => setShowAll24h((prev) => !prev)}
              className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold cursor-pointer"
            >
              {showAll24h ? 'Ventana activa' : 'Ver 24h'}
            </button>
          )}
        </div>
      </div>

      {/* === SEGMENTO: CINTA DE INSPECCIÓN DEL TRAMO === */}
      {focusedMetric && (
        <div className="bg-slate-50/90 border border-slate-200/70 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                focusedMetric.peakRank === 1
                  ? 'bg-[#FF5500]'
                  : focusedMetric.peakRank && focusedMetric.peakRank <= 3
                    ? 'bg-amber-500'
                    : 'bg-sky-500'
              }`}
            />
            <span className="font-black text-slate-900">{focusedMetric.label}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-slate-600">
              Solicitudes: <strong className="text-slate-900">{fmt(focusedMetric.total)}</strong> (
              {focusedMetric.pct}%)
            </span>
            <span className="text-emerald-700 font-semibold">
              Bot: <strong>{fmt(focusedMetric.autoaprobadas)}</strong> ({focusedMetric.autoaprobacionPct}%)
            </span>
            <span className="inline-flex items-center gap-1 text-indigo-700 font-bold">
              <Users size={12} />
              {focusedMetric.asesoresActivos} ases. ({focusedMetric.cargaPorAsesor}/ases.)
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${getSlaDurationBadgeCls(
                focusedMetric.avgRespuestaSeg
              )}`}
            >
              <Clock size={10} />
              TMO: {formatDurationSeconds(focusedMetric.avgRespuestaSeg)}
            </span>
          </div>
        </div>
      )}

      {/* === SEGMENTO: GRÁFICO COMBINADO (COLUMNAS + LÍNEAS SVG + TIRAS HORARIAS) === */}
      <div className="overflow-x-auto pb-1">
        <div
          className="flex items-end"
          style={{ minWidth: `${Math.max(560, visibleHours.length * slotColMinPx + 48)}px` }}
        >
          {/* ETIQUETAS LATERALES DE LAS FILAS INFERIORES */}
          <div className="w-11 shrink-0 pb-1 pr-1.5 text-right space-y-1 text-[9.5px] font-extrabold select-none">
            <div className="text-slate-400">Tramo</div>
            <div className="text-indigo-600">Ases.</div>
            <div className="text-emerald-700">TMO</div>
          </div>

          <div className="relative flex-1">
            {/* LÍNEAS GUÍA DE FONDO */}
            <div
              className="pointer-events-none absolute inset-x-0 flex flex-col justify-between"
              style={{ top: `${TOP_LABEL_HEIGHT_PX}px`, height: `${MAX_BAR_HEIGHT_PX}px` }}
            >
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-dashed border-slate-100 w-full" />
              <div className="border-b border-slate-200 w-full" />
            </div>

            {/* OVERLAY SVG DE LÍNEAS DE ASESORES Y TMO */}
            <svg
              viewBox={`0 0 1000 ${MAX_BAR_HEIGHT_PX}`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-x-0 z-20 w-full overflow-visible"
              style={{ top: `${TOP_LABEL_HEIGHT_PX}px`, height: `${MAX_BAR_HEIGHT_PX}px` }}
            >
              {showAsesoresLine && visibleHours.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#4f46e5"
                  strokeWidth="2.2"
                  vectorEffect="non-scaling-stroke"
                  points={lineGeometry.asesoresPoints}
                />
              )}
              {showTmoLine &&
                lineGeometry.tmoSegments.map((seg, idx) =>
                  seg.length > 1 ? (
                    <polyline
                      key={idx}
                      fill="none"
                      stroke="#059669"
                      strokeWidth="2.2"
                      strokeDasharray="4 2"
                      vectorEffect="non-scaling-stroke"
                      points={seg.join(' ')}
                    />
                  ) : null
                )}
            </svg>

            {/* GRILLA UNIFORME GAP-0 PARA ALINEACIÓN EXACTA CON EL SVG */}
            <div
              className="relative z-10 grid gap-0 items-end"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, visibleHours.length)}, minmax(${slotColMinPx}px, 1fr))`,
              }}
            >
              {visibleHours.map((h, idx) => {
                const isSelected = selectedHora === h.hora;
                const isTop1 = h.peakRank === 1;
                const isTop3 = h.peakRank !== null && h.peakRank <= 3;
                const barHeightPx =
                  h.total > 0
                    ? Math.max(4, Math.round((h.total / maxHourTotal) * MAX_BAR_HEIGHT_PX))
                    : 2;
                const shortLbl =
                  h.shortLabel || `${String(Math.floor(h.hora / 60)).padStart(2, '0')}h`;
                const aH = lineGeometry.asesoresHeights[idx];
                const tH = lineGeometry.tmoHeights[idx];

                const barColorCls = isTop1
                  ? 'bg-gradient-to-t from-[#FF5500] to-[#ff7e3d]'
                  : isTop3
                    ? 'bg-gradient-to-t from-amber-500 to-amber-400'
                    : 'bg-gradient-to-t from-sky-500/85 to-sky-400/85';

                return (
                  <button
                    key={h.hora}
                    type="button"
                    onClick={() => onSelectHora(h.hora)}
                    onMouseEnter={() => setHoveredHora(h.hora)}
                    onMouseLeave={() => setHoveredHora(null)}
                    className={`w-full flex flex-col items-center group cursor-pointer rounded-xl pb-1 transition ${
                      isSelected ? 'bg-[#FFF0E5]/85 ring-1 ring-[#FF5500]' : 'hover:bg-slate-50/90'
                    }`}
                  >
                    {/* VALOR SUPERIOR DE SOLICITUDES */}
                    <div
                      className="w-full flex items-end justify-center pb-1 shrink-0"
                      style={{ height: `${TOP_LABEL_HEIGHT_PX}px` }}
                    >
                      <span
                        className={`text-[9.5px] leading-none font-extrabold tabular-nums ${
                          isTop1
                            ? 'text-[#FF5500]'
                            : isTop3
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {h.total > 0 ? fmt(h.total) : ''}
                      </span>
                    </div>

                    {/* PISTA DE BARRA + PUNTOS CIRCULARES DE LAS LÍNEAS */}
                    <div
                      className="relative w-full flex flex-col justify-end items-center shrink-0"
                      style={{ height: `${MAX_BAR_HEIGHT_PX}px` }}
                    >
                      <div
                        className={`w-[62%] max-w-[24px] min-w-[11px] shrink-0 rounded-t-md transition-all duration-300 ${
                          h.total > 0 ? barColorCls : 'bg-slate-200/70'
                        }`}
                        style={{ height: `${barHeightPx}px` }}
                      />

                      {showAsesoresLine && h.asesoresActivos > 0 && (
                        <span
                          className="pointer-events-none absolute z-30 w-2 h-2 rounded-full bg-indigo-600 ring-2 ring-white shadow-xs"
                          style={{ bottom: `${aH - 4}px` }}
                        />
                      )}

                      {showTmoLine && tH !== null && (
                        <span
                          className="pointer-events-none absolute z-30 w-2 h-2 rounded-full bg-emerald-600 ring-2 ring-white shadow-xs"
                          style={{ bottom: `${tH - 4}px` }}
                        />
                      )}
                    </div>

                    {/* FILAS ALINEADAS: TRAMO / ASESORES / TMO */}
                    <div className="mt-1.5 w-full text-center space-y-1 tabular-nums leading-none">
                      <div
                        className={`text-[9.5px] ${
                          isSelected || isTop1
                            ? 'font-black text-[#FF5500]'
                            : 'font-bold text-slate-600'
                        }`}
                      >
                        {shortLbl}
                      </div>
                      <div className="text-[9.5px] font-extrabold text-indigo-700">
                        {h.asesoresActivos > 0 ? h.asesoresActivos : '-'}
                      </div>
                      <div className="text-[9px] font-bold text-emerald-700">
                        {formatCompactTmo(h.avgRespuestaSeg)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* === SEGMENTO: LEYENDA INTERACTIVA DE BARRAS Y LÍNEAS === */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[10.5px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FF5500]" />
            Tramo Pico
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            Alta demanda
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
            Regular
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAsesoresLine((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[10px] font-bold cursor-pointer transition ${
              showAsesoresLine
                ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                : 'bg-slate-50 text-slate-400 border-slate-200'
            }`}
          >
            <span className="w-2.5 h-0.5 bg-indigo-600 rounded-full" />
            Línea Asesores
          </button>

          <button
            type="button"
            onClick={() => setShowTmoLine((p) => !p)}
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg border text-[10px] font-bold cursor-pointer transition ${
              showTmoLine
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-slate-50 text-slate-400 border-slate-200'
            }`}
          >
            <span className="w-2.5 h-0.5 bg-emerald-600 rounded-full" />
            Línea TMO (m:ss)
          </button>
        </div>
      </div>
    </div>
  );
}