import { apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type {
  TelegramByOrderResponse,
  TelegramOriginFilter,
  TelegramSummaryResponse,
  TelegramUnifiedDataResponse,
} from '../types/telegram.types';

// === SEGMENTO: CLIENTE HTTP PARA TABLA UNIFICADA Y DESGLOSE 360 DE LA ORDEN ===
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

export async function fetchOrder360ByExactId(
  ordenId: number,
  signal?: AbortSignal
): Promise<RealOrder | null> {
  const sp = new URLSearchParams({
    service: 'Todos los servicios',
    orden: String(ordenId),
    exactOrden: 'true',
    ignoreDates: 'true',
    page: '1',
    pageSize: '1',
  });
  const res: any = await apiFetch(`/api/orders/search?${sp.toString()}`, { signal });
  return Array.isArray(res?.orders) && res.orders[0] ? (res.orders[0] as RealOrder) : null;
}

export function fetchTelegramHistoryByOrder(
  ordenId: number,
  signal?: AbortSignal
): Promise<TelegramByOrderResponse> {
  return apiFetch(`/api/telegram-solicitudes/by-order/${ordenId}`, { signal });
}