import { apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type {
  TelegramByOrderResponse,
  TelegramOriginFilter,
  TelegramSummaryResponse,
  TelegramUnifiedDataResponse,
} from '../types/telegram.types';

// === SEGMENTO: CLIENTE HTTP CON FILTROS UNIFICADOS DE LA BARRA SUPERIOR ===
export function fetchTelegramSummary(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<TelegramSummaryResponse> {
  const sp = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates ? 'true' : 'false',
    q: params.q,
    refresh: params.refresh ? 'true' : 'false',
  });
  return apiFetch(`/api/telegram-solicitudes/summary?${sp.toString()}`, {
    signal: params.signal,
  });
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
  ignoreDates: boolean;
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
    ignoreDates: params.ignoreDates ? 'true' : 'false',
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