import { ExternalLink, LifeBuoy, Loader2, MessageSquare } from 'lucide-react';
import type { ChatOrderCitation } from '../types/chatAssistant.types';

// === SEGMENTO: TARJETA CLICABLE DE ORDEN CITADA POR LA IA ===
interface ChatOrderCitationCardProps {
  citation: ChatOrderCitation;
  opening: boolean;
  onOpen: (citation: ChatOrderCitation) => void;
}

export function ChatOrderCitationCard({
  citation,
  opening,
  onOpen,
}: ChatOrderCitationCardProps) {
  const gravCls =
    citation.gravedad === 'CRITICA'
      ? 'bg-rose-100 text-rose-800 border-rose-200'
      : citation.gravedad === 'ALTA'
        ? 'bg-amber-100 text-amber-800 border-amber-200'
        : citation.gravedad === 'MEDIA'
          ? 'bg-sky-100 text-sky-800 border-sky-200'
          : 'bg-slate-100 text-slate-600 border-slate-200';

  return (
    <button
      type="button"
      onClick={() => onOpen(citation)}
      disabled={opening}
      className="w-full text-left p-2.5 rounded-xl bg-slate-50 hover:bg-[#FFF0E5]/70 border border-slate-200/90 hover:border-orange-300 transition cursor-pointer space-y-1 group"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-black text-xs text-[#FF5500] group-hover:underline">
            #{citation.orden_id}
          </span>
          {citation.es_sos && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 text-[9px] font-black uppercase">
              <LifeBuoy size={9} />
              SOS
            </span>
          )}
          {citation.gravedad && (
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-extrabold border ${gravCls}`}>
              {citation.gravedad}
            </span>
          )}
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 group-hover:text-[#FF5500] shrink-0">
          <span>{citation.fecha_fmt}</span>
          {opening ? (
            <Loader2 size={11} className="animate-spin text-[#FF5500]" />
          ) : (
            <ExternalLink size={11} />
          )}
        </span>
      </div>

      <div className="text-[11px] font-bold text-slate-900 truncate">
        {citation.cliente}{' '}
        <span className="font-semibold text-slate-500">
          • {citation.partner} ({citation.tipo_operacion})
        </span>
      </div>

      <div className="text-[10.5px] text-slate-600 line-clamp-2 leading-snug">
        {citation.snippet}
      </div>

      <div className="flex items-center justify-between text-[9.5px] text-slate-400 pt-0.5">
        <span>OT: {citation.estado_ot}</span>
        <span className="inline-flex items-center gap-1">
          <MessageSquare size={10} />
          {citation.num_mensajes} msjs
        </span>
      </div>
    </button>
  );
}