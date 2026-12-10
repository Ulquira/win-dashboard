import { useState, useMemo } from 'react';
import { Clock, Flame, ArrowUpDown, Globe } from 'lucide-react';
import type { TelegramHoraMetric } from '../types/telegram.types';
import { formatDurationSeconds, getSlaDurationBadgeCls } from '../utils/contextParser';

// === SEGMENTO: TABLA DINÁMICA DE CONTROL POR HORA Y DETECCIÓN DE HORAS PICO ===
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
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-3.5">
      {/* CABECERA Y CONTROLES DINÁMICOS DE HORA */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <Clock size={15} />
          </div>
          <div>
            <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
              Control por Hora y Horas Pico
            </h3>
            <p className="text-[10.5px] text-slate-400">
              Demanda horaria, asesores en línea y demora • Clic para filtrar franja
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

      {/* TABLA DE CONTROL HORARIO */}
      <div className="overflow-x-auto max-h-[380px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-3 text-left">Franja Horaria</th>
              <th className="py-2.5 px-2.5 text-left">Demanda / Pico</th>
              <th className="py-2.5 px-2 text-right">Solicitudes</th>
              <th className="py-2.5 px-2 text-right">Asesores</th>
              <th className="py-2.5 px-2 text-right">Casos/Ases.</th>
              <th className="py-2.5 px-2.5 text-right">T. Promedio</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 tabular-nums">
            {visibleHours.map((h) => {
              const isSelected = selectedHora === h.hora;
              const barPct = h.total > 0 ? Math.max(5, Math.round((h.total / maxHourTotal) * 100)) : 0;
              const isTop1 = h.peakRank === 1;
              const isTop3 = h.peakRank !== null && h.peakRank <= 3;

              return (
                <tr
                  key={h.hora}
                  onClick={() => onSelectHora(h.hora)}
                  className={`cursor-pointer transition ${
                    isSelected
                      ? 'bg-[#FFF0E5]/80'
                      : isTop1
                        ? 'bg-orange-50/35 hover:bg-orange-50/70'
                        : 'hover:bg-slate-50/90'
                  }`}
                >
                  <td className="py-2 px-3 whitespace-nowrap">
                    <div className="flex items-center gap-1.5">
                      <span className="font-extrabold text-slate-900">{h.label}</span>
                      {isTop3 && (
                        <span
                          className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                            isTop1
                              ? 'bg-[#FF5500] text-white'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <Flame size={9} />
                          {isTop1 ? 'PICO #1' : `PICO #${h.peakRank}`}
                        </span>
                      )}
                    </div>
                  </td>

                  <td className="py-2 px-2.5 min-w-[120px]">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            isTop1
                              ? 'bg-[#FF5500]'
                              : isTop3
                                ? 'bg-amber-500'
                                : 'bg-sky-500'
                          }`}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 w-9 text-right">
                        {h.pct}%
                      </span>
                    </div>
                  </td>

                  <td className="py-2 px-2 text-right">
                    <span className="font-extrabold text-slate-900">{fmt(h.total)}</span>
                    <span className="block text-[10px] text-slate-400">
                      {fmt(h.atendidasAsesor)} ases.
                    </span>
                  </td>

                  <td className="py-2 px-2 text-right font-semibold text-sky-700">
                    {fmt(h.asesoresActivos)}
                  </td>

                  <td className="py-2 px-2 text-right font-semibold text-slate-700">
                    {h.cargaPorAsesor > 0 ? h.cargaPorAsesor : '-'}
                  </td>

                  <td className="py-2 px-2.5 text-right whitespace-nowrap">
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${getSlaDurationBadgeCls(
                        h.avgRespuestaSeg
                      )}`}
                    >
                      {formatDurationSeconds(h.avgRespuestaSeg)}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}