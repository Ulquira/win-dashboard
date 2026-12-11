import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  PanelRightClose,
  Trash2,
  Calendar,
  Bot,
  User,
  Loader2,
  Database,
} from 'lucide-react';
import type { RealOrder } from '../../../types/dashboard';
import { useChatAssistant } from '../hooks/useChatAssistant';
import { ChatOrderCitationCard } from './ChatOrderCitationCard';

// === SEGMENTO: SUGERENCIAS RÁPIDAS INICIALES ===
const SUGGESTED_PROMPTS = [
  '¿Cuáles son los chats críticos donde el técnico no llegó?',
  '¿Qué partner acumula más reclamos por demora en este rango?',
  'Busca conversaciones que mencionen "cancelar" o "baja" y dime qué hacer',
  'Resúmeme los casos SOS urgentes pendientes de solución',
];

interface ChatAssistantDrawerProps {
  isOpen: boolean;
  onToggle: () => void;
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  service: string;
  onSelectOrder: (order: RealOrder) => void;
}

// === SEGMENTO: FORMATEADOR SEGURO DE TEXTO Y NEGRITAS SIN HTML CRUDO ===
function renderFormattedText(text: string) {
  return text.split('\n').map((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={lineIdx} className="h-1.5" />;

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const cleanLine = isBullet ? trimmed.replace(/^[-*•]\s+/, '') : line;
    const parts = cleanLine.split(/(\*\*[^*]+\*\*)/g);

    const content = parts.map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={pIdx} className="font-extrabold text-slate-900">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={pIdx}>{part}</React.Fragment>;
    });

    if (isBullet) {
      return (
        <div key={lineIdx} className="flex items-start gap-1.5 pl-1">
          <span className="text-[#FF5500] font-black mt-0.5">•</span>
          <span className="flex-1">{content}</span>
        </div>
      );
    }

    return <p key={lineIdx}>{content}</p>;
  });
}

