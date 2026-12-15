import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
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

// === SEGMENTO: PROPIEDADES Y ESTILOS SÓLIDOS DE ALERTA ===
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

const SOLID_TILE_THEME: Record<
  CrewOperationalState,
  {
    shortTag: string;
    baseBgStyle: string;
    borderCls: string;
    blinkClass: string;
  }
> = {
  SIN_MOVIMIENTO: {
    shortTag: 'SIN MOV.',
    baseBgStyle: '#dc2626',
    borderCls: 'border-rose-300',
    blinkClass: 'noc-blink-sin-mov',
  },
  PARADA: {
    shortTag: 'PARADA',
    baseBgStyle: '#d97706',
    borderCls: 'border-amber-300',
    blinkClass: 'noc-blink-parada',
  },
  EN_EJECUCION: {
    shortTag: 'EN RUTA',
    baseBgStyle: '#0284c7',
    borderCls: 'border-sky-400',
    blinkClass: '',
  },
  PROGRAMADA: {
    shortTag: 'TRAMO',
    baseBgStyle: '#4f46e5',
    borderCls: 'border-indigo-400',
    blinkClass: '',
  },
  COMPLETADA: {
    shortTag: 'COMPLETA',
    baseBgStyle: '#059669',
    borderCls: 'border-emerald-400',
    blinkClass: '',
  },
  SOLO_QUIEBRES: {
    shortTag: 'SIN PEND.',
    baseBgStyle: '#475569',
    borderCls: 'border-slate-400',
    blinkClass: '',
  },
  SIN_ASIGNAR: {
    shortTag: 'SIN TÉC.',
    baseBgStyle: '#7c3aed',
    borderCls: 'border-violet-400',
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

// === SEGMENTO: COMPONENTE MURO COMPACTO DE ALERTAS NOC ===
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

  // === SEGMENTO: MÉTRICAS DE CABECERA Y PARTNERS CRÍTICOS ===
  const scopeStats = useMemo(() => {
    const needle = localSearch.trim().toLowerCase();
    let sinMov = 0;
    let paradas = 0;
    let enRuta = 0;
    let espera = 0;
    let completas = 0;
    let totalReal = 0;

    const partnerAlertMap = new Map<
      string,
      { partner: string; sinMov: number; paradas: number; pendientesOts: number }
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

      if (isRealSinMov || isRealParada) {
        const pNode = partnerAlertMap.get(c.partner) || {
          partner: c.partner,
          sinMov: 0,
          paradas: 0,
          pendientesOts: 0,
        };
        if (isRealSinMov) pNode.sinMov++;
        if (isRealParada) pNode.paradas++;
        pNode.pendientesOts += Number(c.agendadas || 0);
        partnerAlertMap.set(c.partner, pNode);
      }

      if (partnerFilter !== 'TODOS' && c.partner !== partnerFilter) continue;

      totalReal++;
      if (isRealSinMov) sinMov++;
      else if (isRealParada) paradas++;
      else if (c.estado_operativo === 'EN_EJECUCION' || Number(c.en_curso || 0) > 0) enRuta++;
      else if (c.estado_operativo === 'PROGRAMADA') espera++;
      else if (c.estado_operativo === 'COMPLETADA') completas++;
    }

    const alertPartners = Array.from(partnerAlertMap.values()).sort(
      (a, b) => b.sinMov - a.sinMov || b.paradas - a.paradas || b.pendientesOts - a.pendientesOts
    );

    return {
      sinMov,
      paradas,
      alertasTotal: sinMov + paradas,
      enRuta,
      espera,
      completas,
      totalReal,
      alertPartners,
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
      className="fixed inset-0 z-40 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      {/* KEYFRAMES TÁCTICOS DE ALTO CONTRASTE PARA SIN MOVIMIENTO Y PARADA */}
      <style>{`
        @keyframes nocBlinkSinMov {
          0%, 100% { background-color: #dc2626; box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.7); }
          50% { background-color: #991b1b; box-shadow: 0 0 14px 3px rgba(244, 63, 94, 0.85); }
        }
        @keyframes nocBlinkParada {
          0%, 100% { background-color: #d97706; box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.6); }
          50% { background-color: #b45309; box-shadow: 0 0 12px 2px rgba(251, 191, 36, 0.8); }
        }
        .noc-blink-sin-mov {
          animation: nocBlinkSinMov 1.05s ease-in-out infinite;
        }
        .noc-blink-parada {
          animation: nocBlinkParada 1.35s ease-in-out infinite;
        }
      `}</style>

      <div
        className="w-full max-w-[1440px] max-h-[94vh] bg-slate-900 text-white border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* === SEGMENTO: CABECERA COMPACTA DEL PANEL DE ALERTAS === */}
        <div className="px-4 py-3 border-b border-slate-800 space-y-2.5 shrink-0 bg-slate-950/90">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="p-1.5 rounded-lg bg-rose-600 text-white">
                <Siren size={16} />
              </span>
              <h3 className="text-sm font-black tracking-tight text-white uppercase">
                Muro de Alertas de Cuadrillas
              </h3>
              {limaHoraCorte && (
                <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[10px] font-bold text-slate-300 tabular-nums">
                  Corte {limaHoraCorte}
                </span>
              )}
              {partnerFilter !== 'TODOS' && (
                <button
                  type="button"
                  onClick={() => onChangePartnerFilter('TODOS')}
                  className="px-2 py-0.5 rounded-md bg-[#FF5500] text-white text-[10.5px] font-extrabold cursor-pointer"
                >
                  {partnerFilter} ✕
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <div className="flex items-center bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1 w-48 focus-within:border-[#FF5500]">
                <Search size={12} className="text-slate-400 mr-1.5 shrink-0" />
                <input
                  type="text"
                  placeholder="Buscar cuadrilla o partner..."
                  value={localSearch}
                  onChange={(e) => onChangeLocalSearch(e.target.value)}
                  className="bg-transparent text-[11px] text-white placeholder-slate-500 focus:outline-none w-full"
                />
              </div>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as CardSortMode)}
                className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1 text-[11px] font-bold text-slate-200 focus:outline-none focus:border-[#FF5500]"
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
                    ? 'bg-rose-600/20 border-rose-500/60 text-rose-300'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                <Eye size={12} />
                <span>{blinkEnabled ? 'Titileo ON' : 'Titileo OFF'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px] transition cursor-pointer"
              >
                <X size={13} />
                <span>Cerrar</span>
              </button>
            </div>
          </div>

          {/* === SEGMENTO: FILTROS SEMÁFORO COMPACTOS === */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handlePillClick('TODAS', 'ALERTAS')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-extrabold border transition cursor-pointer ${
                  quickFilter === 'TODAS' && actionScope === 'ALERTAS'
                    ? 'bg-white text-slate-950 border-white'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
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
                    ? 'bg-rose-600 text-white border-rose-300 ring-2 ring-rose-400/50'
                    : 'bg-rose-950/80 text-rose-200 border-rose-700 hover:bg-rose-900'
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
                    ? 'bg-amber-500 text-white border-amber-200 ring-2 ring-amber-400/50'
                    : 'bg-amber-950/80 text-amber-200 border-amber-700 hover:bg-amber-900'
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
                    ? 'bg-sky-600 text-white border-sky-300'
                    : 'bg-sky-950/70 text-sky-200 border-sky-800 hover:bg-sky-900'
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
                    ? 'bg-indigo-600 text-white border-indigo-300'
                    : 'bg-indigo-950/70 text-indigo-200 border-indigo-800 hover:bg-indigo-900'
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
                    ? 'bg-emerald-600 text-white border-emerald-300'
                    : 'bg-emerald-950/70 text-emerald-200 border-emerald-800 hover:bg-emerald-900'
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
                    ? 'bg-[#FF5500] text-white border-orange-300'
                    : 'bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700'
                }`}
              >
                <Wrench size={12} />
                <span>Todas ({fmt(scopeStats.totalReal)})</span>
              </button>
            </div>

            <span className="text-[10px] text-slate-400">
              T=Total • F=Fin • R=Ruta • P=Pendientes
            </span>
          </div>

          {/* === SEGMENTO: CINTA COMPACTA DE PARTNERS CON ALERTAS === */}
          {scopeStats.alertPartners.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[10.5px] tabular-nums">
              <span className="text-[9.5px] font-black uppercase text-slate-400 shrink-0">
                Partners:
              </span>
              {scopeStats.alertPartners.slice(0, 16).map((p) => {
                const isSelected = partnerFilter === p.partner;
                return (
                  <button
                    key={p.partner}
                    type="button"
                    onClick={() => onChangePartnerFilter(isSelected ? 'TODOS' : p.partner)}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border font-bold shrink-0 transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#FF5500] text-white border-orange-300'
                        : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                    }`}
                  >
                    <span>{p.partner}</span>
                    {p.sinMov > 0 && (
                      <span className="px-1 rounded bg-rose-600 text-white text-[9px] font-black">
                        {p.sinMov}
                      </span>
                    )}
                    {p.paradas > 0 && (
                      <span className="px-1 rounded bg-amber-500 text-slate-950 text-[9px] font-black">
                        {p.paradas}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* === SEGMENTO: GRILLA ULTRA-COMPACTA DE BLOQUES SÓLIDOS DE COLOR === */}
        <div className="flex-1 overflow-y-auto p-3 bg-slate-900 space-y-3">
          {displayedCards.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2">
              {displayedCards.map(({ crew, visualState, durationLabel }) => {
                const theme = SOLID_TILE_THEME[visualState] || SOLID_TILE_THEME.EN_EJECUCION;
                const animCls = blinkEnabled ? theme.blinkClass : '';

                return (
                  <button
                    key={crew.cuadrilla}
                    type="button"
                    onClick={() => onSelectCrew(crew)}
                    style={{ backgroundColor: theme.baseBgStyle }}
                    title={`${crew.cuadrilla} (${crew.partner} • ${crew.zona})\n${crew.motivo_parada || ''}`}
                    className={`text-left rounded-xl border ${theme.borderCls} ${animCls} px-2.5 py-2 text-white transition transform hover:scale-[1.02] hover:brightness-110 cursor-pointer flex flex-col justify-between gap-1.5 min-h-[76px]`}
                  >
                    {/* Fila 1: Partner/Zona + Tiempo en el estado */}
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span className="text-[9px] font-extrabold uppercase tracking-tight text-white/85 truncate">
                        {crew.partner} • {crew.zona}
                      </span>
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-black/30 text-white text-[9.5px] font-black tabular-nums shrink-0">
                        <Clock size={9} />
                        <span>{durationLabel}</span>
                      </span>
                    </div>

                    {/* Fila 2: Nombre compacto de cuadrilla */}
                    <div className="text-[11px] font-black leading-tight text-white line-clamp-1 w-full">
                      {crew.cuadrilla}
                    </div>

                    {/* Fila 3: Etiqueta de Estado + Contadores T / F / R / P */}
                    <div className="flex items-center justify-between gap-1 pt-0.5 border-t border-white/20 w-full text-[9.5px] tabular-nums">
                      <span className="px-1.5 py-0.2 rounded bg-black/25 font-black text-[8.5px] uppercase tracking-wide shrink-0">
                        {theme.shortTag}
                      </span>

                      <div className="flex items-center gap-1 font-bold text-white/95">
                        <span>T:{crew.total}</span>
                        <span>F:{crew.finalizadas}</span>
                        {crew.en_curso > 0 && <span>R:{crew.en_curso}</span>}
                        <span
                          className={
                            crew.agendadas > 0
                              ? 'px-1 rounded bg-white text-slate-950 font-black'
                              : 'opacity-75'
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
            <div className="py-12 text-center text-xs text-slate-400 bg-slate-950/50 rounded-xl border border-slate-800">
              No hay cuadrillas en este estado o filtro seleccionado.
            </div>
          )}

          {prioritizedCards.length > visibleLimit && (
            <div className="flex items-center justify-between pt-2 border-t border-slate-800 text-xs text-slate-400">
              <span>
                Mostrando <strong className="text-white">{fmt(displayedCards.length)}</strong> de{' '}
                <strong className="text-white">{fmt(prioritizedCards.length)}</strong> cuadrillas
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 48)}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-[#FF5500] text-white font-bold text-xs transition cursor-pointer"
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