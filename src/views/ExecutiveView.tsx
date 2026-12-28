import React, { useMemo, useState } from 'react';
import {
  Filter, ClipboardList, Send, CheckCheck, MapPin,
  TrendingUp, Settings, Laptop, Crown, Gem, Award,
  AlertTriangle, Target, LifeBuoy, LogIn, Link2, Smartphone, UserCheck, BarChart3
} from 'lucide-react';
import { CalculatedMetrics, EvolutionPoint, PartnerRankItem } from '../types/dashboard';
import { ExpandableCard } from '../components/ExpandableCard';

interface ExecutiveViewProps {
  calc: CalculatedMetrics;
  evolution: EvolutionPoint[];
  partners: PartnerRankItem[];
}

interface ChartPointItem {
  x: number;
  fecha: string;
  tot: number;
  env: number;
  lei: number;
  trk: number;
  yWhs: number;
  yLec: number;
  yTrkLei: number;
  yTrk: number;
  vWhs: string;
  vLec: string;
  vTrkLei: string;
  vTrk: string;
}

export function ExecutiveView({ calc, evolution, partners }: ExecutiveViewProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const chartPolylines = useMemo(() => {
    if (!evolution || evolution.length === 0) {
      return {
        whs: '20,130 380,130',
        lectura: '20,130 380,130',
        tracking: '20,130 380,130',
        trackingLeidos: '20,130 380,130',
        points: [] as ChartPointItem[],
      };
    }

    const maxIdx = Math.max(1, evolution.length - 1);
    const toY = (pctVal: number) => {
      const clamped = Math.max(0, Math.min(100, pctVal));
      return Math.round(130 - (clamped / 100) * 115);
    };
    const fmtPct = (n: number) => `${n.toFixed(1).replace('.', ',')}%`;

    const whsPts: string[] = [];
    const lecPts: string[] = [];
    const trkPts: string[] = [];
    const trkLeiPts: string[] = [];

    const points: ChartPointItem[] = evolution.map((pt, idx) => {
      const x = evolution.length === 1 ? 200 : Math.round(22 + (idx / maxIdx) * 356);
      const tot = Number(pt.total || 0);
      const env = Number(pt.enviados || 0);
      const lei = Number(pt.leidos || 0);
      const trk = Number(pt.tracking || 0);

      const pWhs = tot > 0 ? (env / tot) * 100 : 0;
      const pLec = env > 0 ? (lei / env) * 100 : 0;
      const pTrk = env > 0 ? (trk / env) * 100 : 0;
      const pTrkLei = lei > 0 ? (trk / lei) * 100 : 0;

      const yWhs = toY(pWhs);
      const yLec = toY(pLec);
      const yTrk = toY(pTrk);
      const yTrkLei = toY(pTrkLei);

      whsPts.push(`${x},${yWhs}`);
      lecPts.push(`${x},${yLec}`);
      trkPts.push(`${x},${yTrk}`);
      trkLeiPts.push(`${x},${yTrkLei}`);

      return {
        x,
        fecha: pt.fecha,
        tot,
        env,
        lei,
        trk,
        yWhs,
        yLec,
        yTrk,
        yTrkLei,
        vWhs: fmtPct(pWhs),
        vLec: fmtPct(pLec),
        vTrk: fmtPct(pTrk),
        vTrkLei: fmtPct(pTrkLei),
      };
    });

    return {
      whs: whsPts.join(' '),
      lectura: lecPts.join(' '),
      tracking: trkPts.join(' '),
      trackingLeidos: trkLeiPts.join(' '),
      points,
    };
  }, [evolution]);

  return (
    <div className="space-y-6">
      {/* FILA 1: EMBUDO + GRÁFICO + EFICIENCIA */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* 1. Embudo de Interacción */}
        <ExpandableCard className="lg:col-span-4 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          <div className="border-b border-slate-100 pb-3 mb-4 pr-8">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                <Filter size={15} />
              </div>
              <h3 className="font-bold text-sm text-slate-900">Embudo de Interacción</h3>
            </div>
          </div>

          <div className="space-y-3 my-auto py-2 max-w-4xl mx-auto w-full">
            {/* Paso 1: Órdenes */}
            <div className="flex items-center gap-3">
              <div className="relative flex-1 h-12 flex items-center justify-center">
                <div
                  className="absolute inset-0 bg-gradient-to-r from-blue-600 via-blue-500 to-sky-500 rounded-xl shadow-xs"
                  style={{ clipPath: 'polygon(0% 0%, 100% 0%, 93% 100%, 7% 100%)' }}
                />
                <div className="relative z-10 grid grid-cols-[30px_68px] items-center justify-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center text-white shrink-0">
                    <ClipboardList size={15} />
                  </div>
                  <div className="flex flex-col items-center justify-center text-center leading-none">
                    <div className="font-extrabold text-base text-white tracking-tight tabular-nums">{calc.ordenes}</div>
                    <div className="text-[11px] font-medium text-blue-50 mt-0.5">Órdenes</div>
                  </div>
                </div>
              </div>
              <div className="w-24 text-right shrink-0">
                <div className="font-extrabold text-sm text-slate-900 tabular-nums">100%</div>
                <div className="text-[10px] text-slate-400">Total base</div>
              </div>
            </div>

            {/* Paso 2: Mensajes enviados */}
            <div className="flex items-center gap-3">
              <div className="relative flex-1 h-12 flex items-center justify-center">
                <div
                  className="absolute inset-0 bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-500 rounded-xl shadow-xs"
                  style={{ clipPath: 'polygon(7% 0%, 93% 0%, 86% 100%, 14% 100%)' }}
                />
                <div className="relative z-10 grid grid-cols-[30px_68px] items-center justify-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center text-white shrink-0">
                    <Send size={14} />
                  </div>
                  <div className="flex flex-col items-center justify-center text-center leading-none">
                    <div className="font-extrabold text-base text-white tracking-tight tabular-nums">{calc.whsEnviados}</div>
                    <div className="text-[11px] font-medium text-emerald-50 mt-0.5">Enviados</div>
                  </div>
                </div>
              </div>
              <div className="w-24 text-right shrink-0">
                <div className="font-extrabold text-sm text-emerald-600 tabular-nums">{calc.whsPct}%</div>
                <div className="text-[10px] text-slate-400">del total</div>
              </div>
            </div>

            {/* Paso 3: Mensajes leídos */}
            <div className="flex items-center gap-3">
              <div className="relative flex-1 h-12 flex items-center justify-center">
                <div
                  className="absolute inset-0 bg-gradient-to-r from-cyan-600 via-sky-500 to-blue-500 rounded-xl shadow-xs"
                  style={{ clipPath: 'polygon(14% 0%, 86% 0%, 79% 100%, 21% 100%)' }}
                />
                <div className="relative z-10 grid grid-cols-[30px_68px] items-center justify-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center text-white shrink-0">
                    <CheckCheck size={15} />
                  </div>
                  <div className="flex flex-col items-center justify-center text-center leading-none">
                    <div className="font-extrabold text-base text-white tracking-tight tabular-nums">{calc.leidos}</div>
                    <div className="text-[11px] font-medium text-cyan-50 mt-0.5">Leídos</div>
                  </div>
                </div>
              </div>
              <div className="w-24 text-right shrink-0">
                <div className="font-extrabold text-sm text-sky-600 tabular-nums">{calc.readPct}%</div>
                <div className="text-[10px] text-slate-400">del enviado</div>
              </div>
            </div>

            {/* Paso 4: Ingreso a tracking */}
            <div className="flex items-center gap-3">
              <div className="relative flex-1 h-12 flex items-center justify-center">
                <div
                  className="absolute inset-0 bg-gradient-to-r from-amber-500 via-orange-500 to-[#FF5500] rounded-xl shadow-xs"
                  style={{ clipPath: 'polygon(21% 0%, 79% 0%, 72% 100%, 28% 100%)' }}
                />
                <div className="relative z-10 grid grid-cols-[30px_68px] items-center justify-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center text-white shrink-0">
                    <MapPin size={15} />
                  </div>
                  <div className="flex flex-col items-center justify-center text-center leading-none">
                    <div className="font-extrabold text-base text-white tracking-tight tabular-nums">{calc.tracking}</div>
                    <div className="text-[11px] font-medium text-amber-50 mt-0.5">Ingreso</div>
                  </div>
                </div>
              </div>
              <div className="w-24 flex flex-col items-end justify-center gap-1 shrink-0">
                <div className="flex items-center gap-1">
                  <span className="font-bold text-xs text-amber-700 tabular-nums">{calc.trackPct}%</span>
                  <span className="text-[9px] text-slate-400">s/env.</span>
                </div>
                <div className="flex items-center gap-1">
                  <span className="font-bold text-xs text-[#FF5500] tabular-nums">{calc.trackOverReadPct}%</span>
                  <span className="text-[9px] text-slate-400">s/leído</span>
                </div>
              </div>
            </div>
          </div>
        </ExpandableCard>

        {/* 2. Gráfico de Evolución de Indicadores (Con lienzo panorámico embebido) */}
        <ExpandableCard className="lg:col-span-5 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          {(isExpanded) => {
            const svgW = isExpanded ? 960 : 400;
            const padX = isExpanded ? 36 : 22;
            const usableW = svgW - padX * 2;
            const totalPts = chartPolylines.points.length;
            const maxIdx = Math.max(1, totalPts - 1);

            const scaledPoints = chartPolylines.points.map((pt, idx) => ({
              ...pt,
              x: totalPts === 1 ? Math.round(svgW / 2) : Math.round(padX + (idx / maxIdx) * usableW),
            }));

            const polyWhs = scaledPoints.map((p) => `${p.x},${p.yWhs}`).join(' ');
            const polyLec = scaledPoints.map((p) => `${p.x},${p.yLec}`).join(' ');
            const polyTrkLei = scaledPoints.map((p) => `${p.x},${p.yTrkLei}`).join(' ');
            const polyTrk = scaledPoints.map((p) => `${p.x},${p.yTrk}`).join(' ');

            const maxLabels = isExpanded ? 16 : 6;
            const step = Math.max(1, Math.ceil(totalPts / maxLabels));
            const isDense = isExpanded ? totalPts > 35 : totalPts > 16;

            return (
              <div className="flex flex-col justify-between h-full">
                <div className={`flex items-center justify-between border-b border-slate-100 pb-3 mb-3 ${isExpanded ? 'pr-44' : 'pr-8'}`}>
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                      <TrendingUp size={15} />
                    </div>
                    <h3 className="font-bold text-sm text-slate-900">Evolución de Indicadores Clave</h3>
                  </div>
                  <span className="text-[11px] font-medium text-slate-500">
                    Diario (Últimos {totalPts || 7} días)
                  </span>
                </div>

                <div className="relative flex items-center gap-2 h-48 my-auto">
                  {hoverIdx !== null && scaledPoints[hoverIdx] && (() => {
                    const activePt = scaledPoints[hoverIdx];
                    const isRightHalf = activePt.x > svgW / 2;
                    return (
                      <div
                        className={`pointer-events-none absolute top-1 z-30 bg-slate-900/95 text-white rounded-xl px-3.5 py-2.5 shadow-xl border border-slate-700/80 text-xs space-y-1 backdrop-blur-xs transition-all ${
                          isRightHalf ? 'left-10' : 'right-4'
                        }`}
                      >
                        <div className="font-extrabold text-amber-300 border-b border-white/10 pb-1 flex items-center justify-between gap-4">
                          <span>Fecha: {activePt.fecha}</span>
                          <span className="text-slate-300 font-mono">{activePt.tot} OTs</span>
                        </div>
                        <div className="grid grid-cols-2 gap-x-4 gap-y-1 tabular-nums">
                          <span className="text-emerald-400 font-bold">● Envío: {activePt.vWhs}</span>
                          <span className="text-sky-400 font-bold">● Lectura: {activePt.vLec}</span>
                          <span className="text-amber-400 font-bold">● Trk s/Lei: {activePt.vTrkLei}</span>
                          <span className="text-[#FF5500] font-bold">● Trk s/Env: {activePt.vTrk}</span>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="flex flex-col justify-between h-full py-4 text-[10px] text-slate-400 pr-1 text-right self-stretch">
                    <span>100%</span><span>80%</span><span>60%</span><span>40%</span><span>20%</span><span>0%</span>
                  </div>

                  <div
                    className="flex-1 h-full flex items-center"
                    onMouseLeave={() => setHoverIdx(null)}
                  >
                    <svg viewBox={`0 0 ${svgW} 152`} className="w-full h-44 overflow-visible select-none">
                      {[15, 38, 61, 84, 107, 130].map((y, idx) => (
                        <line key={idx} x1="10" y1={y} x2={svgW - 10} y2={y} stroke="#F1F5F9" strokeDasharray="3 3" />
                      ))}

                      {scaledPoints.map((pt, idx) => {
                        const isHovered = hoverIdx === idx;
                        const isStepTick = idx % step === 0 || idx === totalPts - 1;
                        if (!isStepTick && !isHovered) return null;
                        return (
                          <line
                            key={`v-${idx}`}
                            x1={pt.x}
                            y1="15"
                            x2={pt.x}
                            y2="130"
                            stroke={isHovered ? '#94A3B8' : '#F1F5F9'}
                            strokeWidth={isHovered ? '1.2' : '0.8'}
                            strokeDasharray={isHovered ? '3 2' : '2 2'}
                          />
                        );
                      })}

                      <polyline fill="none" stroke="#10B981" strokeWidth={isDense ? '2' : '2.4'} points={polyWhs} />
                      <polyline fill="none" stroke="#0284C7" strokeWidth={isDense ? '2' : '2.4'} points={polyLec} />
                      <polyline fill="none" stroke="#EAB308" strokeWidth={isDense ? '1.8' : '2'} strokeDasharray="4 3" points={polyTrkLei} />
                      <polyline fill="none" stroke="#FF5500" strokeWidth={isDense ? '2' : '2.4'} points={polyTrk} />

                      {scaledPoints.map((pt, idx) => {
                        const isHovered = hoverIdx === idx;
                        const farEnoughFromEnd = totalPts - 1 - idx >= Math.max(1, Math.floor(step / 2));
                        const isStepMatch =
                          idx === 0 ||
                          idx === totalPts - 1 ||
                          (idx % step === 0 && farEnoughFromEnd);

                        const showDate = isStepMatch || isHovered;
                        const showValueLabel = isHovered || (hoverIdx === null && isStepMatch);
                        const dotRadius = isHovered ? 4.2 : isDense ? 2.2 : 3.2;

                        const closeToBlue = Math.abs(pt.yTrkLei - pt.yLec) < 14;
                        const closeToOrange = Math.abs(pt.yTrk - pt.yTrkLei) < 14;

                        const yLabelLec = closeToBlue && pt.yLec <= pt.yTrkLei ? pt.yLec - 8 : pt.yLec - 6;
                        const yLabelTrkLei =
                          closeToBlue && !closeToOrange ? pt.yTrkLei + 11 : pt.yTrkLei - 6;
                        const yLabelTrk =
                          yLabelTrkLei > pt.yTrkLei && Math.abs(pt.yTrk - yLabelTrkLei) < 10
                            ? pt.yTrk + 14
                            : pt.yTrk + 12;

                        const labelHalo: React.CSSProperties = {
                          paintOrder: 'stroke',
                          stroke: '#FFFFFF',
                          strokeWidth: '3px',
                          strokeLinecap: 'round',
                          strokeLinejoin: 'round',
                        };

                        const hitWidth = Math.max(6, Math.floor(usableW / Math.max(1, totalPts)));
                        const fontSizeVal = isExpanded ? '7.5' : '8.2';

                        return (
                          <g
                            key={idx}
                            onMouseEnter={() => setHoverIdx(idx)}
                            className="cursor-pointer"
                          >
                            <rect
                              x={pt.x - hitWidth / 2}
                              y={10}
                              width={hitWidth}
                              height={138}
                              fill="transparent"
                            />

                            {showDate && (
                              <text
                                x={pt.x}
                                y={146}
                                textAnchor="middle"
                                fill={isHovered ? '#0F172A' : '#64748B'}
                                fontSize={isExpanded ? '8' : '9'}
                                fontWeight={isHovered ? '800' : '600'}
                                style={labelHalo}
                              >
                                {pt.fecha}
                              </text>
                            )}

                            <circle cx={pt.x} cy={pt.yWhs} r={dotRadius} fill="#10B981" stroke="#FFFFFF" strokeWidth="1.2" />
                            <circle cx={pt.x} cy={pt.yLec} r={dotRadius} fill="#0284C7" stroke="#FFFFFF" strokeWidth="1.2" />
                            <circle cx={pt.x} cy={pt.yTrkLei} r={dotRadius} fill="#EAB308" stroke="#FFFFFF" strokeWidth="1.2" />
                            <circle cx={pt.x} cy={pt.yTrk} r={dotRadius} fill="#FF5500" stroke="#FFFFFF" strokeWidth="1.2" />

                            {showValueLabel && (
                              <>
                                <text x={pt.x} y={pt.yWhs - 6} textAnchor="middle" fill="#047857" fontSize={fontSizeVal} fontWeight="700" style={labelHalo}>
                                  {pt.vWhs}
                                </text>
                                <text x={pt.x} y={yLabelLec} textAnchor="middle" fill="#0369A1" fontSize={fontSizeVal} fontWeight="700" style={labelHalo}>
                                  {pt.vLec}
                                </text>
                                <text x={pt.x} y={yLabelTrkLei} textAnchor="middle" fill="#B45309" fontSize={fontSizeVal} fontWeight="700" style={labelHalo}>
                                  {pt.vTrkLei}
                                </text>
                                <text x={pt.x} y={yLabelTrk} textAnchor="middle" fill="#C2410C" fontSize={fontSizeVal} fontWeight="700" style={labelHalo}>
                                  {pt.vTrk}
                                </text>
                              </>
                            )}
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 text-xs pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-1.5 font-medium text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span><span>Envío WHS</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-600"></span><span>Lectura</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span><span>Tracking (% s/Leído)</span>
                  </div>
                  <div className="flex items-center gap-1.5 font-medium text-slate-600">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#FF5500]"></span><span>Tracking (% s/Env.)</span>
                  </div>
                </div>
              </div>
            );
          }}
        </ExpandableCard>

        {/* 3. Eficiencia Operativa */}
        <ExpandableCard className="lg:col-span-3 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between space-y-2.5 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 pr-8">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                <Settings size={15} />
              </div>
              <h3 className="font-bold text-sm text-slate-900">Eficiencia Operativa</h3>
            </div>
          </div>

          <div className="bg-rose-50/70 border border-rose-100 rounded-xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-rose-100 text-rose-600">
                <LifeBuoy size={16} />
              </div>
              <div>
                <div className="text-[11px] font-bold text-slate-700">SOS (Botón Soporte)</div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                    {calc.sosCount ?? '0'}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 tabular-nums">
                    {calc.sosOverEnvPct ?? '0,0'}% s/env
                  </span>
                </div>
              </div>
            </div>
            <div className="border-l border-rose-200 pl-3 text-right shrink-0">
              <div className="text-sm font-extrabold text-rose-700 tabular-nums">
                {calc.sosOverTrackPct ?? '0,0'}%
              </div>
              <div className="text-[10px] text-slate-500">s/tracking</div>
            </div>
          </div>

          <div className="bg-sky-50/60 border border-sky-100 rounded-xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-sky-100 text-sky-700">
                <Laptop size={16} />
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-600">Autogestión en Tracking</div>
                <div className="flex items-baseline gap-2 mt-0.5">
                  <span className="text-xl font-extrabold text-slate-900 tabular-nums">
                    {calc.autogestionCount ?? calc.tracking ?? '0'}
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 tabular-nums">
                    {calc.autogestionPct ?? '100,0'}%
                  </span>
                </div>
              </div>
            </div>
            <div className="border-l border-sky-200 pl-3 text-right shrink-0">
              <div className="text-sm font-extrabold text-sky-800 tabular-nums">{calc.tracking}</div>
              <div className="text-[10px] text-slate-500">tracking total</div>
            </div>
          </div>

          <div className="bg-emerald-50/60 border border-emerald-100 rounded-xl p-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-700">
                <Settings size={14} />
              </div>
              <div className="text-[11px] font-medium text-slate-600">Sin envío WhatsApp</div>
            </div>
            <div className="flex items-center gap-1.5 tabular-nums">
              <span className="text-sm font-extrabold text-slate-900">{calc.noEnviado}</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                {calc.noEnviadoPct}%
              </span>
            </div>
          </div>
        </ExpandableCard>
      </div>

      {/* FILA 2: ESTADO DE MENSAJES WHATSAPP + ADOPCIÓN POR SEGMENTO */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-6">
        <ExpandableCard className="lg:col-span-6 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 overflow-hidden">
          {(() => {
            // === SEGMENTO: DONA DINÁMICA PROPORCIONAL SOBRE UNIVERSO DE MENSAJES ===
            const toInt = (v?: string) => Number(String(v || '0').replace(/[^0-9]/g, '')) || 0;
            const nRead = toInt(calc.leidos);
            const nSent = toInt(calc.sent);
            const nDeliv = toInt(calc.delivered);
            const nNoEnv = toInt(calc.noEnviado);
            const nFail = toInt(calc.failed);
            const sumAll = nRead + nSent + nDeliv + nNoEnv + nFail;

            const slices = [
              { label: 'Leído', count: calc.leidos, raw: nRead, stroke: '#10B981', dot: 'bg-emerald-500' },
              { label: 'Enviado', count: calc.sent, raw: nSent, stroke: '#0284C7', dot: 'bg-sky-600' },
              { label: 'Entregado', count: calc.delivered, raw: nDeliv, stroke: '#38BDF8', dot: 'bg-sky-400' },
              { label: 'No enviado', count: calc.noEnviado, raw: nNoEnv, stroke: '#94A3B8', dot: 'bg-slate-400' },
              { label: 'Fallido', count: calc.failed, raw: nFail, stroke: '#EF4444', dot: 'bg-rose-500' },
            ];

            let accOffset = 0;
            const arcs = slices.map((s) => {
              const pctNum = sumAll > 0 ? (s.raw / sumAll) * 100 : 0;
              const offset = accOffset;
              accOffset += pctNum;
              return {
                ...s,
                pctNum,
                offset,
                pctFmt: `${pctNum.toFixed(1).replace('.', ',')}%`,
              };
            });

            return (
              <>
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-4 pr-8">
                  <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                    <Send size={15} />
                  </div>
                  <h3 className="font-bold text-sm text-slate-900">Estado de Mensajes WhatsApp</h3>
                </div>
                <div className="flex items-center gap-6 my-auto">
                  <div className="relative w-32 h-32 flex items-center justify-center shrink-0">
                    <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                      <circle cx="18" cy="18" r="14" fill="none" stroke="#F1F5F9" strokeWidth="4.5" />
                      {arcs.map((a) =>
                        a.pctNum > 0 ? (
                          <circle
                            key={a.label}
                            cx="18"
                            cy="18"
                            r="14"
                            fill="none"
                            pathLength={100}
                            stroke={a.stroke}
                            strokeWidth="4.5"
                            strokeDasharray={`${a.pctNum} ${Math.max(0, 100 - a.pctNum)}`}
                            strokeDashoffset={-a.offset}
                          />
                        ) : null
                      )}
                    </svg>
                    <div className="absolute text-center leading-tight">
                      <div className="font-extrabold text-base text-slate-900 tabular-nums">{calc.ordenes}</div>
                      <div className="text-[10px] text-slate-400">Órdenes</div>
                    </div>
                  </div>
                  <div className="flex-1 space-y-2 text-xs tabular-nums">
                    {arcs.map((a) => (
                      <StatusRow
                        key={a.label}
                        color={a.dot}
                        label={a.label}
                        count={a.count}
                        pct={a.pctFmt}
                      />
                    ))}
                  </div>
                </div>
              </>
            );
          })()}
        </ExpandableCard>

        <ExpandableCard className="lg:col-span-6 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 pr-8">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                <MapPin size={15} />
              </div>
              <h3 className="font-bold text-sm text-slate-900">Adopción por Segmento</h3>
            </div>
          </div>

          <div className="space-y-4 my-auto py-2">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-lg bg-amber-50 text-amber-600">
                    <Crown size={15} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900">Alto Valor</div>
                    <div className="text-[10px] text-slate-500">{calc.avTotalFmt} casos</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-xs text-amber-700">{calc.avPct}%</div>
                  <div className="text-[10px] text-slate-400">{calc.avTrackingFmt} ing. / {calc.avEnviadosFmt} env.</div>
                </div>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-amber-400 to-amber-500 rounded-full transition-all duration-500"
                  style={{ width: `${calc.avBarWidth}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <div className="p-1 rounded-lg bg-orange-50 text-[#FF5500]">
                    <Gem size={15} />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900">Preferente</div>
                    <div className="text-[10px] text-slate-500">{calc.prefTotalFmt} casos</div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-extrabold text-xs text-[#FF5500]">{calc.prefPct}%</div>
                  <div className="text-[10px] text-slate-400">{calc.prefTrackingFmt} ing. / {calc.prefEnviadosFmt} env.</div>
                </div>
              </div>
              <div className="w-full h-3 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-orange-400 to-[#FF5500] rounded-full transition-all duration-500"
                  style={{ width: `${calc.prefBarWidth}%` }}
                />
              </div>
            </div>
          </div>
        </ExpandableCard>
      </div>

      {/* === SEGMENTO: COMPARATIVA DE CANALES (PRIMER INGRESO VS INGRESOS TOTALES) === */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-6">
        <ExpandableCard className="lg:col-span-6 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          {(() => {
            const rawSeg = calc.origenSeguimientoRaw ?? 0;
            const rawApp = calc.origenAppRaw ?? 0;
            const rawInv = calc.origenInvitadoRaw ?? 0;
            const rawTot = rawSeg + rawApp + rawInv;

            const pctNum = (n: number) => (rawTot > 0 ? (n / rawTot) * 100 : 0);
            const channels = [
              {
                key: 'seguimiento',
                label: 'Link Seguimiento',
                count: calc.origenSeguimiento ?? '0',
                pct: `${calc.origenSeguimientoPct ?? '0,0'}%`,
                width: pctNum(rawSeg),
                icon: <Link2 size={14} />,
                iconBox: 'bg-orange-50 text-[#FF5500]',
                bar: 'bg-[#FF5500]',
                badge: 'bg-orange-50 text-[#FF5500]',
              },
              {
                key: 'app',
                label: 'App MiWIN',
                count: calc.origenApp ?? '0',
                pct: `${calc.origenAppPct ?? '0,0'}%`,
                width: pctNum(rawApp),
                icon: <Smartphone size={14} />,
                iconBox: 'bg-sky-50 text-sky-600',
                bar: 'bg-sky-600',
                badge: 'bg-sky-50 text-sky-700',
              },
              {
                key: 'invitado',
                label: 'Modo Invitado',
                count: calc.origenInvitado ?? '0',
                pct: `${calc.origenInvitadoPct ?? '0,0'}%`,
                width: pctNum(rawInv),
                icon: <UserCheck size={14} />,
                iconBox: 'bg-violet-50 text-violet-600',
                bar: 'bg-violet-600',
                badge: 'bg-violet-50 text-violet-700',
              },
            ];

            return (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 pr-8">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                      <LogIn size={15} />
                    </div>
                    <h3 className="font-bold text-sm text-slate-900">Primer Ingreso por Canal</h3>
                  </div>
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {calc.tracking} efectivos
                  </span>
                </div>

                <div className="space-y-3 my-auto py-2 tabular-nums">
                  <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
                    {channels.map((ch) =>
                      ch.width > 0 ? (
                        <div
                          key={ch.key}
                          className={`h-full ${ch.bar} transition-all duration-500`}
                          style={{ width: `${ch.width}%` }}
                          title={`${ch.label}: ${ch.count} (${ch.pct})`}
                        />
                      ) : null
                    )}
                  </div>

                  <div className="space-y-2.5 pt-0.5">
                    {channels.map((ch) => (
                      <div key={ch.key} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2.5">
                          <div className={`p-1.5 rounded-lg ${ch.iconBox}`}>{ch.icon}</div>
                          <span className="font-semibold text-slate-800">{ch.label}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-slate-900">{ch.count}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold w-14 text-center ${ch.badge}`}>
                            {ch.pct}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}
        </ExpandableCard>

        <ExpandableCard className="lg:col-span-6 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          {(() => {
            const reachSeg = calc.alcanceSeguimientoRaw ?? calc.origenSeguimientoRaw ?? 0;
            const reachApp = calc.alcanceAppRaw ?? calc.origenAppRaw ?? 0;
            const reachInv = calc.alcanceInvitadoRaw ?? calc.origenInvitadoRaw ?? 0;

            const firstSeg = calc.origenSeguimientoRaw ?? 0;
            const firstApp = calc.origenAppRaw ?? 0;
            const firstInv = calc.origenInvitadoRaw ?? 0;

            const maxReach = Math.max(1, reachSeg, reachApp, reachInv);
            const multicanalRaw = calc.ordenesMulticanalRaw ?? 0;

            const bars = [
              {
                key: 'seguimiento',
                label: 'Link Seguimiento',
                count: calc.alcanceSeguimiento ?? calc.origenSeguimiento ?? '0',
                pct: `${calc.alcanceSeguimientoPct ?? calc.origenSeguimientoPct ?? '0,0'}%`,
                raw: reachSeg,
                extra: Math.max(0, reachSeg - firstSeg),
                heightPct: reachSeg > 0 ? Math.max(12, Math.round((reachSeg / maxReach) * 100)) : 0,
                icon: <Link2 size={13} />,
                iconBox: 'bg-orange-50 text-[#FF5500]',
                fill: 'bg-gradient-to-t from-[#FF5500] to-amber-400',
                pctColor: 'text-[#FF5500]',
              },
              {
                key: 'app',
                label: 'App MiWIN',
                count: calc.alcanceApp ?? calc.origenApp ?? '0',
                pct: `${calc.alcanceAppPct ?? calc.origenAppPct ?? '0,0'}%`,
                raw: reachApp,
                extra: Math.max(0, reachApp - firstApp),
                heightPct: reachApp > 0 ? Math.max(12, Math.round((reachApp / maxReach) * 100)) : 0,
                icon: <Smartphone size={13} />,
                iconBox: 'bg-sky-50 text-sky-600',
                fill: 'bg-gradient-to-t from-sky-600 to-cyan-400',
                pctColor: 'text-sky-700',
              },
              {
                key: 'invitado',
                label: 'Modo Invitado',
                count: calc.alcanceInvitado ?? calc.origenInvitado ?? '0',
                pct: `${calc.alcanceInvitadoPct ?? calc.origenInvitadoPct ?? '0,0'}%`,
                raw: reachInv,
                extra: Math.max(0, reachInv - firstInv),
                heightPct: reachInv > 0 ? Math.max(12, Math.round((reachInv / maxReach) * 100)) : 0,
                icon: <UserCheck size={13} />,
                iconBox: 'bg-violet-50 text-violet-600',
                fill: 'bg-gradient-to-t from-violet-600 to-purple-400',
                pctColor: 'text-violet-700',
              },
            ];

            return (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 pr-8">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                      <BarChart3 size={15} />
                    </div>
                    <h3 className="font-bold text-sm text-slate-900">Ingresos Totales por Canal</h3>
                  </div>
                  {multicanalRaw > 0 ? (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10.5px] font-bold tabular-nums">
                      {calc.ordenesMulticanal} multicanal
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                      s/ingreso efectivo
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-3 sm:gap-5 pt-3 pb-1 my-auto tabular-nums">
                  {bars.map((b) => (
                    <div key={b.key} className="flex flex-col items-center text-center">
                      <div className="leading-tight mb-2">
                        <div className="text-sm font-extrabold text-slate-900">{b.count}</div>
                        <div className={`text-[10.5px] font-bold ${b.pctColor}`}>{b.pct}</div>
                      </div>

                      <div className="w-full max-w-[68px] h-20 bg-slate-100/90 rounded-xl p-1 flex items-end overflow-hidden">
                        {b.heightPct > 0 && (
                          <div
                            className={`w-full rounded-lg ${b.fill} transition-all duration-500`}
                            style={{ height: `${b.heightPct}%` }}
                            title={`${b.label}: ${b.count} (${b.pct})`}
                          />
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-center gap-1.5">
                        <span className={`p-1 rounded-md ${b.iconBox}`}>{b.icon}</span>
                        <span className="text-[11px] font-semibold text-slate-700 leading-tight">
                          {b.label}
                        </span>
                      </div>

                      <div className="mt-0.5 text-[10px] font-medium text-slate-400">
                        {b.extra > 0 ? `+${b.extra.toLocaleString('es-PE')} post-1er` : '0 post-1er'}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            );
          })()}
        </ExpandableCard>
      </div>

      {/* === SEGMENTO: BRECHAS OPERATIVAS, METAS Y RANKING CSAT === */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <ExpandableCard className="lg:col-span-4 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 overflow-hidden">
          {(() => {
            const toPctNum = (s?: string) => Number(String(s || '0').replace(',', '.')) || 0;
            const breachRows = [
              {
                label: 'Sin envío WhatsApp',
                count: calc.noEnviado,
                pct: `${calc.noEnviadoPct}%`,
                pctVal: toPctNum(calc.noEnviadoPct),
                baseLabel: 's/órdenes',
                dot: 'bg-slate-400',
                badge: 'bg-slate-100 text-slate-700',
                bar: 'bg-slate-400',
              },
              {
                label: 'Entrega fallida',
                count: calc.failed,
                pct: `${calc.failedPct}%`,
                pctVal: toPctNum(calc.failedPct),
                baseLabel: 's/órdenes',
                dot: 'bg-rose-500',
                badge: 'bg-rose-100 text-rose-800',
                bar: 'bg-rose-500',
              },
              {
                label: 'Leídos sin ingreso a Tracking',
                count: calc.leidosSinIngreso,
                pct: `${calc.leidosSinIngresoPct}%`,
                pctVal: toPctNum(calc.leidosSinIngresoPct),
                baseLabel: 's/enviados',
                dot: 'bg-amber-500',
                badge: 'bg-amber-100 text-amber-800',
                bar: 'bg-amber-500',
              },
              {
                label: 'Derivación SOS',
                count: calc.sosCount || '0',
                pct: `${calc.sosOverTrackPct || '0,0'}%`,
                pctVal: toPctNum(calc.sosOverTrackPct),
                baseLabel: 's/tracking',
                dot: 'bg-[#FF5500]',
                badge: 'bg-orange-100 text-[#FF5500]',
                bar: 'bg-[#FF5500]',
              },
            ];

            return (
              <>
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3 pr-8">
                  <div className="p-1.5 rounded-lg bg-rose-50 text-rose-600">
                    <AlertTriangle size={15} />
                  </div>
                  <h3 className="font-bold text-sm text-slate-900">Brechas Operativas</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs tabular-nums min-w-[260px]">
                    <thead>
                      <tr className="text-slate-400 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider">
                        <th className="py-2 text-left">Indicador</th>
                        <th className="py-2 text-right">Casos</th>
                        <th className="py-2 text-right">Tasa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {breachRows.map((b) => (
                        <tr key={b.label} className="hover:bg-slate-50/70 transition">
                          <td className="py-2.5 flex items-center gap-2 font-semibold text-slate-800">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${b.dot}`} />
                            <span>{b.label}</span>
                          </td>
                          <td className="py-2.5 text-right font-bold text-slate-900">{b.count}</td>
                          <td className="py-2.5 text-right">
                            <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${b.badge}`}>
                              {b.pct}
                            </span>
                            <span className="ml-1 text-[10px] text-slate-400">{b.baseLabel}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            );
          })()}
        </ExpandableCard>

        <ExpandableCard className="lg:col-span-4 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 flex flex-col justify-between overflow-hidden">
          {(() => {
            const toPct = (s?: string) => Number(String(s || '0').replace(',', '.')) || 0;
            const whsActual = toPct(calc.whsPct);
            const trkReadActual = toPct(calc.trackOverReadPct);
            const autoActual = toPct(calc.autogestionPct);

            let weightedCsatSum = 0;
            let totalPartnerSurveys = 0;
            for (const p of partners) {
              const sc = Number(String(p.score || '0').replace(',', '.')) || 0;
              weightedCsatSum += (sc / 5) * 100 * p.surveys;
              totalPartnerSurveys += p.surveys;
            }
            const csatActual = totalPartnerSurveys > 0 ? weightedCsatSum / totalPartnerSurveys : 0;

            const goals = [
              { label: 'Cobertura WSP', actual: whsActual, target: 95 },
              { label: 'Conversión s/Leído', actual: trkReadActual, target: 50 },
              { label: 'Autogestión Tracking', actual: autoActual, target: 85 },
              ...(totalPartnerSurveys > 0 ? [{ label: 'CSAT General', actual: csatActual, target: 90 }] : []),
            ];

            return (
              <>
                <div className="flex items-center gap-2 border-b border-slate-100 pb-3 mb-3 pr-8">
                  <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                    <Target size={15} />
                  </div>
                  <h3 className="font-bold text-sm text-slate-900">Cumplimiento de Metas</h3>
                </div>
                <div className="space-y-3 my-auto tabular-nums">
                  {goals.map((g) => {
                    const diff = g.actual - g.target;
                    const ok = diff >= 0;
                    const fillPct = Math.min(100, Math.max(0, (g.actual / g.target) * 100));
                    return (
                      <div key={g.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700">{g.label}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-extrabold text-slate-900">
                              {g.actual.toFixed(1).replace('.', ',')}%
                            </span>
                            <span className="text-[10px] text-slate-400">
                              / {g.target}%
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {diff >= 0 ? '+' : ''}
                              {diff.toFixed(1).replace('.', ',')} pp
                            </span>
                          </div>
                        </div>
                        <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              ok ? 'bg-emerald-500' : 'bg-[#FF5500]'
                            }`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}
        </ExpandableCard>

        <ExpandableCard className="lg:col-span-4 bg-white border border-slate-100 rounded-2xl shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] p-5 sm:p-6 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-3 pr-8">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-orange-50 text-[#FF5500]">
                <Award size={15} />
              </div>
              <h3 className="font-bold text-sm text-slate-900">Ranking de Partners (CSAT)</h3>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs min-w-[260px]">
              <thead>
                <tr className="text-slate-400 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider">
                  <th className="py-2 text-left">#</th>
                  <th className="py-2 text-left">Partner</th>
                  <th className="py-2 text-center">Encuestas</th>
                  <th className="py-2 text-center">Nota (1–5)</th>
                  <th className="py-2 text-right">CSAT</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {partners.length > 0 ? (
                  partners.map((p) => (
                    <PartnerRow key={p.name} rank={p.rank} name={p.name} surveys={p.surveys} score={p.score} csat={p.csat} />
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-slate-400 text-xs">
                      Sin encuestas en este rango
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </ExpandableCard>
      </div>
    </div>
  );
}

function StatusRow({ color, label, count, pct }: { color: string; label: string; count: string; pct: string }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <span className={`w-2.5 h-2.5 rounded-full ${color}`}></span>
        <span className="text-slate-600 font-medium">{label}</span>
      </div>
      <div className="flex items-center gap-2.5">
        <span className="text-slate-900 font-bold">{count}</span>
        <span className="text-slate-400 w-12 text-right">{pct}</span>
      </div>
    </div>
  );
}

function PartnerRow({ rank, name, surveys, score, csat }: PartnerRankItem) {
  return (
    <tr className="hover:bg-slate-50/80 transition">
      <td className="py-2">
        <span className={`w-5 h-5 rounded-full inline-flex items-center justify-center text-[10px] font-bold ${rank <= 3 ? 'bg-amber-100 text-amber-800' : 'text-slate-400 bg-slate-100'
          }`}>
          {rank}
        </span>
      </td>
      <td className="py-2 font-semibold text-slate-900">{name}</td>
      <td className="py-2 text-center text-slate-600">{surveys}</td>
      <td className="py-2 text-center font-bold text-slate-900">
        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200/50">
          {score} ★
        </span>
      </td>
      <td className="py-2 text-right">
        <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[11px]">
          {csat}
        </span>
      </td>
    </tr>
  );
}