// === SEGMENTO: LATERAL DESPLEGABLE DERECHO + PESTAÑA RETRÁCTIL ===
export function ChatAssistantDrawer({
  isOpen,
  onToggle,
  startDate,
  endDate,
  ignoreDates,
  service,
  onSelectOrder,
}: ChatAssistantDrawerProps) {
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const {
    messages,
    loading,
    error,
    openingOrderId,
    sendMessage,
    clearConversation,
    handleOpenCitation,
  } = useChatAssistant({
    startDate,
    endDate,
    ignoreDates,
    service,
    onSelectOrder,
  });

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, loading]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    const text = input;
    setInput('');
    void sendMessage(text);
  };

  return (
    <>
      {/* === SEGMENTO: PESTAÑA LATERAL MINIMALISTA SOLO ÍCONO === */}
      <button
        type="button"
        onClick={onToggle}
        title="Abrir Copiloto IA de Chats"
        aria-label="Abrir Copiloto IA de Chats"
        className={`fixed right-0 top-1/2 -translate-y-1/2 z-40 w-10 h-11 flex items-center justify-center rounded-l-2xl bg-[#090D16] hover:bg-[#FF5500] text-white border border-r-0 border-slate-700/90 shadow-lg transform-gpu transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer group ${
          isOpen
            ? 'translate-x-full opacity-0 pointer-events-none'
            : 'translate-x-0 opacity-100'
        }`}
      >
        <Sparkles
          size={17}
          className="text-[#FF5500] group-hover:text-white group-hover:scale-110 transition-transform duration-200"
        />
      </button>

      {/* === SEGMENTO: BACKDROP SUAVE EN MÓVILES === */}
      <div
        onClick={onToggle}
        className={`fixed inset-0 bg-slate-900/30 z-30 lg:hidden transition-opacity duration-300 ${
          isOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* === SEGMENTO: PANEL LATERAL DERECHO ACELERADO POR GPU (SIN REFLOW) === */}
      <aside
        aria-hidden={!isOpen}
        className={`fixed inset-y-0 right-0 z-40 h-screen w-full sm:w-[395px] bg-white border-l border-slate-200/90 shadow-[-12px_0_32px_-8px_rgba(15,23,42,0.14)] flex flex-col transform-gpu will-change-transform backface-hidden transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOpen ? 'translate-x-0' : 'translate-x-full pointer-events-none'
        }`}
      >
        <div className="w-full h-full flex flex-col">
          {/* CABECERA */}
          <div className="px-4 py-3.5 bg-[#090D16] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-[#FF5500]/20 border border-[#FF5500]/40 text-[#FF5500] shrink-0">
                <Sparkles size={16} />
              </div>
              <div className="min-w-0">
                <h3 className="text-xs font-black tracking-wide uppercase truncate">
                  Copiloto IA de Chats
                </h3>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-300 truncate">
                  <Calendar size={10} className="text-[#FF5500] shrink-0" />
                  <span className="truncate">
                    {ignoreDates ? 'Todo el historial' : `${startDate} al ${endDate}`}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={clearConversation}
                  title="Limpiar conversación"
                  className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition cursor-pointer"
                >
                  <Trash2 size={14} />
                </button>
              )}
              <button
                type="button"
                onClick={onToggle}
                title="Ocultar panel IA"
                className="p-1.5 rounded-xl bg-white/10 hover:bg-[#FF5500] text-slate-200 hover:text-white transition cursor-pointer"
              >
                <PanelRightClose size={16} />
              </button>
            </div>
          </div>

          {/* CUERPO DE MENSAJES */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-4 space-y-4 bg-[#F8F9FA]"
          >
            {messages.length === 0 ? (
              <div className="space-y-4 pt-2">
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 space-y-2 shadow-2xs">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10px] font-extrabold uppercase">
                    <Database size={11} />
                    <span>Mantra + Bot SOS + Auditoría IA</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">
                    ¿Qué necesitas buscar en las conversaciones?
                  </p>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Pídeme buscar palabras dentro de los chats, detectar quiebres por contrata,
                    filtrar alertas SOS o resumir qué ocurrió en una orden específica.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-[10px] font-extrabold uppercase text-slate-400 px-1">
                    Consultas sugeridas
                  </div>
                  {SUGGESTED_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="w-full text-left px-3 py-2.5 rounded-xl bg-white hover:bg-[#FFF0E5]/60 border border-slate-200/80 hover:border-orange-300 text-xs font-semibold text-slate-700 hover:text-slate-900 transition cursor-pointer shadow-2xs"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}
                  >
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400 px-1">
                      {isUser ? (
                        <>
                          <span className="font-bold text-slate-600">Tú</span>
                          <span>• {msg.timestamp}</span>
                          <User size={11} className="text-slate-500" />
                        </>
                      ) : (
                        <>
                          <Bot size={12} className="text-[#FF5500]" />
                          <span className="font-bold text-slate-700">Copiloto WIN</span>
                          <span>• {msg.timestamp}</span>
                        </>
                      )}
                    </div>

                    <div
                      className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs space-y-1.5 ${
                        isUser
                          ? 'bg-[#FF5500] text-white rounded-tr-xs font-medium'
                          : 'bg-white border border-slate-200/90 text-slate-700 rounded-tl-xs'
                      }`}
                    >
                      {isUser ? msg.content : renderFormattedText(msg.content)}
                    </div>

                    {/* TARJETAS DE ÓRDENES ENCONTRADAS */}
                    {!isUser && msg.citations && msg.citations.length > 0 && (
                      <div className="w-full max-w-[94%] space-y-1.5 pt-0.5">
                        <div className="text-[10px] font-extrabold uppercase text-slate-400 px-1">
                          Órdenes relacionadas ({msg.citations.length}) — clic para abrir ficha
                        </div>
                        <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                          {msg.citations.map((cit) => (
                            <ChatOrderCitationCard
                              key={cit.orden_id}
                              citation={cit}
                              opening={openingOrderId === cit.orden_id}
                              onOpen={handleOpenCitation}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-slate-500 bg-white border border-slate-200/80 rounded-2xl px-3.5 py-2.5 w-fit shadow-2xs">
                <Loader2 size={14} className="animate-spin text-[#FF5500]" />
                <span className="font-semibold">Consultando chats en BD...</span>
              </div>
            )}

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}
          </div>

          {/* CAJA DE INSTRUCCIONES */}
          <form
            onSubmit={handleSubmit}
            className="p-3 bg-white border-t border-slate-200/90 shrink-0"
          >
            <div className="flex items-end gap-2">
              <textarea
                rows={1}
                value={input}
                onChange={(e) => {
                  setInput(e.target.value);
                  e.target.style.height = 'auto';
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 100)}px`;
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (input.trim() && !loading) {
                      const text = input;
                      setInput('');
                      e.currentTarget.style.height = 'auto';
                      void sendMessage(text);
                    }
                  }
                }}
                placeholder="Pide buscar en los chats... (Enter)"
                disabled={loading}
                className="flex-1 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#FF5500] resize-none max-h-24"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                title="Enviar consulta"
                className="w-9 h-9 rounded-xl bg-[#FF5500] hover:bg-[#E04B00] disabled:opacity-40 text-white flex items-center justify-center transition cursor-pointer shrink-0 shadow-xs shadow-orange-500/20"
              >
                <Send size={15} />
              </button>
            </div>
          </form>
        </div>
      </aside>
    </>
  );
}