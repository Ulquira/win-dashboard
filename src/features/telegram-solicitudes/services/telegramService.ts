import { apiFetch } from '../../../config/api';
import type {
  TelegramSummaryResponse,
  TelegramTableDataResponse,
  TelegramTableName,
} from '../types/telegram.types';

// === SEGMENTO: CLIENTE HTTP PARA ENDPOINTS DE TELEGRAM SQL SERVER ===
export function fetchTelegramSummary(signal?: AbortSignal): Promise<TelegramSummaryResponse> {
  return apiFetch('/api/telegram-solicitudes/summary', { signal });
}

export function fetchTelegramTableRows(params: {
  table: TelegramTableName;
  page: number;
  pageSize: number;
  q: string;
  signal?: AbortSignal;
}): Promise<TelegramTableDataResponse> {
  const sp = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
  });
  return apiFetch(`/api/telegram-solicitudes/${params.table}?${sp.toString()}`, {
    signal: params.signal,
  });
}