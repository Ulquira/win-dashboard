import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Sparkles } from 'lucide-react';

// === SEGMENTO: TRAZABILIDAD EN VIVO DEL TRABAJO DEL ASISTENTE ENRUTA ===
const WORK_STEPS = [
  'Revisando solicitud e identificando filtros operativos...',
  'Consultando conversaciones en Mantra Live y Chat Web SOS...',
  'Cruzando fichas técnicas, DNI/Cód.Segui y auditorías IA...',
  'Sintetizando hallazgos y preparando casos...',
];

const TOOL_LABELS: Record<string, string> = {
  auto_identifier_lookup: 'Cruce directo DNI / Cód.Segui / Orden',
  get_chat_audit_stats: 'Métricas y rankings SQL',
  search_conversations: 'Búsqueda en historiales de chat',
  get_order_chat_transcript: 'Lectura de transcripción completa',
};

export function AssistantWorkProgress() {
  const [stepIdx, setStepIdx] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setStepIdx((prev) => (prev < WORK_STEPS.length - 1 ? prev + 1 : prev));
    }, 1350);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="w-full max-w-[92%] rounded-2xl bg-white border border-orange-200/90 p-3.5 shadow-xs space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold text-[#FF5500]">
          <Sparkles size={13} className="animate-pulse" />
          <span>Asistente EnRuta trabajando...</span>
        </span>
        <Loader2 size={13} className="animate-spin text-[#FF5500] shrink-0" />
      </div>

      <div className="space-y-1.5">
        {WORK_STEPS.slice(0, stepIdx + 1).map((label, idx) => {
          const isCurrent = idx === stepIdx;
          return (
            <div
              key={label}
              className={`flex items-center gap-2 text-[11px] transition-opacity duration-200 ${
                isCurrent ? 'text-slate-800 font-bold' : 'text-slate-400 font-medium'
              }`}
            >
              {isCurrent ? (
                <span className="w-2 h-2 rounded-full bg-[#FF5500] animate-ping shrink-0 ml-0.5 mr-0.5" />
              ) : (
                <CheckCircle2 size={12} className="text-emerald-500 shrink-0" />
              )}
              <span className="truncate">{label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function AssistantToolsUsedBadges({ tools }: { tools?: string[] }) {
  if (!tools || tools.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1 pt-0.5">
      {tools.map((t) => (
        <span
          key={t}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-500 border border-slate-200/80 text-[9.5px] font-bold"
        >
          <CheckCircle2 size={9} className="text-emerald-600" />
          <span>{TOOL_LABELS[t] || t}</span>
        </span>
      ))}
    </div>
  );
}