import { apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type { ChatAssistantApiResponse } from '../types/chatAssistant.types';

// === SEGMENTO: CLIENTE API PARA CONSULTAS AL COPILOTO DE CHATS ===
export function sendChatAssistantPrompt(params: {
  message: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  service: string;
  signal?: AbortSignal;
}): Promise<ChatAssistantApiResponse> {
  return apiFetch<ChatAssistantApiResponse>('/api/chat-assistant/query', {
    method: 'POST',
    signal: params.signal,
    body: JSON.stringify({
      message: params.message,
      history: params.history,
      startDate: params.startDate,
      endDate: params.endDate,
      ignoreDates: params.ignoreDates,
      service: params.service,
    }),
  });
}

export async function fetchExactOrderForDrawer(ordenId: number): Promise<RealOrder | null> {
  const sp = new URLSearchParams({
    orden: String(ordenId),
    exactOrden: 'true',
    ignoreDates: 'true',
    service: 'Todos los servicios',
    page: '1',
    pageSize: '1',
  });
  const res: any = await apiFetch(`/api/orders/search?${sp.toString()}`);
  return Array.isArray(res?.orders) && res.orders[0] ? (res.orders[0] as RealOrder) : null;
}