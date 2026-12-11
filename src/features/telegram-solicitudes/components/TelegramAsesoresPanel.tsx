import { useState, useMemo } from 'react';
import { Users, Search, ArrowUpDown, UserX } from 'lucide-react';
import type {
  TelegramAsesorMetric,
  TelegramCargoFilter,
} from '../types/telegram.types';
import { formatDurationSeconds, getSlaDurationBadgeCls } from '../utils/contextParser';

// === SEGMENTO: PANEL DE CONTROL DE ATENCIÓN CON BADGE Y FILTRO POR CARGO ===
interface TelegramAsesoresPanelProps {
  asesores: TelegramAsesorMetric[];
  sinAsesorCount: number;
  selectedAsesor: string;
  onSelectAsesor: (asesorRaw: string) => void;
  cargoFilter: TelegramCargoFilter;
  onChangeCargo: (cargo: TelegramCargoFilter) => void;
}

type SortKey = 'casos' | 'tiempo' | 'sla';

export function TelegramAsesoresPanel({
  asesores,
  sinAsesorCount,
  selectedAsesor,
  onSelectAsesor,
  cargoFilter,
  onChangeCargo,
}: TelegramAsesoresPanelProps) {
  const [search, setSearch] = useState<string>('');
  const [sortBy, setSortBy] = useState<SortKey>('casos');
  const [sortAsc, setSortAsc] = useState<boolean>(false);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const handleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortBy(key);
      setSortAsc(key === 'tiempo');
    }
  };

  const visibleAsesores = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? asesores.filter(
          (a) =>
            a.asesorNombre.toLowerCase().includes(q) ||
            (a.cargo || 'Asesor').toLowerCase().includes(q) ||
            (a.aliases || []).some((al) => al.toLowerCase().includes(q))
        )
      : asesores;

    const factor = sortAsc ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (sortBy === 'tiempo') {
        const ta = a.avgRespuestaSeg ?? 999999;
        const tb = b.avgRespuestaSeg ?? 999999;
        return (ta - tb) * factor;
      }
      if (sortBy === 'sla') {
        return (a.sla5MinPct - b.sla5MinPct) * factor;
      }
      return (a.totalCasos - b.totalCasos) * factor;
    });
  }, [asesores, search, sortBy, sortAsc]);

  const maxCasos = useMemo(
    () => Math.max(1, ...asesores.map((a) => a.totalCasos)),
    [asesores]
  );

  const roleTitle =
    cargoFilter === 'Supervisor'
      ? 'Control de Atención — Supervisores'
      : cargoFilter === 'Asesor'
        ? 'Control de Atención — Asesores'
        : 'Control de Atención por Personal';

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between space-y-3.5 h-full">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <div
              className={`p-2 rounded-xl ${
                cargoFilter === 'Supervisor'
                  ? 'bg-violet-50 text-violet-600'
                  : 'bg-sky-50 text-sky-600'
              }`}
            >
              <Users size={15} />
            </div>
            <div>
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                {roleTitle} ({asesores.length})
              </h3>
              <p className="text-[10.5px] text-slate-400">
                Nombres y cargos homologados • Clic para filtrar
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* SELECTOR COMPACTO DE CARGO DENTRO DEL PANEL */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 text-[10px]">
              {(['TODOS', 'Asesor', 'Supervisor'] as const).map((opt) => {
                const active = cargoFilter === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => onChangeCargo(opt)}
                    className={`px-2 py-1 rounded-lg font-extrabold cursor-pointer transition ${
                      active
                        ? opt === 'Supervisor'
                          ? 'bg-violet-600 text-white'
                          : opt === 'Asesor'
                            ? 'bg-sky-600 text-white'
                            : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt === 'TODOS' ? 'Todos' : opt === 'Asesor' ? 'Asesor' : 'Sup.'}
                  </button>
                );
              })}
            </div>

            {sinAsesorCount > 0 && cargoFilter === 'TODOS' && (
              <button
                type="button"
                onClick={() => onSelectAsesor('SIN_ASESOR')}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl text-[10px] font-bold border transition cursor-pointer ${
                  selectedAsesor === 'SIN_ASESOR'
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <UserX size={11} /> Sin asesor ({fmt(sinAsesorCount)})
              </button>
            )}

            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 w-36 focus-within:border-[#FF5500]">
              <Search size={12} className="text-slate-400 mr-1.5 shrink-0" />
              <input
                type="text"
                placeholder="Buscar..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent text-[11px] text-slate-800 focus:outline-none w-full"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[380px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-left">Homologado / Cargo</th>
                <th className="py-2.5 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('casos')}
                    className="inline-flex items-center gap-1 uppercase cursor-pointer hover:text-[#FF5500]"
                  >
                    <span>Casos</span>
                    <ArrowUpDown size={10} />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('tiempo')}
                    className="inline-flex items-center gap-1 uppercase cursor-pointer hover:text-[#FF5500]"
                  >
                    <span>T. Promedio</span>
                    <ArrowUpDown size={10} />
                  </button>
                </th>
                <th className="py-2.5 px-2 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('sla')}
                    className="inline-flex items-center gap-1 uppercase cursor-pointer hover:text-[#FF5500]"
                  >
                    <span>≤ 5m</span>
                    <ArrowUpDown size={10} />
                  </button>
                </th>
                <th className="py-2.5 px-2.5 text-right">&gt; 15m</th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 tabular-nums">
              {visibleAsesores.map((a) => {
                const isSelected = selectedAsesor === a.asesorRaw;
                const barWidth = Math.max(4, Math.round((a.totalCasos / maxCasos) * 100));
                const isSup = a.cargo === 'Supervisor';
                const aliasTooltip =
                  a.aliases && a.aliases.length > 0
                    ? `[${a.cargo || 'Asesor'}] Alias en Telegram: ${a.aliases.join(' | ')}`
                    : a.asesorNombre;

                return (
                  <tr
                    key={a.asesorRaw}
                    onClick={() => onSelectAsesor(a.asesorRaw)}
                    title={aliasTooltip}
                    className={`cursor-pointer transition ${
                      isSelected ? 'bg-[#FFF0E5]/75' : 'hover:bg-slate-50/90'
                    }`}
                  >
                    <td className="py-2 px-3 max-w-[225px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-slate-900 truncate">
                          {a.asesorNombre}
                        </span>
                        <span
                          className={`px-1.5 py-0.2 rounded-md text-[9px] font-extrabold uppercase border shrink-0 ${
                            isSup
                              ? 'bg-violet-50 text-violet-700 border-violet-200'
                              : 'bg-sky-50 text-sky-700 border-sky-200'
                          }`}
                        >
                          {isSup ? 'Sup' : 'Asesor'}
                        </span>
                        {a.isHomologado === false && (
                          <span
                            className="w-2 h-2 rounded-full bg-amber-500 shrink-0"
                            title="Sin regla en Homologación"
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden shrink-0">
                          <div
                            className={`h-full rounded-full ${
                              isSup ? 'bg-violet-500' : 'bg-[#FF5500]'
                            }`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                        <span className="text-[10px] text-slate-400 truncate">
                          {a.sharePct}% {a.asesorHandle ? `• ${a.asesorHandle}` : ''}
                        </span>
                      </div>
                    </td>

                    <td className="py-2 px-2.5 text-right">
                      <span className="font-extrabold text-slate-900">{fmt(a.totalCasos)}</span>
                      <span className="block text-[10px] text-emerald-700">
                        {fmt(a.aprobados)} aprob.
                      </span>
                    </td>

                    <td className="py-2 px-2.5 text-right whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${getSlaDurationBadgeCls(
                          a.avgRespuestaSeg
                        )}`}
                      >
                        {formatDurationSeconds(a.avgRespuestaSeg)}
                      </span>
                    </td>

                    <td className="py-2 px-2 text-right font-semibold text-slate-700">
                      {a.sla5MinPct}%
                    </td>

                    <td className="py-2 px-2.5 text-right">
                      {a.mayor15Min > 0 ? (
                        <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 font-bold text-[10.5px]">
                          {fmt(a.mayor15Min)}
                        </span>
                      ) : (
                        <span className="text-slate-300">0</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {visibleAsesores.length === 0 && (
            <div className="py-8 text-center text-xs text-slate-400">
              No hay registros para el cargo o filtro seleccionado.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}