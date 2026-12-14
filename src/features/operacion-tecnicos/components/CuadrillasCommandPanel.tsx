import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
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

// === SEGMENTO: PROPIEDADES Y TEMAS POR ESTADO OPERATIVO ===
interface CuadrillasCommandPanelProps {
  isOpen: boolean;
  onClose: () => void;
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
type CardSortMode = 'URGENCIA' | 'CARGA' | 'AVANCE';

const URGENCY_RANK: Record<CrewOperationalState, number> = {
  SIN_MOVIMIENTO: 1,
  PARADA: 2,
  EN_EJECUCION: 3,
  PROGRAMADA: 4,
  SOLO_QUIEBRES: 5,
  COMPLETADA: 6,
  SIN_ASIGNAR: 7,
};

const CARD_THEME: Record<
  CrewOperationalState,
  {
    label: string;
    cardCls: string;
    accentCls: string;
    badgeCls: string;
    reasonCls: string;
    blink: boolean;
  }
> = {
  SIN_MOVIMIENTO: {
    label: 'SIN MOVIMIENTO',
    cardCls:
      'border-rose-400 ring-2 ring-rose-500/35 shadow-[0_0_18px_-4px_rgba(244,63,94,0.45)] hover:border-rose-600',
    accentCls: 'bg-rose-600 animate-pulse',
    badgeCls: 'bg-rose-600 text-white border-rose-600 animate-pulse',
    reasonCls: 'bg-rose-50 text-rose-800 border border-rose-200',
    blink: true,
  },
  PARADA: {
    label: 'PARADA EN CAMPO',
    cardCls: 'border-amber-300 hover:border-amber-500 shadow-xs',
    accentCls: 'bg-amber-500',
    badgeCls: 'bg-amber-100 text-amber-900 border-amber-300',
    reasonCls: 'bg-amber-50 text-amber-900 border border-amber-200',
    blink: false,
  },
  EN_EJECUCION: {
    label: 'EN RUTA',
    cardCls: 'border-sky-200 hover:border-sky-500 shadow-xs',
    accentCls: 'bg-sky-500',
    badgeCls: 'bg-sky-100 text-sky-800 border-sky-200',
    reasonCls: 'bg-sky-50 text-sky-800 border border-sky-100',
    blink: false,
  },
  PROGRAMADA: {
    label: 'ESPERA TRAMO',
    cardCls: 'border-indigo-200 hover:border-indigo-500 shadow-xs',
    accentCls: 'bg-indigo-500',
    badgeCls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    reasonCls: 'bg-indigo-50/70 text-indigo-800 border border-indigo-100',
    blink: false,
  },
  COMPLETADA: {
    label: 'COMPLETADA',
    cardCls: 'border-emerald-200 hover:border-emerald-500 shadow-xs',
    accentCls: 'bg-emerald-500',
    badgeCls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    reasonCls: 'bg-emerald-50 text-emerald-800 border border-emerald-100',
    blink: false,
  },
  SOLO_QUIEBRES: {
    label: 'SIN PENDIENTES',
    cardCls: 'border-slate-200 hover:border-slate-400 shadow-xs',
    accentCls: 'bg-slate-400',
    badgeCls: 'bg-slate-100 text-slate-700 border-slate-200',
    reasonCls: 'bg-slate-50 text-slate-600 border border-slate-200',
    blink: false,
  },
  SIN_ASIGNAR: {
    label: 'BOLSA SIN TÉC.',
    cardCls: 'border-violet-300 hover:border-violet-500 shadow-xs',
    accentCls: 'bg-violet-500',
    badgeCls: 'bg-violet-100 text-violet-800 border-violet-200',
    reasonCls: 'bg-violet-50 text-violet-800 border border-violet-200',
    blink: false,
  },
};

// === SEGMENTO: MODAL EMERGENTE DE CONTROL Y ACCIÓN DE CUADRILLAS ===
export function CuadrillasCommandPanel({
  isOpen,
  onClose,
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
  const [visibleLimit, setVisibleLimit] = useState<number>(24);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  // === SEGMENTO: CONTEOS EN VIVO (SIN MOVIMIENTO EXIGE PENDIENTES > 0) ===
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

  // === SEGMENTO: PRIORIZACIÓN DE CUADRILLAS PARA TARJETAS INTERACTIVAS ===
  const prioritizedCards = useMemo(() => {
    const normalizeVisualState = (c: CrewItem): CrewOperationalState => {
      if (c.estado_operativo === 'SIN_MOVIMIENTO' && Number(c.agendadas || 0) === 0) {
        return 'SOLO_QUIEBRES';
      }
      return c.estado_operativo;
    };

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

    return [...list].sort((a, b) => {
      const stA = normalizeVisualState(a);
      const stB = normalizeVisualState(b);
      if (sortMode === 'CARGA') {
        return b.total - a.total || URGENCY_RANK[stA] - URGENCY_RANK[stB];
      }
      if (sortMode === 'AVANCE') {
        return b.efectividad_pct - a.efectividad_pct || b.finalizadas - a.finalizadas;
      }
      const rankDiff = URGENCY_RANK[stA] - URGENCY_RANK[stB];
      if (rankDiff !== 0) return rankDiff;
      const idleA = Number(a.minutos_inactividad || 0);
      const idleB = Number(b.minutos_inactividad || 0);
      if (idleB !== idleA) return idleB - idleA;
      return b.agendadas - a.agendadas || b.total - a.total;
    });
  }, [filteredCrews, quickFilter, actionScope, sortMode]);

  if (!isOpen) return null;

  const displayedCards = prioritizedCards.slice(0, visibleLimit);

  const handlePillClick = (target: CrewQuickFilter, scope?: ActionViewScope) => {
    setVisibleLimit(24);
    if (scope) {
      setActionScope(scope);
      onChangeQuickFilter('TODAS');
      return;
    }
    onChangeQuickFilter(quickFilter === target ? 'TODAS' : target);
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-7xl max-h-[92vh] bg-white border border-slate-200 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* === SEGMENTO: CABECERA FIJA DEL PANEL EMERGENTE === */}
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3.5 shrink-0 bg-white">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`p-2 rounded-xl ${
                  scopeStats.sinMov > 0
                    ? 'bg-rose-100 text-rose-600 animate-pulse'
                    : 'bg-orange-50 text-[#FF5500]'
                }`}
              >
                <Siren size={18} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-black text-slate-900">
                    Panel de Control y Acción de Cuadrillas
                  </h3>
                  {scopeStats.sinMov > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-600 text-white text-[10.5px] font-extrabold animate-pulse">
                      <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                      {fmt(scopeStats.sinMov)} sin movimiento con pendientes
                    </span>
                  )}
                  {partnerFilter !== 'TODOS' && (
                    <button
                      type="button"
                      onClick={() => onChangePartnerFilter('TODOS')}
                      className="px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] border border-orange-200 text-[10.5px] font-extrabold cursor-pointer"
                    >
                      Partner: {partnerFilter} ✕
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  Semáforo interactivo en vivo • Clic en cualquier tarjeta para gestionar las boletas del técnico
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-52 focus-within:border-[#FF5500]">
                <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
                <input
                  type="text"
                  placeholder="Buscar técnico o partner..."
                  value={localSearch}
                  onChange={(e) => onChangeLocalSearch(e.target.value)}
                  className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
                />
              </div>

              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as CardSortMode)}
                className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 focus:outline-none focus:border-[#FF5500]"
              >
                <option value="URGENCIA">Orden: Urgencia operativa</option>
                <option value="CARGA">Orden: Mayor carga OT</option>
                <option value="AVANCE">Orden: Mayor efectividad</option>
              </select>

              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                <X size={14} />
                <span>Cerrar (Esc)</span>
              </button>
            </div>
          </div>

          {/* === SEGMENTO: BOTONES SEMÁFORO DE FILTRADO RÁPIDO === */}
          <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
            <button
              type="button"
              onClick={() => handlePillClick('TODAS', 'ALERTAS')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'TODAS' && actionScope === 'ALERTAS'
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Flame size={13} className="text-[#FF5500]" />
              <span>Foco Acción ({fmt(scopeStats.alertasTotal)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('SIN_MOVIMIENTO')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-extrabold border transition cursor-pointer ${
                quickFilter === 'SIN_MOVIMIENTO'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                  : scopeStats.sinMov > 0
                    ? 'bg-rose-50 text-rose-700 border-rose-300 hover:bg-rose-100 animate-pulse'
                    : 'bg-slate-50 text-slate-400 border-slate-200'
              }`}
            >
              <UserX size={13} />
              <span>Sin Mov. ({fmt(scopeStats.sinMov)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('PARADA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'PARADA'
                  ? 'bg-amber-500 text-white border-amber-500 shadow-sm'
                  : 'bg-amber-50/80 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <AlertTriangle size={13} />
              <span>Paradas ({fmt(scopeStats.paradas)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('EN_EJECUCION')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'EN_EJECUCION'
                  ? 'bg-sky-600 text-white border-sky-600 shadow-sm'
                  : 'bg-sky-50/80 text-sky-800 border-sky-200 hover:bg-sky-100'
              }`}
            >
              <Navigation size={13} />
              <span>En Ruta ({fmt(scopeStats.enRuta)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('PROGRAMADA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'PROGRAMADA'
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-indigo-50/80 text-indigo-700 border-indigo-200 hover:bg-indigo-100'
              }`}
            >
              <Timer size={13} />
              <span>Espera Tramo ({fmt(scopeStats.espera)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('COMPLETADA')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'COMPLETADA'
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                  : 'bg-emerald-50/80 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
              }`}
            >
              <CheckCircle2 size={13} />
              <span>Completas ({fmt(scopeStats.completas)})</span>
            </button>

            <button
              type="button"
              onClick={() => handlePillClick('TODAS', 'TODAS')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold border transition cursor-pointer ${
                quickFilter === 'TODAS' && actionScope === 'TODAS'
                  ? 'bg-[#FF5500] text-white border-[#FF5500] shadow-sm'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <Wrench size={13} />
              <span>Todas ({fmt(scopeStats.totalReal)})</span>
            </button>
          </div>

          {/* === SEGMENTO: CINTA RÁPIDA DE PARTNERS CON ALERTAS === */}
          {scopeStats.alertPartners.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] tabular-nums">
              <span className="text-[10px] font-extrabold uppercase text-slate-400 shrink-0 mr-1">
                Escalar Partner:
              </span>
              {scopeStats.alertPartners.slice(0, 14).map((p) => {
                const isSelected = partnerFilter === p.partner;
                return (
                  <button
                    key={p.partner}
                    type="button"
                    onClick={() => onChangePartnerFilter(isSelected ? 'TODOS' : p.partner)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border font-bold shrink-0 transition cursor-pointer ${
                      isSelected
                        ? 'bg-[#FF5500] text-white border-[#FF5500]'
                        : p.sinMov > 0
                          ? 'bg-rose-50/70 text-slate-800 border-rose-200 hover:bg-rose-100/70'
                          : 'bg-amber-50/60 text-slate-800 border-amber-200 hover:bg-amber-100/70'
                    }`}
                  >
                    <span>{p.partner}</span>
                    {p.sinMov > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-black ${
                          isSelected ? 'bg-white text-rose-700' : 'bg-rose-600 text-white'
                        }`}
                      >
                        {p.sinMov} s/m
                      </span>
                    )}
                    {p.paradas > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-extrabold ${
                          isSelected ? 'bg-white/90 text-amber-800' : 'bg-amber-200 text-amber-900'
                        }`}
                      >
                        {p.paradas} par.
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* === SEGMENTO: CUERPO SCROLLABLE CON TARJETAS INTERACTIVAS === */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-slate-50/50 space-y-4">
          {displayedCards.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
              {displayedCards.map((crew) => {
                const visualState: CrewOperationalState =
                  crew.estado_operativo === 'SIN_MOVIMIENTO' && Number(crew.agendadas || 0) === 0
                    ? 'SOLO_QUIEBRES'
                    : crew.estado_operativo;

                const theme = CARD_THEME[visualState] || CARD_THEME.EN_EJECUCION;
                const totalSafe = Math.max(1, crew.total);
                const finW = (crew.finalizadas / totalSafe) * 100;
                const curW = (crew.en_curso / totalSafe) * 100;
                const ageW = (crew.agendadas / totalSafe) * 100;
                const quiebreCount = crew.regestion + crew.canceladas;
                const quiW = (quiebreCount / totalSafe) * 100;

                const statusNote =
                  visualState === 'SOLO_QUIEBRES' && Number(crew.agendadas || 0) === 0
                    ? `Sin pendientes por gestionar (${quiebreCount} regest./cancel.)`
                    : crew.motivo_parada ||
                      (visualState === 'EN_EJECUCION'
                        ? `Atendiendo ${crew.en_curso} OT en ruta (${crew.agendadas} pendientes)`
                        : visualState === 'COMPLETADA'
                          ? `Jornada completada (${crew.finalizadas}/${crew.total} finalizadas)`
                          : `${crew.total} OTs asignadas`);

                return (
                  <div
                    key={crew.cuadrilla}
                    onClick={() => onSelectCrew(crew)}
                    className={`relative overflow-hidden rounded-2xl border bg-white p-3.5 transition cursor-pointer flex flex-col justify-between gap-2.5 hover:-translate-y-0.5 ${theme.cardCls}`}
                  >
                    <div className={`absolute inset-y-0 left-0 w-1.5 ${theme.accentCls}`} />

                    <div className="pl-2 space-y-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wide text-slate-500 truncate">
                          {crew.partner} • {crew.zona}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-extrabold border shrink-0 ${theme.badgeCls}`}
                        >
                          {theme.blink && (
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                          )}
                          <span>{theme.label}</span>
                        </span>
                      </div>

                      <div
                        className="text-xs font-extrabold text-slate-900 leading-snug line-clamp-2"
                        title={crew.cuadrilla}
                      >
                        {crew.cuadrilla}
                      </div>

                      <div
                        className={`px-2.5 py-1.5 rounded-xl text-[10.5px] font-bold leading-tight ${theme.reasonCls}`}
                      >
                        {statusNote}
                      </div>
                    </div>

                    <div className="pl-2 space-y-2 pt-1">
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden flex">
                        {finW > 0 && (
                          <div
                            className="bg-emerald-500 h-full"
                            style={{ width: `${finW}%` }}
                            title={`Finalizadas: ${crew.finalizadas}`}
                          />
                        )}
                        {curW > 0 && (
                          <div
                            className="bg-sky-500 h-full"
                            style={{ width: `${curW}%` }}
                            title={`En ruta: ${crew.en_curso}`}
                          />
                        )}
                        {ageW > 0 && (
                          <div
                            className="bg-indigo-400 h-full"
                            style={{ width: `${ageW}%` }}
                            title={`Pendientes: ${crew.agendadas}`}
                          />
                        )}
                        {quiW > 0 && (
                          <div
                            className="bg-rose-400 h-full"
                            style={{ width: `${quiW}%` }}
                            title={`Regestión / Canceladas: ${quiebreCount}`}
                          />
                        )}
                      </div>

                      <div className="grid grid-cols-4 gap-1 text-center text-[10px] tabular-nums">
                        <div className="bg-slate-50 rounded-lg py-1 border border-slate-100">
                          <div className="text-slate-400 font-semibold">Total</div>
                          <div className="font-black text-slate-900">{crew.total}</div>
                        </div>
                        <div className="bg-emerald-50/60 rounded-lg py-1 border border-emerald-100">
                          <div className="text-emerald-700 font-semibold">Fin.</div>
                          <div className="font-black text-emerald-800">{crew.finalizadas}</div>
                        </div>
                        <div className="bg-sky-50/60 rounded-lg py-1 border border-sky-100">
                          <div className="text-sky-700 font-semibold">Ruta</div>
                          <div className="font-black text-sky-800">{crew.en_curso}</div>
                        </div>
                        <div className="bg-indigo-50/60 rounded-lg py-1 border border-indigo-100">
                          <div className="text-indigo-700 font-semibold">Pend.</div>
                          <div className="font-black text-indigo-800">{crew.agendadas}</div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-[10.5px] text-slate-500 tabular-nums">
                        <span>
                          Efect.: <strong className="text-[#FF5500]">{crew.efectividad_pct}%</strong>
                          {quiebreCount > 0 && (
                            <span className="ml-1.5 text-rose-600 font-bold">
                              • {quiebreCount} quieb.
                            </span>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock size={11} />
                          {crew.primer_inicio_hm || '--:--'} / {crew.ultima_actividad_hm || '--:--'}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-400 bg-white rounded-2xl border border-slate-100">
              No hay cuadrillas con alertas o pendientes para el filtro seleccionado.
            </div>
          )}

          {prioritizedCards.length > visibleLimit && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
              <span>
                Mostrando <strong>{fmt(displayedCards.length)}</strong> de{' '}
                <strong>{fmt(prioritizedCards.length)}</strong> cuadrillas
              </span>
              <button
                type="button"
                onClick={() => setVisibleLimit((prev) => prev + 24)}
                className="px-3.5 py-1.5 rounded-xl bg-white hover:bg-[#FFF0E5] border border-slate-200 text-slate-700 hover:text-[#FF5500] font-bold text-xs transition cursor-pointer"
              >
                Ver más cuadrillas (+24)
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}