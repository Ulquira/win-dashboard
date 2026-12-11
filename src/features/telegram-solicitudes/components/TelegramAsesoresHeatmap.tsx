import { useMemo, useState } from 'react';
import { Flame, Search, Timer } from 'lucide-react';
import type {
  TelegramAsesorHeatmapRow,
  TelegramHoraMetric,
  TelegramIntervalMinutes,
} from '../types/telegram.types';

// === SEGMENTO: PROPIEDADES Y CONSTANTES DE LA LÍNEA DE CALOR POR ASESOR ===
interface TelegramAsesoresHeatmapProps {
  rows: TelegramAsesorHeatmapRow[];
  byHora: TelegramHoraMetric[];
  intervalMinutes: TelegramIntervalMinutes;
  onChangeIntervalMinutes: (next: TelegramIntervalMinutes) => void;
  selectedAsesor: string;
  onSelectAsesor: (asesor: string) => void;
  selectedHora: number | null;
  onSelectHora: (hora: number) => void;
}

const INTERVAL_OPTIONS: { value: TelegramIntervalMinutes; label: string }[] = [
  { value: 15, label: '15m' },
  { value: 30, label: '30m' },
  { value: 60, label: '1h' },
];

// === SEGMENTO: ESCALA TÉRMICA DE INTENSIDAD DE INTERACCIONES ===
function getHeatCellClass(count: number, maxGlobal: number): string {
  if (count <= 0) return 'bg-slate-100/80 text-transparent hover:bg-slate-200/70';
  const ratio = count / Math.max(1, maxGlobal);
  if (ratio <= 0.2) return 'bg-amber-100 text-amber-900 hover:bg-amber-200';
  if (ratio <= 0.45) return 'bg-orange-300 text-orange-950 hover:bg-orange-400';
  if (ratio <= 0.75) return 'bg-[#FF5500] text-white hover:bg-[#e64d00]';
  return 'bg-rose-600 text-white font-black hover:bg-rose-700';
}

