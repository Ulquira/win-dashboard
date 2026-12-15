import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Flame,
  Navigation,
  Search,
  Siren,
  Timer,
  UserX,
  Wrench,
  X,
} from 'lucide-react';
import type {
  CrewItem,
  CrewOperationalState,
  CrewQuickFilter,
} from '../types/tecnicos.types';

// === SEGMENTO: PROPIEDADES Y PALETA PASTEL TRASLÚCIDA POR ESTADO ===
interface CuadrillasCommandPanelProps {
  isOpen: boolean;
  onClose: () => void;
  limaHoraCorte?: string;
  allCrews: CrewItem[];
  filteredCrews: CrewItem[];
  quickFilter: CrewQuickFilter;
  onChangeQuickFilter: (next: CrewQuickFilter) => void;
  partnerFilter: string;
  onChangePartnerFilter: (partner: string) => void;
  zonaFilter: string;
  estadoFilter: string;
  localSearch: string;
  onChangeLocalSearch: (val: string) => void;
  onSelectCrew: (crew: CrewItem) => void;
}

type ActionViewScope = 'ALERTAS' | 'TODAS';
type CardSortMode = 'URGENCIA' | 'TIEMPO' | 'CARGA';

const URGENCY_RANK: Record<CrewOperationalState, number> = {
  SIN_MOVIMIENTO: 1,
  PARADA: 2,
  EN_EJECUCION: 3,
  PROGRAMADA: 4,
  SOLO_QUIEBRES: 5,
  COMPLETADA: 6,
  SIN_ASIGNAR: 7,
};

const PASTEL_TILE_THEME: Record<
  CrewOperationalState,
  {
    shortTag: string;
    bgRgba: string;
    borderCls: string;
    tagCls: string;
    timeCls: string;
    pendingBadgeCls: string;
    blinkClass: string;
  }
> = {
  SIN_MOVIMIENTO: {
    shortTag: 'SIN MOV.',
    bgRgba: 'rgba(244, 63, 94, 0.16)',
    borderCls: 'border-rose-300/90',
    tagCls: 'bg-rose-600/90 text-white',
    timeCls: 'bg-rose-500/15 text-rose-900 border border-rose-300/70',
    pendingBadgeCls: 'bg-rose-600 text-white',
    blinkClass: 'noc-pastel-blink-sin-mov',
  },
  PARADA: {
    shortTag: 'PARADA',
    bgRgba: 'rgba(245, 158, 11, 0.17)',
    borderCls: 'border-amber-300/90',
    tagCls: 'bg-amber-500/90 text-white',
    timeCls: 'bg-amber-500/15 text-amber-900 border border-amber-300/70',
    pendingBadgeCls: 'bg-amber-600 text-white',
    blinkClass: 'noc-pastel-blink-parada',
  },
  EN_EJECUCION: {
    shortTag: 'EN RUTA',
    bgRgba: 'rgba(14, 165, 233, 0.14)',
    borderCls: 'border-sky-300/80',
    tagCls: 'bg-sky-600/85 text-white',
    timeCls: 'bg-sky-500/15 text-sky-900 border border-sky-300/60',
    pendingBadgeCls: 'bg-sky-700 text-white',
    blinkClass: '',
  },
  PROGRAMADA: {
    shortTag: 'TRAMO',
    bgRgba: 'rgba(99, 102, 241, 0.14)',
    borderCls: 'border-indigo-300/80',
    tagCls: 'bg-indigo-600/85 text-white',
    timeCls: 'bg-indigo-500/15 text-indigo-900 border border-indigo-300/60',
    pendingBadgeCls: 'bg-indigo-700 text-white',
    blinkClass: '',
  },
  COMPLETADA: {
    shortTag: 'COMPLETA',
    bgRgba: 'rgba(16, 185, 129, 0.15)',
    borderCls: 'border-emerald-300/85',
    tagCls: 'bg-emerald-600/85 text-white',
    timeCls: 'bg-emerald-500/15 text-emerald-900 border border-emerald-300/60',
    pendingBadgeCls: 'bg-emerald-700 text-white',
    blinkClass: '',
  },
  SOLO_QUIEBRES: {
    shortTag: 'SIN PEND.',
    bgRgba: 'rgba(100, 116, 139, 0.13)',
    borderCls: 'border-slate-300/80',
    tagCls: 'bg-slate-600/85 text-white',
    timeCls: 'bg-slate-500/15 text-slate-700 border border-slate-300/60',
    pendingBadgeCls: 'bg-slate-700 text-white',
    blinkClass: '',
  },
  SIN_ASIGNAR: {
    shortTag: 'SIN TÉC.',
    bgRgba: 'rgba(139, 92, 246, 0.14)',
    borderCls: 'border-violet-300/85',
    tagCls: 'bg-violet-600/85 text-white',
    timeCls: 'bg-violet-500/15 text-violet-900 border border-violet-300/60',
    pendingBadgeCls: 'bg-violet-700 text-white',
    blinkClass: '',
  },
};

