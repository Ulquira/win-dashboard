import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  PanelRightClose,
  Trash2,
  Calendar,
  Bot,
  User,
  Database,
  Maximize2,
  Minimize2,
  Download,
  Loader2,
} from 'lucide-react';
import type { RealOrder } from '../../../types/dashboard';
import { useChatAssistant } from '../hooks/useChatAssistant';
import { ChatOrderCitationCard } from './ChatOrderCitationCard';
import {
  AssistantToolsUsedBadges,
  AssistantWorkProgress,
} from './AssistantWorkProgress';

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

// === SEGMENTO: VENTANA LATERAL / EXPANDIDA DE ASISTENTE ENRUTA ===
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
  const [isExpanded, setIsExpanded] = useState<boolean>(() => {
    return localStorage.getItem('win_assistant_expanded') === 'true';
  });
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const {
    messages,
    loading,
    error,
    exportingId,
    allSessionCitations,
    openingOrderId,
    sendMessage,
    exportMessageExcel,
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

  // Auto-ajuste limpio de altura de la burbuja de texto sin mostrar flechas de scrollbar
  const adjustTextareaHeight = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(el.scrollHeight, 180);
    el.style.height = `${nextHeight}px`;
    el.style.overflowY = el.scrollHeight > 180 ? 'auto' : 'hidden';
  };

  const toggleExpandMode = () => {
    setIsExpanded((prev) => {
      const next = !prev;
      localStorage.setItem('win_assistant_expanded', String(next));
      return next;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || loading) return;
    const text = input;
    setInput('');
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.overflowY = 'hidden';
    }
    void sendMessage(text);
  };

  const drawerWidthCls = isExpanded
    ? 'w-[calc(100vw-2.5rem)] sm:w-[calc(88vw-2.5rem)] lg:w-[calc(76vw-2.5rem)] max-w-[920px]'
    : 'w-[calc(100vw-2.5rem)] sm:w-[405px]';

  const tabOffsetCls = isExpanded
    ? 'right-[calc(100vw-2.5rem)] sm:right-[calc(88vw-2.5rem)] lg:right-[min(calc(76vw-2.5rem),920px)]'
    : 'right-[calc(100vw-2.5rem)] sm:right-[405px]';

  return (
    <>
      {/* === SEGMENTO: BACKDROP SUAVE EN MÓVIL O EN MODO EXPANDIDO === */}
      <div
        onClick={isExpanded ? toggleExpandMode : onToggle}
        className={`fixed inset-0 bg-slate-900/35 backdrop-blur-[1px] z-30 transition-opacity duration-300 ${
          isOpen
            ? isExpanded
              ? 'opacity-100 pointer-events-auto'
              : 'opacity-100 pointer-events-auto lg:opacity-0 lg:pointer-events-none'
            : 'opacity-0 pointer-events-none'
        }`}
      />

      {/* === SEGMENTO: PESTAÑA FIJA QUE RETRAE Y DESPLIEGA LA VENTANA DESDE SU MISMO SITIO === */}
      <button
        type="button"
        onClick={onToggle}
        title={isOpen ? 'Retraer Asistente EnRuta' : 'Abrir Asistente EnRuta'}
        aria-label={isOpen ? 'Retraer Asistente EnRuta' : 'Abrir Asistente EnRuta'}
        className={`fixed top-1/2 -translate-y-1/2 z-50 w-10 h-11 flex items-center justify-center rounded-l-2xl bg-[#090D16] hover:bg-[#FF5500] text-white border border-r-0 border-slate-700/90 shadow-lg transform-gpu transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer group ${
          isOpen ? tabOffsetCls : 'right-0'
        }`}
      >
        <Sparkles
          size={17}
          className={`transition-transform duration-200 ${
            isOpen
              ? 'text-white rotate-12'
              : 'text-[#FF5500] group-hover:text-white group-hover:scale-110'
          }`}
        />
      </button>

      {/* === SEGMENTO: PANEL LATERAL DERECHO CON MODO AMPLIO PARA ANÁLISIS === */}
      <aside
        aria-hidden={!isOpen}
        className={`fixed inset-y-0 right-0 z-40 h-screen bg-white border-l border-slate-200/90 shadow-[-12px_0_36px_-8px_rgba(15,23,42,0.18)] flex flex-col transform-gpu will-change-transform backface-hidden transition-[transform,width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${drawerWidthCls} ${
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
                <h3 className="text-xs sm:text-[13px] font-black tracking-wide uppercase truncate">
                  Asistente EnRuta
                </h3>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-300 truncate">
                  <Calendar size={10} className="text-[#FF5500] shrink-0" />
                  <span className="truncate">
                    {ignoreDates ? 'Todo el historial' : `${startDate} al ${endDate}`}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {allSessionCitations.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(exportingId)}
                  onClick={() => {
                    const lastAssistant = [...messages]
                      .reverse()
                      .find((m) => m.role === 'assistant');
                    void exportMessageExcel(
                      'all_session',
                      lastAssistant?.promptRef || 'Consolidado Asistente EnRuta',
                      lastAssistant?.content || '',
                      allSessionCitations
                    );
                  }}
                  title={`Exportar todos los casos encontrados (${allSessionCitations.length}) a Excel`}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[10.5px] font-extrabold transition cursor-pointer"
                >
                  {exportingId === 'all_session' ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Download size={12} />
                  )}
                  <span className="hidden sm:inline">Excel ({allSessionCitations.length})</span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleExpandMode}
                title={isExpanded ? 'Reducir ventana' : 'Ampliar ventana para análisis'}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition cursor-pointer"
              >
                {isExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>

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
                title="Ocultar Asistente EnRuta"
                className="p-1.5 rounded-xl bg-white/10 hover:bg-[#FF5500] text-slate-200 hover:text-white transition cursor-pointer"
              >
                <PanelRightClose size={16} />
              </button>
            </div>
          </div>

          {/* CUERPO DE MENSAJES */}
          <div
            ref={scrollRef}
            className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-[#F8F9FA]"
          >
            {messages.length === 0 ? (
              <div className={`space-y-4 pt-2 ${isExpanded ? 'max-w-3xl mx-auto' : ''}`}>
                <div className="bg-white border border-slate-200/80 rounded-2xl p-4 space-y-2 shadow-2xs">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10px] font-extrabold uppercase">
                    <Database size={11} />
                    <span>Mantra + Bot SOS + Auditoría IA</span>
                  </div>
                  <p className="text-xs font-bold text-slate-900">
                    ¿Qué necesitas analizar o exportar hoy?
                  </p>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Consulta por DNI, Cód.Segui, orden, palabras dentro de los chats o quiebres por
                    partner, y exporta los resultados encontrados a Excel con un clic.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="text-[10px] font-extrabold uppercase text-slate-400 px-1">
                    Consultas sugeridas
                  </div>
                  <div className={`grid gap-2 ${isExpanded ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                    {SUGGESTED_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#FFF0E5]/60 border border-slate-200/80 hover:border-orange-300 text-xs font-semibold text-slate-700 hover:text-slate-900 transition cursor-pointer shadow-2xs"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                const hasCitations = Boolean(msg.citations && msg.citations.length > 0);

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
                          <span className="font-bold text-slate-700">Asistente EnRuta</span>
                          <span>• {msg.timestamp}</span>
                        </>
                      )}
                    </div>

                    {!isUser && <AssistantToolsUsedBadges tools={msg.toolsUsed} />}

                    <div
                      className={`${
                        isExpanded ? 'max-w-[88%]' : 'max-w-[94%]'
                      } rounded-2xl px-4 py-3 text-xs leading-relaxed shadow-2xs space-y-1.5 ${
                        isUser
                          ? 'bg-[#FF5500] text-white rounded-tr-xs font-medium whitespace-pre-wrap'
                          : 'bg-white border border-slate-200/90 text-slate-700 rounded-tl-xs'
                      }`}
                    >
                      {isUser ? msg.content : renderFormattedText(msg.content)}
                    </div>

                    {/* TARJETAS DE ÓRDENES ENCONTRADAS + BOTÓN EXPORTAR EXCEL POR BÚSQUEDA */}
                    {!isUser && hasCitations && (
                      <div
                        className={`w-full ${
                          isExpanded ? 'max-w-[92%]' : 'max-w-[95%]'
                        } space-y-2 pt-0.5`}
                      >
                        <div className="flex items-center justify-between gap-2 px-1">
                          <span className="text-[10px] font-extrabold uppercase text-slate-400">
                            Órdenes relacionadas ({msg.citations!.length}) — clic para abrir ficha
                          </span>

                          <button
                            type="button"
                            disabled={Boolean(exportingId)}
                            onClick={() =>
                              void exportMessageExcel(
                                msg.id,
                                msg.promptRef || 'Búsqueda Asistente EnRuta',
                                msg.content,
                                msg.citations!
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-[10px] font-extrabold transition cursor-pointer shrink-0"
                          >
                            {exportingId === msg.id ? (
                              <Loader2 size={11} className="animate-spin" />
                            ) : (
                              <Download size={11} />
                            )}
                            <span>Exportar Excel ({msg.citations!.length})</span>
                          </button>
                        </div>

                        <div
                          className={`grid gap-2 max-h-72 overflow-y-auto pr-0.5 ${
                            isExpanded ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'
                          }`}
                        >
                          {msg.citations!.map((cit) => (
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

            {loading && <AssistantWorkProgress />}

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                {error}
              </div>
            )}
          </div>

          {/* CAJA DE INSTRUCCIONES AUTO-EXPANDIBLE SIN FLECHAS DE SCROLL */}
          <form
            onSubmit={handleSubmit}
            className="p-3 sm:p-3.5 bg-white border-t border-slate-200/90 shrink-0"
          >
            <div className="flex items-end gap-2">
              <div className="flex-1 rounded-2xl bg-slate-50 border border-slate-200 focus-within:bg-white focus-within:border-[#FF5500] focus-within:ring-2 focus-within:ring-[#FF5500]/10 px-3.5 py-2 transition">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    adjustTextareaHeight(e.target);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (input.trim() && !loading) {
                        const text = input;
                        setInput('');
                        e.currentTarget.style.height = 'auto';
                        e.currentTarget.style.overflowY = 'hidden';
                        void sendMessage(text);
                      }
                    }
                  }}
                  placeholder="Escribe tu consulta para Asistente EnRuta... (Shift + Enter para nueva línea)"
                  disabled={loading}
                  style={{ overflowY: 'hidden' }}
                  className="w-full bg-transparent text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none resize-none leading-relaxed block [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !input.trim()}
                title="Enviar consulta"
                className="w-10 h-10 rounded-2xl bg-[#FF5500] hover:bg-[#E04B00] disabled:opacity-40 text-white flex items-center justify-center transition cursor-pointer shrink-0 shadow-xs shadow-orange-500/20"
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