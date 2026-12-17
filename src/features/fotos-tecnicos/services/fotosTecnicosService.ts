import { apiFetch } from '../../../config/api';
import type {
  FotoPlantillaConfig,
  FotosTecnicosListResponse,
  PhotoFilterStatus,
  PhotoReviewAction,
  TecnicoFotoItem,
  TemplateEnhanceMode,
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

export function enhanceTecnicoPhotoAi(
  rowId: string,
  mode?: TemplateEnhanceMode
): Promise<{
  ok: boolean;
  modelUsed: string;
  usedTemplate?: boolean;
  modeUsed?: TemplateEnhanceMode;
  row: TecnicoFotoItem;
}> {
  return apiFetch(`/api/cuadrillas-fotos/${encodeURIComponent(rowId)}/mejorar-ia`, {
    method: 'POST',
    body: JSON.stringify(mode ? { mode } : {}),
  });
}

export function fetchFotoPlantilla(signal?: AbortSignal): Promise<{
  ok: boolean;
  config: FotoPlantillaConfig;
}> {
  return apiFetch('/api/cuadrillas-fotos/plantilla', { signal });
}

export function saveFotoPlantilla(payload: Partial<FotoPlantillaConfig>): Promise<{
  ok: boolean;
  config: FotoPlantillaConfig;
}> {
  return apiFetch('/api/cuadrillas-fotos/plantilla', {
    method: 'POST',
    body: JSON.stringify(payload),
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