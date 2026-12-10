import { useState, useMemo } from 'react';
import { BarChart3, Flame, ArrowUpDown, Globe, Users, Clock } from 'lucide-react';
import type { TelegramHoraMetric } from '../types/telegram.types';
import { formatDurationSeconds, getSlaDurationBadgeCls } from '../utils/contextParser';

// === SEGMENTO: PROPIEDADES DEL GRÁFICO DE EJE HORIZONTAL (00H -> 23H) ===
interface TelegramHourlyControlTableProps {
  byHora: TelegramHoraMetric[];
  selectedHora: number | null;
  onSelectHora: (hora: number) => void;
  tzOffset: number;
  onChangeTzOffset: (offset: number) => void;
}

export function TelegramHourlyControlTable({
  byHora,
  selectedHora,
  onSelectHora,
  tzOffset,
  onChangeTzOffset,
}: TelegramHourlyControlTableProps) {
  const [sortByPeak, setSortByPeak] = useState<boolean>(false);
  const [showAll24h, setShowAll24h] = useState<boolean>(false);
  const [hoveredHora, setHoveredHora] = useState<number | null>(null);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const maxHourTotal = useMemo(
    () => Math.max(1, ...byHora.map((h) => h.total)),
    [byHora]
  );

  const visibleHours = useMemo(() => {
    const base = showAll24h
      ? byHora
      : byHora.filter((h) => h.total > 0 || selectedHora === h.hora);
    const list = base.length > 0 ? base : byHora;

    if (!sortByPeak) return list;
    return [...list].sort((a, b) => b.total - a.total || a.hora - b.hora);
  }, [byHora, showAll24h, sortByPeak, selectedHora]);

  const focusedMetric = useMemo(() => {
    if (hoveredHora !== null) {
      return byHora.find((h) => h.hora === hoveredHora) || null;
    }
    if (selectedHora !== null) {
      return byHora.find((h) => h.hora === selectedHora) || null;
    }
    return byHora.find((h) => h.peakRank === 1) || visibleHours[0] || null;
  }, [byHora, visibleHours, hoveredHora, selectedHora]);

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between space-y-4 h-full">
      {/* === SEGMENTO: CABECERA Y CONTROLES DE EJE HORIZONTAL === */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <BarChart3 size={15} />
          </div>
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
              Control por Hora y Horas Pico
            </h3>
            <p className="text-[10.5px] text-slate-400">
              Curva horaria izquierda a derecha • Clic en columna para filtrar
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <button
            type="button"
            onClick={() => onChangeTzOffset(tzOffset === -5 ? 0 : -5)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
          >
            <Globe size={11} className="text-[#FF5500]" />
            <span>{tzOffset === -5 ? 'Hora Perú (UTC-5)' : 'Hora BD (UTC)'}</span>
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
            <span>{sortByPeak ? 'Ranking Pico' : '00h → 23h'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAll24h((prev) => !prev)}
            className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold cursor-pointer"
          >
            {showAll24h ? 'Solo activas' : 'Ver 24h'}
          </button>
        </div>
      </div>

      {/* === SEGMENTO: CINTA DINÁMICA DE INSPECCIÓN DE LA FRANJA ENFOCADA === */}
      {focusedMetric && (
        <div className="bg-slate-50/90 border border-slate-200/70 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex items-center gap-2">
            <span className="font-black text-slate-900">{focusedMetric.label}</span>
            {focusedMetric.peakRank && focusedMetric.peakRank <= 3 && (
              <span
                className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  focusedMetric.peakRank === 1
                    ? 'bg-[#FF5500] text-white'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <Flame size={10} />
                PICO #{focusedMetric.peakRank}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="text-slate-600">
              Volumen: <strong className="text-slate-900">{fmt(focusedMetric.total)}</strong> ({focusedMetric.pct}%)
            </span>
            <span className="inline-flex items-center gap-1 text-sky-700 font-semibold">
              <Users size={12} />
              {focusedMetric.asesoresActivos} ases. ({focusedMetric.cargaPorAsesor}/ases.)
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${getSlaDurationBadgeCls(
                focusedMetric.avgRespuestaSeg
              )}`}
            >
              <Clock size={10} />
              {formatDurationSeconds(focusedMetric.avgRespuestaSeg)}
            </span>
          </div>
        </div>
      )}

      {/* === SEGMENTO: GRÁFICO HORIZONTAL DE COLUMNAS (EJE X: HORAS DEL DÍA) === */}
      <div className="overflow-x-auto pb-1">
        <div
          className="relative pt-7 pb-1 px-1"
          style={{ minWidth: `${Math.max(480, visibleHours.length * 36)}px` }}
        >
          {/* LÍNEAS GUÍA DE FONDO */}
          <div className="pointer-events-none absolute inset-x-1 top-7 bottom-8 flex flex-col justify-between">
            <div className="border-b border-dashed border-slate-100 w-full" />
            <div className="border-b border-dashed border-slate-100 w-full" />
            <div className="border-b border-dashed border-slate-100 w-full" />
            <div className="border-b border-slate-200 w-full" />
          </div>

          {/* CONTENEDOR HORIZONTAL DE BARRAS */}
          <div className="relative z-10 flex items-end justify-between gap-1.5">
            {visibleHours.map((h) => {
              const isSelected = selectedHora === h.hora;
              const isTop1 = h.peakRank === 1;
              const isTop3 = h.peakRank !== null && h.peakRank <= 3;
              const heightPct =
                h.total > 0 ? Math.max(6, Math.round((h.total / maxHourTotal) * 100)) : 2;
              const hh = String(h.hora).padStart(2, '0');

              const barColorCls = isTop1
                ? 'bg-gradient-to-t from-[#FF5500] to-[#ff8547] shadow-sm shadow-orange-500/25'
                : isTop3
                  ? 'bg-gradient-to-t from-amber-500 to-amber-400'
                  : 'bg-gradient-to-t from-sky-600 to-sky-400';

              return (
                <button
                  key={h.hora}
                  type="button"
                  onClick={() => onSelectHora(h.hora)}
                  onMouseEnter={() => setHoveredHora(h.hora)}
                  onMouseLeave={() => setHoveredHora(null)}
                  className={`flex-1 min-w-[28px] flex flex-col items-center group cursor-pointer rounded-xl py-1 px-0.5 transition ${
                    isSelected
                      ? 'bg-[#FFF0E5]/90 ring-2 ring-[#FF5500]'
                      : 'hover:bg-slate-50/90'
                  }`}
                >
                  {/* PISTA DE ALTURA FIJA CON COLUMNA CRECIENDO DESDE ABAJO */}
                  <div className="w-full h-44 flex flex-col justify-end items-center">
                    {isTop3 && (
                      <span
                        className={`mb-0.5 px-1 py-0.2 rounded text-[8.5px] font-black leading-tight ${
                          isTop1
                            ? 'bg-[#FF5500] text-white'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        #{h.peakRank}
                      </span>
                    )}

                    <span
                      className={`text-[9.5px] font-extrabold tabular-nums mb-1 ${
                        isTop1
                          ? 'text-[#FF5500]'
                          : isSelected
                            ? 'text-slate-900'
                            : 'text-slate-600 group-hover:text-slate-900'
                      }`}
                    >
                      {h.total > 0 ? fmt(h.total) : ''}
                    </span>

                    <div
                      className={`w-full max-w-[26px] rounded-t-lg transition-all duration-300 ${
                        h.total > 0 ? barColorCls : 'bg-slate-200/70'
                      } ${isSelected ? 'ring-2 ring-offset-1 ring-[#FF5500]' : 'group-hover:opacity-90'}`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>

                  {/* EJE X HORIZONTAL: ETIQUETA DE HORA */}
                  <span
                    className={`mt-2 text-[10px] tabular-nums ${
                      isSelected || isTop1
                        ? 'font-black text-[#FF5500]'
                        : 'font-bold text-slate-600'
                    }`}
                  >
                    {hh}h
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* === SEGMENTO: LEYENDA INFERIOR === */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[10.5px] text-slate-500">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-[#FF5500]" />
            Hora Pico #1
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            Top #2 - #3
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-sky-500" />
            Demanda regular
          </span>
        </div>
        <span className="text-[10px] text-slate-400">
          Pasa el cursor o haz clic sobre cualquier hora para inspeccionar
        </span>
      </div>
    </div>
  );
}