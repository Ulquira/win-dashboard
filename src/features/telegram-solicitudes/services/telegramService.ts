import { apiFetch } from '../../../config/api';
import type {
  TelegramOriginFilter,
  TelegramSummaryResponse,
  TelegramUnifiedDataResponse,
} from '../types/telegram.types';

// === SEGMENTO: CLIENTE HTTP PARA CONSULTA UNIFICADA DE SOLICITUDES TELEGRAM ===
export function fetchTelegramSummary(
  refresh = false,
  signal?: AbortSignal
): Promise<TelegramSummaryResponse> {
  const qs = refresh ? '?refresh=true' : '';
  return apiFetch(`/api/telegram-solicitudes/summary${qs}`, { signal });
}

export function fetchTelegramUnifiedRows(params: {
  origen: TelegramOriginFilter;
  page: number;
  pageSize: number;
  q: string;
  estado: string;
  tipoSolicitud: string;
  startDate: string;
  endDate: string;
  signal?: AbortSignal;
}): Promise<TelegramUnifiedDataResponse> {
  const sp = new URLSearchParams({
    origen: params.origen,
    page: String(params.page),
    pageSize: String(params.pageSize),
    q: params.q,
    estado: params.estado,
    tipoSolicitud: params.tipoSolicitud,
    startDate: params.startDate,
    endDate: params.endDate,
  });

  return apiFetch(`/api/telegram-solicitudes/unified?${sp.toString()}`, {
    signal: params.signal,
  });
}