export function TelegramAsesoresHeatmap({
  rows,
  byHora,
  intervalMinutes,
  onChangeIntervalMinutes,
  selectedAsesor,
  onSelectAsesor,
  selectedHora,
  onSelectHora,
}: TelegramAsesoresHeatmapProps) {
  const [search, setSearch] = useState('');
  const [showAll24h, setShowAll24h] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<{
    asesor: string;
    cargo: string;
    slotLabel: string;
    count: number;
  } | null>(null);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  // === SEGMENTO: RECORTE AUTOMÁTICO DE VENTANA HORARIA CON ACTIVIDAD ===
  const visibleSlots = useMemo(() => {
    if (showAll24h) return byHora;
    let firstIdx = -1;
    let lastIdx = -1;
    byHora.forEach((h, idx) => {
      if (h.atendidasAsesor > 0 || h.total > 0 || selectedHora === h.hora) {
        if (firstIdx === -1) firstIdx = idx;
        lastIdx = idx;
      }
    });
    if (firstIdx !== -1 && lastIdx !== -1) {
      return byHora.slice(firstIdx, lastIdx + 1);
    }
    return byHora;
  }, [byHora, showAll24h, selectedHora]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.asesorNombre.toLowerCase().includes(q) ||
        r.cargo.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const maxSlotValue = useMemo(() => {
    let max = 1;
    for (const r of filteredRows) {
      if (r.peakSlotCount > max) max = r.peakSlotCount;
    }
    return max;
  }, [filteredRows]);

  const cellMinWidthPx = intervalMinutes === 60 ? 38 : intervalMinutes === 30 ? 32 : 26;

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-3.5">
      {/* === SEGMENTO: CABECERA Y SELECTOR 15M / 30M / 1H === */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-orange-50 text-[#FF5500]">
            <Flame size={16} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Línea de Calor de Interacciones por Asesor ({filteredRows.length})
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10px] font-extrabold">
                Tramos de {intervalMinutes === 60 ? '1 hora' : `${intervalMinutes} min`}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-400">
              Intensidad horizontal de atenciones por tramo • Clic en nombre o celda para filtrar
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80">
            <span className="inline-flex items-center gap-1 pl-2 pr-1.5 text-[10px] font-bold text-slate-500">
              <Timer size={11} className="text-[#FF5500]" />
              Escala:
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

          <button
            type="button"
            onClick={() => setShowAll24h((p) => !p)}
            className="px-2.5 py-1 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-semibold cursor-pointer"
          >
            {showAll24h ? 'Ventana activa' : 'Ver 24h'}
          </button>

          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 w-44 focus-within:border-[#FF5500]">
            <Search size={12} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar asesor..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-[11px] text-slate-800 focus:outline-none w-full"
            />
          </div>
        </div>
      </div>

      {/* === SEGMENTO: CINTA DE INSPECCIÓN DE CELDA ENFOCADA === */}
      <div className="bg-slate-50/90 border border-slate-200/70 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
        {hoveredInfo ? (
          <>
            <div className="flex items-center gap-2">
              <span className="font-black text-slate-900">{hoveredInfo.asesor}</span>
              <span className="px-1.5 py-0.2 rounded bg-slate-200/80 text-slate-700 text-[9.5px] font-bold uppercase">
                {hoveredInfo.cargo}
              </span>
              <span className="text-slate-400">•</span>
              <span className="font-bold text-[#FF5500]">{hoveredInfo.slotLabel}</span>
            </div>
            <div>
              Interacciones en tramo:{' '}
              <strong className="text-slate-900 font-black">{fmt(hoveredInfo.count)}</strong>
            </div>
          </>
        ) : (
          <span className="text-slate-500">
            Pasa el cursor sobre cualquier bloque de la línea de calor para inspeccionar el detalle del tramo.
          </span>
        )}
      </div>

      {/* === SEGMENTO: MATRIZ DE LÍNEAS DE CALOR HORIZONTALES === */}
      <div className="overflow-auto max-h-[430px] border border-slate-100 rounded-xl">
        <table className="w-full border-collapse text-xs tabular-nums">
          <thead className="sticky top-0 z-20 bg-slate-50 border-b border-slate-200 text-[9.5px] font-extrabold text-slate-500">
            <tr>
              <th className="sticky left-0 z-30 bg-slate-50 py-2.5 px-3 text-left min-w-[190px] border-r border-slate-200 uppercase">
                Asesor / Cargo
              </th>
              <th className="py-2.5 px-2 text-right min-w-[58px] border-r border-slate-200 uppercase">
                Total
              </th>
              {visibleSlots.map((slot) => {
                const isSelectedSlot = selectedHora === slot.hora;
                const shortLbl =
                  slot.shortLabel || `${String(Math.floor(slot.hora / 60)).padStart(2, '0')}h`;
                return (
                  <th
                    key={slot.hora}
                    onClick={() => onSelectHora(slot.hora)}
                    title={`Filtrar tramo ${slot.label}`}
                    style={{ minWidth: `${cellMinWidthPx}px` }}
                    className={`py-2 px-0.5 text-center cursor-pointer select-none transition ${
                      isSelectedSlot
                        ? 'bg-[#FFF0E5] text-[#FF5500] font-black'
                        : 'hover:bg-slate-100'
                    }`}
                  >
                    {shortLbl}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100">
            {filteredRows.map((row) => {
              const isSelectedAsesor = selectedAsesor === row.asesorRaw;
              const isSup = row.cargo === 'Supervisor';

              return (
                <tr
                  key={row.asesorRaw}
                  className={isSelectedAsesor ? 'bg-[#FFF0E5]/50' : 'hover:bg-slate-50/60'}
                >
                  <td
                    onClick={() => onSelectAsesor(row.asesorRaw)}
                    className={`sticky left-0 z-10 py-1.5 px-3 border-r border-slate-200 cursor-pointer transition ${
                      isSelectedAsesor ? 'bg-[#FFF0E5]' : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 max-w-[180px]">
                      <span className="font-bold text-slate-900 truncate text-[11.5px]">
                        {row.asesorNombre}
                      </span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[8.5px] font-extrabold uppercase border shrink-0 ${
                          isSup
                            ? 'bg-violet-50 text-violet-700 border-violet-200'
                            : 'bg-sky-50 text-sky-700 border-sky-200'
                        }`}
                      >
                        {isSup ? 'Sup' : 'Asesor'}
                      </span>
                    </div>
                  </td>

                  <td className="py-1.5 px-2 text-right font-extrabold text-slate-800 border-r border-slate-100 bg-slate-50/40">
                    {fmt(row.totalDia)}
                  </td>

                  {visibleSlots.map((slot) => {
                    const count = row.slots[slot.hora] || 0;
                    const isSelectedSlot = selectedHora === slot.hora;
                    const heatCls = getHeatCellClass(count, maxSlotValue);

                    return (
                      <td key={slot.hora} className="p-[2px]">
                        <button
                          type="button"
                          onClick={() => onSelectHora(slot.hora)}
                          onMouseEnter={() =>
                            setHoveredInfo({
                              asesor: row.asesorNombre,
                              cargo: row.cargo,
                              slotLabel: slot.label,
                              count,
                            })
                          }
                          onMouseLeave={() => setHoveredInfo(null)}
                          className={`w-full h-6 rounded-[5px] text-[9.5px] font-bold flex items-center justify-center cursor-pointer transition ${heatCls} ${
                            isSelectedSlot ? 'ring-1 ring-slate-900' : ''
                          }`}
                        >
                          {count > 0 && (intervalMinutes !== 15 || count >= 1) ? count : ''}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>

        {filteredRows.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">
            No hay interacciones de asesores para mostrar en este rango.
          </div>
        )}
      </div>

      {/* === SEGMENTO: LEYENDA DE INTENSIDAD DE CALOR === */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[10.5px] text-slate-500">
        <span>Pico máximo por tramo en vista: <strong className="text-slate-800">{fmt(maxSlotValue)} interacciones</strong></span>
        <div className="flex items-center gap-1.5">
          <span>Menos</span>
          <span className="w-3.5 h-3.5 rounded-[4px] bg-slate-100 border border-slate-200" title="0" />
          <span className="w-3.5 h-3.5 rounded-[4px] bg-amber-100" title="Baja" />
          <span className="w-3.5 h-3.5 rounded-[4px] bg-orange-300" title="Media" />
          <span className="w-3.5 h-3.5 rounded-[4px] bg-[#FF5500]" title="Alta" />
          <span className="w-3.5 h-3.5 rounded-[4px] bg-rose-600" title="Pico máximo" />
          <span>Más</span>
        </div>
      </div>
    </div>
  );
}