// === SEGMENTO: CÁLCULO Y FALLBACK LOCAL DE TIEMPO EN ESTADO ===
function parseHmToMin(hm?: string | null): number | null {
  if (!hm || !/^\d{1,2}:\d{2}$/.test(hm.trim())) return null;
  const [h, m] = hm.trim().split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

function formatMinsCompact(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${String(m).padStart(2, '0')}m` : `${h}h`;
}

function resolveCrewDuration(
  crew: CrewItem,
  visualState: CrewOperationalState,
  corteMin: number | null
): { mins: number; label: string } {
  if (
    typeof crew.minutos_en_estado === 'number' &&
    crew.minutos_en_estado >= 0 &&
    crew.tiempo_estado_label
  ) {
    return { mins: crew.minutos_en_estado, label: crew.tiempo_estado_label };
  }

  if (typeof crew.minutos_inactividad === 'number' && crew.minutos_inactividad > 0) {
    return {
      mins: crew.minutos_inactividad,
      label: formatMinsCompact(crew.minutos_inactividad),
    };
  }

  if (corteMin !== null) {
    const lastMin = parseHmToMin(crew.ultima_actividad_hm);
    const firstMin = parseHmToMin(crew.primer_inicio_hm);

    if (visualState === 'SIN_MOVIMIENTO') {
      const earliestSlot = (crew.ordenes || []).reduce<number>((minAcc, o) => {
        if (o.category !== 'PEND') return minAcc;
        const m = o.tramo ? parseHmToMin(o.tramo.slice(0, 5)) : null;
        return m !== null && m < minAcc ? m : minAcc;
      }, 480);
      if (corteMin >= earliestSlot) {
        const diff = Math.max(1, corteMin - earliestSlot);
        return { mins: diff, label: formatMinsCompact(diff) };
      }
    }

    if (visualState === 'PARADA') {
      const ref = lastMin ?? firstMin;
      if (ref !== null && corteMin >= ref) {
        const diff = Math.max(1, corteMin - ref);
        return { mins: diff, label: formatMinsCompact(diff) };
      }
    }

    if (visualState === 'EN_EJECUCION') {
      const ref = lastMin ?? firstMin;
      if (ref !== null && corteMin >= ref) {
        const diff = Math.max(1, corteMin - ref);
        return { mins: diff, label: formatMinsCompact(diff) };
      }
    }

    if (visualState === 'COMPLETADA' && lastMin !== null && corteMin >= lastMin) {
      const diff = Math.max(0, corteMin - lastMin);
      return { mins: diff, label: `Hace ${formatMinsCompact(diff)}` };
    }
  }

  if (crew.ultima_actividad_hm) {
    return { mins: 0, label: crew.ultima_actividad_hm };
  }
  return { mins: 0, label: '--' };
}

// === SEGMENTO: COMPONENTE MURO COMPACTO PASTEL TRASLÚCIDO DE CUADRILLAS ===
export function CuadrillasCommandPanel({
  isOpen,
  onClose,
  limaHoraCorte,
  allCrews,
  filteredCrews,
  quickFilter,
  onChangeQuickFilter,
  partnerFilter,
  onChangePartnerFilter,
  zonaFilter,
  estadoFilter,
  localSearch,
  onChangeLocalSearch,
  onSelectCrew,
}: CuadrillasCommandPanelProps) {
  const [actionScope, setActionScope] = useState<ActionViewScope>('ALERTAS');
  const [sortMode, setSortMode] = useState<CardSortMode>('URGENCIA');
  const [blinkEnabled, setBlinkEnabled] = useState<boolean>(true);
  const [visibleLimit, setVisibleLimit] = useState<number>(48);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const corteMin = useMemo(() => parseHmToMin(limaHoraCorte), [limaHoraCorte]);

  const normalizeVisualState = (c: CrewItem): CrewOperationalState => {
    if (c.estado_operativo === 'SIN_MOVIMIENTO' && Number(c.agendadas || 0) === 0) {
      return 'SOLO_QUIEBRES';
    }
    return c.estado_operativo;
  };

  // === SEGMENTO: MÉTRICAS DE CABECERA Y LISTA COMPLETA DE TODOS LOS PARTNERS ===
  const scopeStats = useMemo(() => {
    const needle = localSearch.trim().toLowerCase();
    let sinMov = 0;
    let paradas = 0;
    let enRuta = 0;
    let espera = 0;
    let completas = 0;
    let totalReal = 0;

    const partnerSummaryMap = new Map<
      string,
      {
        partner: string;
        totalCrews: number;
        sinMov: number;
        paradas: number;
        enRuta: number;
        totalOts: number;
      }
    >();

    for (const c of allCrews) {
      if (c.is_unassigned) continue;
      if (zonaFilter !== 'TODAS' && !c.sectores.includes(zonaFilter) && c.zona !== zonaFilter) {
        continue;
      }
      if (estadoFilter !== 'TODOS' && !(Number(c.estados?.[estadoFilter] || 0) > 0)) {
        continue;
      }
      if (needle) {
        const hay = `${c.cuadrilla} ${c.partner} ${c.zona} ${c.servicios.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) continue;
      }

      const isRealSinMov =
        c.estado_operativo === 'SIN_MOVIMIENTO' && Number(c.agendadas || 0) > 0;
      const isRealParada =
        c.estado_operativo === 'PARADA' &&
        Number(c.en_curso || 0) === 0 &&
        Number(c.agendadas || 0) > 0;
      const isEnRuta =
        c.estado_operativo === 'EN_EJECUCION' || Number(c.en_curso || 0) > 0;

      // Acumular TODOS los partners activos en el filtro actual (con o sin alertas)
      const pName = c.partner || 'SIN PARTNER';
      const pNode = partnerSummaryMap.get(pName) || {
        partner: pName,
        totalCrews: 0,
        sinMov: 0,
        paradas: 0,
        enRuta: 0,
        totalOts: 0,
      };
      pNode.totalCrews += 1;
      pNode.totalOts += Number(c.total || 0);
      if (isRealSinMov) pNode.sinMov += 1;
      if (isRealParada) pNode.paradas += 1;
      if (isEnRuta) pNode.enRuta += 1;
      partnerSummaryMap.set(pName, pNode);

      if (partnerFilter !== 'TODOS' && c.partner !== partnerFilter) continue;

      totalReal++;
      if (isRealSinMov) sinMov++;
      else if (isRealParada) paradas++;
      else if (isEnRuta) enRuta++;
      else if (c.estado_operativo === 'PROGRAMADA') espera++;
      else if (c.estado_operativo === 'COMPLETADA') completas++;
    }

    const allPartnersList = Array.from(partnerSummaryMap.values()).sort(
      (a, b) =>
        b.sinMov - a.sinMov ||
        b.paradas - a.paradas ||
        b.totalCrews - a.totalCrews ||
        a.partner.localeCompare(b.partner, 'es')
    );

    return {
      sinMov,
      paradas,
      alertasTotal: sinMov + paradas,
      enRuta,
      espera,
      completas,
      totalReal,
      allPartnersList,
    };
  }, [allCrews, zonaFilter, estadoFilter, localSearch, partnerFilter]);

  // === SEGMENTO: ORDENAMIENTO POR URGENCIA Y TIEMPO EN ESTADO ===
  const prioritizedCards = useMemo(() => {
    const base = filteredCrews.filter((c) => {
      const st = normalizeVisualState(c);
      if (quickFilter === 'SIN_MOVIMIENTO') return st === 'SIN_MOVIMIENTO';
      if (quickFilter !== 'TODAS') return true;
      if (actionScope === 'ALERTAS') {
        return st === 'SIN_MOVIMIENTO' || st === 'PARADA';
      }
      return !c.is_unassigned;
    });

    const list =
      base.length > 0 || quickFilter !== 'TODAS'
        ? base
        : filteredCrews.filter((c) => !c.is_unassigned);

    return list
      .map((crew) => {
        const visualState = normalizeVisualState(crew);
        const dur = resolveCrewDuration(crew, visualState, corteMin);
        return { crew, visualState, durationMins: dur.mins, durationLabel: dur.label };
      })
      .sort((a, b) => {
        if (sortMode === 'TIEMPO') {
          return (
            b.durationMins - a.durationMins ||
            URGENCY_RANK[a.visualState] - URGENCY_RANK[b.visualState]
          );
        }
        if (sortMode === 'CARGA') {
          return (
            b.crew.total - a.crew.total ||
            URGENCY_RANK[a.visualState] - URGENCY_RANK[b.visualState]
          );
        }
        const rankDiff = URGENCY_RANK[a.visualState] - URGENCY_RANK[b.visualState];
        if (rankDiff !== 0) return rankDiff;
        if (b.durationMins !== a.durationMins) return b.durationMins - a.durationMins;
        return b.crew.agendadas - a.crew.agendadas || b.crew.total - a.crew.total;
      });
  }, [filteredCrews, quickFilter, actionScope, sortMode, corteMin]);

  if (!isOpen) return null;

  const displayedCards = prioritizedCards.slice(0, visibleLimit);

  const handlePillClick = (target: CrewQuickFilter, scope?: ActionViewScope) => {
    setVisibleLimit(48);
    if (scope) {
      setActionScope(scope);
      onChangeQuickFilter('TODAS');
      return;
    }
    onChangeQuickFilter(quickFilter === target ? 'TODAS' : target);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      {/* KEYFRAMES PASTELES TRASLÚCIDOS PARA SIN MOVIMIENTO Y PARADA */}
      <style>{`
        @keyframes nocPastelBlinkSinMov {
          0%, 100% {
            background-color: rgba(244, 63, 94, 0.13);
            box-shadow: 0 0 0 0 rgba(244, 63, 94, 0.15);
          }
          50% {
            background-color: rgba(244, 63, 94, 0.34);
            box-shadow: 0 0 14px 2px rgba(244, 63, 94, 0.36);
          }
        }
        @keyframes nocPastelBlinkParada {
          0%, 100% {
            background-color: rgba(245, 158, 11, 0.13);
            box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.15);
          }
          50% {
            background-color: rgba(245, 158, 11, 0.34);
            box-shadow: 0 0 12px 2px rgba(245, 158, 11, 0.34);
          }
        }
        .noc-pastel-blink-sin-mov {
          animation: nocPastelBlinkSinMov 1.15s ease-in-out infinite;
        }
        .noc-pastel-blink-parada {
          animation: nocPastelBlinkParada 1.45s ease-in-out infinite;
        }
      `}</style>

      <div
        className="w-full max-w-[1440px] max-h-[94vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* === SEGMENTO: CABECERA COMPACTA DEL PANEL DE ALERTAS === */}
        <div className="px-4 py-3 border-b border-slate-200/80 space-y-2.5 shrink-0 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="p-1.5 rounded-xl bg-rose-100 text-rose-600 border border-rose-200">
                <Siren size={16} />
              </span>
              <h3 className="text-sm font-black tracking-tight text-slate-900 uppercase">
                Muro de Alertas de Cuadrillas
              </h3>
              {limaHoraCorte && (
                <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-[10px] font-bold text-slate-600 tabular-nums">
                  Corte {limaHoraCorte}
                </span>
              )}
              {partnerFilter !== 'TODOS' && (
                <button
                  type="button"
                  onClick={() => onChangePartnerFilter('TODOS')}
                  className="px-2.5 py-0.5 rounded-lg bg-[#FFF0E5] text-[#FF5500] border border-orange-200 text-[10.5px] font-extrabold cursor-pointer"
                >
                  {partnerFilter} ✕
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 w-48 focus-within:border-[#FF5500]">
                <Search size={12} className="text-slate-400 mr-1.5 shrink-0" />
                <input
                  type="text"
                  placeholder="Buscar cuadrilla o partner..."
                  value={localSearch}
                  onChange={(e) => onChangeLocalSearch(e.target.value)}
                  className="bg-transparent text-[11px] text-slate-800 placeholder-slate-400 focus:outline-none w-full"
                />
              </div>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as CardSortMode)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 text-[11px] font-bold text-slate-700 focus:outline-none focus:border-[#FF5500]"
              >
                <option value="URGENCIA">Prioridad + Tiempo</option>
                <option value="TIEMPO">Mayor tiempo en estado</option>
                <option value="CARGA">Mayor carga OTs</option>
              </select>

              <button
                type="button"
                onClick={() => setBlinkEnabled((p) => !p)}
                title="Activar o pausar el parpadeo de alertas"
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[10.5px] font-bold cursor-pointer transition ${
                  blinkEnabled
                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                    : 'bg-slate-100 border-slate-200 text-slate-500'
                }`}
              >
                <Eye size={12} />
                <span>{blinkEnabled ? 'Titileo ON' : 'Titileo OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition cursor-pointer"
              >
                <X size={13} />
                <span>Cerrar</span>
              </button>
            </div>
          </div>

          {/* === SEGMENTO: FILTROS SEMÁFORO PASTELES === */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePillClick('TODAS', 'ALERTAS')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-extrabold border transition cursor-pointer ${
                  quickFilter === 'TODAS' && actionScope === 'ALERTAS'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70'
                }`}
              >
                <Flame size={12} className="text-[#FF5500]" />
                <span>Alertas ({fmt(scopeStats.alertasTotal)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('SIN_MOVIMIENTO')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-extrabold border transition cursor-pointer ${
                  quickFilter === 'SIN_MOVIMIENTO'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                    : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                }`}
              >
                <UserX size={12} />
                <span>Sin Mov. ({fmt(scopeStats.sinMov)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('PARADA')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-extrabold border transition cursor-pointer ${
                  quickFilter === 'PARADA'
                    ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                    : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                }`}
              >
                <AlertTriangle size={12} />
                <span>Paradas ({fmt(scopeStats.paradas)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('EN_EJECUCION')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer ${
                  quickFilter === 'EN_EJECUCION'
                    ? 'bg-sky-600 text-white border-sky-600 shadow-2xs'
                    : 'bg-sky-50 text-sky-800 border-sky-200 hover:bg-sky-100'
                }`}
              >
                <Navigation size={12} />
                <span>En Ruta ({fmt(scopeStats.enRuta)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('PROGRAMADA')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer ${
                  quickFilter === 'PROGRAMADA'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <Timer size={12} />
                <span>Tramo ({fmt(scopeStats.espera)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('COMPLETADA')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer ${
                  quickFilter === 'COMPLETADA'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                <CheckCircle2 size={12} />
                <span>Completas ({fmt(scopeStats.completas)})</span>
              </button>

              <button
                type="button"
                onClick={() => handlePillClick('TODAS', 'TODAS')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold border transition cursor-pointer ${
                  quickFilter === 'TODAS' && actionScope === 'TODAS'
                    ? 'bg-[#FF5500] text-white border-[#FF5500] shadow-2xs'
                    : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70'
                }`}
              >
                <Wrench size={12} />
                <span>Todas ({fmt(scopeStats.totalReal)})</span>
              </button>
            </div>

            <span className="text-[10px] text-slate-400 font-medium">
              T=Total • F=Fin • R=Ruta • P=Pendientes
            </span>
          </div>

          {/* === SEGMENTO: LISTA COMPLETA DE TODOS LOS PARTNERS ACTIVOS === */}
          {scopeStats.allPartnersList.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 max-h-24 overflow-y-auto pt-1 border-t border-slate-100 text-[10.5px] tabular-nums">
              <span className="inline-flex items-center gap-1 text-[9.5px] font-black uppercase text-slate-400 mr-1">
                <Building2 size={11} className="text-[#FF5500]" />
                Partners ({scopeStats.allPartnersList.length}):
              </span>

              <button
                type="button"
                onClick={() => onChangePartnerFilter('TODOS')}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold transition cursor-pointer ${
                  partnerFilter === 'TODOS'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>Todos</span>
              </button>

              {scopeStats.allPartnersList.map((p) => {
                const isSelected = partnerFilter === p.partner;
                const hasAlerts = p.sinMov > 0 || p.paradas > 0;
                return (
                  <button
                    key={p.partner}
                    type="button"
                    onClick={() => onChangePartnerFilter(isSelected ? 'TODOS' : p.partner)}
                    title={`${p.partner}: ${p.totalCrews} cuadrillas (${p.totalOts} OTs) • Sin mov: ${p.sinMov} • Paradas: ${p.paradas}`}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#FF5500] text-white border-[#FF5500] shadow-2xs'
                        : hasAlerts
                          ? 'bg-rose-50/60 text-slate-800 border-rose-200 hover:bg-rose-100/60'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{p.partner}</span>
                    <span
                      className={`text-[9.5px] font-semibold ${
                        isSelected ? 'text-white/90' : 'text-slate-400'
                      }`}
                    >
                      ({p.totalCrews})
                    </span>
                    {p.sinMov > 0 && (
                      <span
                        className={`px-1 rounded text-[9px] font-black ${
                          isSelected ? 'bg-white text-rose-700' : 'bg-rose-500/90 text-white'
                        }`}
                      >
                        {p.sinMov}
                      </span>
                    )}
                    {p.paradas > 0 && (
                      <span
                        className={`px-1 rounded text-[9px] font-black ${
                          isSelected ? 'bg-white/90 text-amber-800' : 'bg-amber-400/90 text-amber-950'
                        }`}
                      >
                        {p.paradas}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* === SEGMENTO: GRILLA COMPACTA DE TARJETAS PASTELES TRASLÚCIDAS === */}
        <div className="flex-1 overflow-y-auto p-3.5 bg-slate-50/70 space-y-3">
          {displayedCards.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5">
              {displayedCards.map(({ crew, visualState, durationLabel }) => {
                const theme = PASTEL_TILE_THEME[visualState] || PASTEL_TILE_THEME.EN_EJECUCION;
                const animCls = blinkEnabled ? theme.blinkClass : '';

                return (
                  <button
                    key={crew.cuadrilla}
                    type="button"
                    onClick={() => onSelectCrew(crew)}
                    style={!animCls ? { backgroundColor: theme.bgRgba } : undefined}
                    title={`${crew.cuadrilla} (${crew.partner} • ${crew.zona})\n${crew.motivo_parada || ''}`}
                    className={`text-left rounded-xl border backdrop-blur-xs ${theme.borderCls} ${animCls} px-2.5 py-2 transition transform hover:scale-[1.015] hover:shadow-md cursor-pointer flex flex-col justify-between gap-1.5 min-h-[78px]`}
                  >
                    {/* Fila 1: Partner/Zona + Tiempo en estado */}
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[9px] font-extrabold uppercase tracking-tight text-slate-600 truncate">
                        {crew.partner} • {crew.zona}
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-md text-[9.5px] font-black tabular-nums shrink-0 ${theme.timeCls}`}
                      >
                        <Clock size={9} />
                        <span>{durationLabel}</span>
                      </span>
                    </div>

                    {/* Fila 2: Nombre de la cuadrilla */}
                    <div className="text-[11px] font-extrabold leading-tight text-slate-900 line-clamp-1 w-full">
                      {crew.cuadrilla}
                    </div>

                    {/* Fila 3: Etiqueta de Estado + Contadores T / F / R / P */}
                    <div className="flex items-center justify-between gap-1 pt-1 border-t border-slate-900/10 w-full text-[9.5px] tabular-nums">
                      <span
                        className={`px-1.5 py-0.2 rounded-md font-extrabold text-[8.5px] uppercase tracking-wide shrink-0 ${theme.tagCls}`}
                      >
                        {theme.shortTag}
                      </span>

                      <div className="flex items-center gap-1 font-bold text-slate-700">
                        <span>T:{crew.total}</span>
                        <span>F:{crew.finalizadas}</span>
                        {crew.en_curso > 0 && <span>R:{crew.en_curso}</span>}
                        <span
                          className={
                            crew.agendadas > 0
                              ? `px-1 rounded font-black ${theme.pendingBadgeCls}`
                              : 'opacity-65'
                          }
                        >
                          P:{crew.agendadas}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400 bg-white rounded-xl border border-slate-100">
              No hay cuadrillas en este estado o filtro seleccionado.
            </div>
          )}

          {prioritizedCards.length > visibleLimit && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-200/80 text-xs text-slate-500">
              <span>
                Mostrando <strong className="text-slate-900">{fmt(displayedCards.length)}</strong> de{' '}
                <strong className="text-slate-900">{fmt(prioritizedCards.length)}</strong> cuadrillas
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 48)}
                className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#FFF0E5] border border-slate-200 text-slate-700 hover:text-[#FF5500] font-bold text-xs transition cursor-pointer"
              >
                Ver más (+48)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}