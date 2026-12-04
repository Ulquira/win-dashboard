import { apiFetch } from '../../../config/api';
import { TecnicosOperacionResponse } from '../types/tecnicos.types';

// === SEGMENTO: CLIENTE API DE OPERACIÓN TÉCNICOS ===
export async function fetchOperacionTecnicos(params: {
  startDate: string;
  endDate: string;
  service: string;
  q: string;
  ignoreDates: boolean;
  refresh: boolean;
  signal?: AbortSignal;
}): Promise<TecnicosOperacionResponse> {
  const query = new URLSearchParams({
    startDate: params.startDate,
    endDate: params.endDate,
    service: params.service,
    q: params.q,
    ignoreDates: params.ignoreDates ? 'true' : 'false',
    refresh: params.refresh ? 'true' : 'false',
  });

  return apiFetch<TecnicosOperacionResponse>(`/api/operations/tecnicos?${query.toString()}`, {
    signal: params.signal,
  });
}