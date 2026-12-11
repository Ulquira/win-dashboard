import { useState, useRef, useCallback, useMemo } from 'react';
import {
  downloadAssistantSearchCsv,
  downloadAssistantSearchXlsx,
  fetchExactOrderForDrawer,
  sendChatAssistantPrompt,
} from '../services/chatAssistantService';
import type {
  ChatAssistantMessage,
  ChatOrderCitation,
} from '../types/chatAssistant.types';
import type { RealOrder } from '../../../types/dashboard';

// === SEGMENTO: HOOK DE ESTADO, EXPORTACIÓN Y APERTURA DE ÓRDENES 360 ===
export function useChatAssistant(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  service: string;
  onSelectOrder: (order: RealOrder) => void;
}) {
  const [messages, setMessages] = useState<ChatAssistantMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [openingOrderId, setOpeningOrderId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const allSessionCitations = useMemo(() => {
    const map = new Map<number, ChatOrderCitation>();
    for (const m of messages) {
      for (const c of m.citations || []) {
        map.set(c.orden_id, c);
      }
    }
    return Array.from(map.values());
  }, [messages]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || loading) return;

      setError(null);
      const nowTime = new Date().toLocaleTimeString('es-PE', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const userMsg: ChatAssistantMessage = {
        id: `u_${Date.now()}`,
        role: 'user',
        content: clean,
        timestamp: nowTime,
      };

      const historyPayload = messages.slice(-8).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setLoading(true);

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await sendChatAssistantPrompt({
          message: clean,
          history: historyPayload,
          startDate: params.startDate,
          endDate: params.endDate,
          ignoreDates: params.ignoreDates,
          service: params.service,
          signal: controller.signal,
        });

        const botMsg: ChatAssistantMessage = {
          id: `a_${Date.now()}`,
          role: 'assistant',
          content: res.answer,
          promptRef: clean,
          timestamp: new Date().toLocaleTimeString('es-PE', {
            hour: '2-digit',
            minute: '2-digit',
          }),
          citations: res.citations || [],
          toolsUsed: res.toolsUsed || [],
        };

        setMessages((prev) => [...prev, botMsg]);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(err?.message || 'No se pudo consultar a Asistente EnRuta.');
      } finally {
        setLoading(false);
      }
    },
    [
      loading,
      messages,
      params.startDate,
      params.endDate,
      params.ignoreDates,
      params.service,
    ]
  );

  const exportMessageExcel = useCallback(
    async (targetId: string, title: string, answer: string, citations: ChatOrderCitation[]) => {
      if (!citations.length || exportingId) return;
      setExportingId(targetId);
      try {
        await downloadAssistantSearchXlsx({ title, answer, citations });
      } catch {
        downloadAssistantSearchCsv(citations);
      } finally {
        setExportingId(null);
      }
    },
    [exportingId]
  );

  const clearConversation = useCallback(() => {
    abortRef.current?.abort();
    setMessages([]);
    setError(null);
    setLoading(false);
  }, []);

  const handleOpenCitation = useCallback(
    async (citation: ChatOrderCitation) => {
      setOpeningOrderId(citation.orden_id);
      try {
        const fullOrder = await fetchExactOrderForDrawer(citation.orden_id);
        if (fullOrder) {
          params.onSelectOrder(fullOrder);
        } else {
          params.onSelectOrder({
            orden_id: citation.orden_id,
            ticket: citation.ticket,
            cliente: citation.cliente,
            telefono: citation.telefono,
            producto: citation.tipo_operacion,
            servicio_tipo: citation.tipo_operacion,
            tipo_trabajo: '',
            estado_ot: citation.estado_ot,
            fecha_solicitud_fmt: citation.fecha_fmt,
            sector_operativo: citation.sector_operativo,
            distrito: citation.distrito,
            partner: citation.partner,
            cuadrilla: citation.cuadrilla,
            se_envio_wsp: 'SI',
            estado_wsp: 'READ',
            ingreso_tracking: 'SI',
            link_tracking: '',
          });
        }
      } finally {
        setOpeningOrderId(null);
      }
    },
    [params]
  );

  return {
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
  };
}