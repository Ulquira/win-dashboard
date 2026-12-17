import { apiFetch } from '../../../config/api';
import type {
  FotosTecnicosListResponse,
  PhotoFilterStatus,
  PhotoReviewAction,
  TecnicoFotoItem,
} from '../types/fotosTecnicos.types';

// === SEGMENTO: CLIENTE API PARA LISTADO, MEJORA IA Y REVISIÓN DE FOTOS ===
export function fetchCuadrillasFotos(params: {
  q: string;
  partner: string;
  estado: string;
  photoStatus: PhotoFilterStatus;
  page: number;
  pageSize?: number;
  signal?: AbortSignal;
}): Promise<FotosTecnicosListResponse> {
  const sp = new URLSearchParams({
    q: params.q,
    partner: params.partner,
    estado: params.estado,
    photoStatus: params.photoStatus,
    page: String(params.page),
    pageSize: String(params.pageSize || 24),
  });

  return apiFetch<FotosTecnicosListResponse>(`/api/cuadrillas-fotos?${sp.toString()}`, {
    signal: params.signal,
  });
}

export function enhanceTecnicoPhotoAi(rowId: string): Promise<{
  ok: boolean;
  modelUsed: string;
  row: TecnicoFotoItem;
}> {
  return apiFetch(`/api/cuadrillas-fotos/${encodeURIComponent(rowId)}/mejorar-ia`, {
    method: 'POST',
  });
}

export function reviewTecnicoPhoto(
  rowId: string,
  action: PhotoReviewAction,
  motivo?: string
): Promise<{ ok: boolean; row: TecnicoFotoItem }> {
  return apiFetch(`/api/cuadrillas-fotos/${encodeURIComponent(rowId)}/revision`, {
    method: 'PATCH',
    body: JSON.stringify({ action, motivo }),
  });
}