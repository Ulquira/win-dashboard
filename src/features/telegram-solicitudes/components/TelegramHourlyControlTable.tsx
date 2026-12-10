import { useState, useMemo } from 'react';
import { BarChart3, Flame, ArrowUpDown, Globe, Users } from 'lucide-react';
import type { TelegramHoraMetric } from '../types/telegram.types';
import { formatDurationSeconds, getSlaDurationBadgeCls } from '../utils/contextParser';

// === SEGMENTO: PROPIEDADES DEL GRÁFICO HORIZONTAL DE CONTROL POR HORA ===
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
  const [showEmptyHours, setShowEmptyHours] = useState<boolean>(false);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const maxHourTotal = useMemo(
    () => Math.max(1, ...byHora.map((h) => h.total)),
    [byHora]
  );

  const visibleHours = useMemo(() => {
    const base = showEmptyHours
      ? byHora
      : byHora.filter((h) => h.total > 0 || selectedHora === h.hora);
    const list = base.length > 0 ? base : byHora;

    if (!sortByPeak) return list;
    return [...list].sort((a, b) => b.total - a.total || a.hora - b.hora);
  }, [byHora, showEmptyHours, sortByPeak, selectedHora]);

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between space-y-3.5">
      <div className="space-y-3">
        {/* === SEGMENTO: CABECERA Y CONTROLES DEL GRÁFICO HORIZONTAL === */}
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
                Gráfico de demanda horaria, asesores y demora • Clic en barra para filtrar
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
            <button
              type="button"
              onClick={() => onChangeTzOffset(tzOffset === -5 ? 0 : -5)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold cursor-pointer"
              title="Alternar entre hora operativa Perú (UTC-5) y hora cruda del servidor SQL (UTC)"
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
              <span>{sortByPeak ? 'Ranking Pico' : '00h - 23h'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowEmptyHours((prev) => !prev)}
              className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold cursor-pointer"
            >
              {showEmptyHours ? 'Solo activas' : 'Ver 24h'}
            </button>
          </div>
        </div>

        {/* === SEGMENTO: LEYENDA VISUAL DE INTENSIDAD === */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[10.5px] text-slate-500">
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
              Demanda normal
            </span>
          </div>
          <span className="text-[10px] text-slate-400 tabular-nums">
            Máx. hora: <strong className="text-slate-700">{fmt(maxHourTotal)}</strong> sol.
          </span>
        </div>

        {/* === SEGMENTO: BARRAS HORIZONTALES INTERACTIVAS POR FRANJA HORARIA === */}
        <div className="max-h-[365px] overflow-y-auto pr-1 space-y-1.5">
          {visibleHours.map((h) => {
            const isSelected = selectedHora === h.hora;
            const barPct =
              h.total > 0 ? Math.max(4, Math.round((h.total / maxHourTotal) * 100)) : 0;
            const isTop1 = h.peakRank === 1;
            const isTop3 = h.peakRank !== null && h.peakRank <= 3;
            const hh = String(h.hora).padStart(2, '0');

            const barFillCls = isTop1
              ? 'bg-gradient-to-r from-[#FF5500] to-[#ff7b33]'
              : isTop3
                ? 'bg-gradient-to-r from-amber-500 to-amber-400'
                : 'bg-gradient-to-r from-sky-500 to-sky-400';

            return (
              <button
                key={h.hora}
                type="button"
                onClick={() => onSelectHora(h.hora)}
                title={`${h.label} • ${fmt(h.total)} solicitudes (${h.pct}%) • ${h.asesoresActivos} asesores (${h.cargaPorAsesor} casos/asesor)`}
                className={`w-full text-left rounded-xl px-2.5 py-1.5 border transition cursor-pointer flex items-center gap-2.5 group ${
                  isSelected
                    ? 'bg-[#FFF0E5]/85 border-[#FF5500] ring-1 ring-orange-200'
                    : isTop1
                      ? 'bg-orange-50/40 border-orange-200/70 hover:border-[#FF5500]'
                      : 'bg-white border-slate-100 hover:bg-slate-50/90 hover:border-slate-200'
                }`}
              >
                {/* EJE Y: ETIQUETA DE HORA + BADGE PICO */}
                <div className="w-[106px] shrink-0 flex items-center justify-between gap-1">
                  <span className="text-[11px] font-extrabold text-slate-800 tabular-nums">
                    {hh}:00
                    <span className="text-[10px] font-normal text-slate-400">-{hh}:59</span>
                  </span>

                  {isTop3 && (
                    <span
                      className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold shrink-0 ${
                        isTop1
                          ? 'bg-[#FF5500] text-white'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      <Flame size={9} />#{h.peakRank}
                    </span>
                  )}
                </div>

                {/* CUERPO CENTRAL: BARRA HORIZONTAL PROPORCIONAL */}
                <div className="flex-1 h-6 bg-slate-100/90 rounded-lg overflow-hidden relative flex items-center">
                  {barPct > 0 && (
                    <div
                      className={`h-full rounded-lg transition-all duration-300 ${barFillCls}`}
                      style={{ width: `${barPct}%` }}
                    />
                  )}
                  <div className="absolute inset-0 px-2.5 flex items-center justify-between text-[10.5px] tabular-nums pointer-events-none">
                    <span
                      className={`font-extrabold ${
                        barPct >= 28 ? 'text-white drop-shadow-2xs' : 'text-slate-800'
                      }`}
                    >
                      {fmt(h.total)} sol.
                    </span>
                    <span
                      className={`text-[10px] font-bold ${
                        barPct >= 88 ? 'text-white' : 'text-slate-500'
                      }`}
                    >
                      {h.pct}%
                    </span>
                  </div>
                </div>

                {/* INDICADORES DERECHA: ASESORES EN LÍNEA Y TIEMPO PROMEDIO */}
                <div className="shrink-0 flex items-center justify-end gap-1.5 w-[112px] tabular-nums">
                  <span
                    className="inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-sky-700"
                    title={`${h.asesoresActivos} asesores activos (${h.cargaPorAsesor} casos/asesor)`}
                  >
                    <Users size={11} />
                    {h.asesoresActivos}
                  </span>

                  <span
                    className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border min-w-[54px] text-center ${getSlaDurationBadgeCls(
                      h.avgRespuestaSeg
                    )}`}
                  >
                    {formatDurationSeconds(h.avgRespuestaSeg)}
                  </span>
                </div>
              </button>
            );
          })}

          {visibleHours.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">
              No hay actividad horaria registrada para los filtros seleccionados.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}