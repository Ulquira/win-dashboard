import { apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type {
  TelegramAnalyticsResponse,
  TelegramByOrderResponse,
  TelegramCargo,
  TelegramCargoFilter,
  TelegramHomologacionResponse,
  TelegramHomologacionStatsResponse,
  TelegramOriginFilter,
  TelegramSummaryResponse,
  TelegramTokenStatsResponse,
  TelegramUnifiedDataResponse,
} from '../types/telegram.types';

// === SEGMENTO: CLIENTE HTTP PARA RESUMEN, ANALÍTICA, TOKENS Y LISTADO UNIFICADO ===
export function fetchTelegramSummary(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  tzOffset?: number;
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<TelegramSummaryResponse> {
  const sp = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates ? 'true' : 'false',
    q: params.q,
    tzOffset: String(params.tzOffset ?? -5),
    refresh: params.refresh ? 'true' : 'false',
  });
  return apiFetch(`/api/telegram-solicitudes/summary?${sp.toString()}`, {
    signal: params.signal,
  });
}

export function fetchTelegramAnalytics(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  cargo: TelegramCargoFilter;
  hora: number | null;
  intervalMinutes: number;
  onlyAuto: boolean;
  tzOffset: number;
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<TelegramAnalyticsResponse> {
  const sp = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates ? 'true' : 'false',
    q: params.q,
    estado: params.estado,
    tipoSolicitud: params.tipoSolicitud,
    asesor: params.asesor,
    cargo: params.cargo,
    hora: params.hora !== null ? String(params.hora) : 'TODAS',
    intervalMinutes: String(params.intervalMinutes),
    onlyAuto: params.onlyAuto ? 'true' : 'false',
    tzOffset: String(params.tzOffset),
    refresh: params.refresh ? 'true' : 'false',
  });
  return apiFetch(`/api/telegram-solicitudes/analytics?${sp.toString()}`, {
    signal: params.signal,
  });
}

export function fetchTelegramTokenStats(params: {
  startDate: string;
  endDate: string;
  ignoreDates: boolean;
  q: string;
  estado: string;
  tipoSolicitud: string;
  asesor: string;
  cargo: TelegramCargoFilter;
  hora: number | null;
  intervalMinutes: number;
  onlyAuto: boolean;
  tzOffset: number;
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<TelegramTokenStatsResponse> {
  const sp = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    ignoreDates: params.ignoreDates ? 'true' : 'false',
    q: params.q,
    estado: params.estado,
    tipoSolicitud: params.tipoSolicitud,
    asesor: params.asesor,
    cargo: params.cargo,
    hora: params.hora !== null ? String(params.hora) : 'TODAS',
    intervalMinutes: String(params.intervalMinutes),
    onlyAuto: params.onlyAuto ? 'true' : 'false',
    tzOffset: String(params.tzOffset),
    refresh: params.refresh ? 'true' : 'false',
  });
  return apiFetch(`/api/telegram-solicitudes/token-stats?${sp.toString()}`, {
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
  asesor: string;
  cargo: TelegramCargoFilter;
  hora: number | null;
  intervalMinutes: number;
  onlyAuto: boolean;
  tzOffset: number;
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
    asesor: params.asesor,
    cargo: params.cargo,
    hora: params.hora !== null ? String(params.hora) : 'TODAS',
    intervalMinutes: String(params.intervalMinutes),
    onlyAuto: params.onlyAuto ? 'true' : 'false',
    tzOffset: String(params.tzOffset),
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

// === SEGMENTO: CLIENTE HTTP PARA TABLA DE CONTROL DE HOMOLOGACIÓN Y CARGO ===
export function fetchTelegramHomologaciones(
  refresh = false,
  signal?: AbortSignal
): Promise<TelegramHomologacionResponse> {
  const qs = refresh ? '?refresh=true' : '';
  return apiFetch(`/api/telegram-solicitudes/homologacion${qs}`, { signal });
}

export function fetchTelegramHomologacionStats(
  refresh = false,
  signal?: AbortSignal
): Promise<TelegramHomologacionStatsResponse> {
  const qs = refresh ? '?refresh=true' : '';
  return apiFetch(`/api/telegram-solicitudes/homologacion/stats${qs}`, { signal });
}

export function saveTelegramHomologacion(payload: {
  id?: number;
  nombreRespondedor: string;
  nombreCorto: string;
  cargo?: TelegramCargo;
}): Promise<TelegramHomologacionResponse> {
  return apiFetch('/api/telegram-solicitudes/homologacion', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function removeTelegramHomologacion(id: number): Promise<TelegramHomologacionResponse> {
  return apiFetch(`/api/telegram-solicitudes/homologacion/${id}`, {
    method: 'DELETE',
  });
}