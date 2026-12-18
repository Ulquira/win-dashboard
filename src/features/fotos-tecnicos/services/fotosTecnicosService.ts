import { apiFetch, API_BASE_URL, AUTH_TOKEN_KEY } from '../../../config/api';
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
  refresh?: boolean;
  signal?: AbortSignal;
}): Promise<FotosTecnicosListResponse> {
  const sp = new URLSearchParams({
    q: params.q,
    partner: params.partner,
    estado: params.estado,
    photoStatus: params.photoStatus,
    page: String(params.page),
    pageSize: String(params.pageSize || 12),
    refresh: params.refresh ? 'true' : 'false',
  });

  return apiFetch<FotosTecnicosListResponse>(`/api/cuadrillas-fotos?${sp.toString()}`, {
    signal: params.signal,
  });
}

export function fetchTecnicoFotoDetail(
  rowId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; row: TecnicoFotoItem }> {
  return apiFetch(`/api/cuadrillas-fotos/${encodeURIComponent(rowId)}`, { signal });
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

// === SEGMENTO: DESCARGA BINARIA EXCEL DE TÉCNICOS A REGULARIZAR ===
export async function downloadRegularizacionFotosExcel(params: {
  q: string;
  partner: string;
  estado: string;
}): Promise<void> {
  const sp = new URLSearchParams({
    q: params.q,
    partner: params.partner,
    estado: params.estado,
  });

  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const url = `${API_BASE_URL}/api/cuadrillas-fotos/export-regularizacion?${sp.toString()}`;

  const resp = await fetch(url, {
    method: 'GET',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });

  if (!resp.ok) {
    let errMsg = `HTTP ${resp.status}`;
    try {
      const errJson = await resp.json();
      if (errJson?.error) errMsg = errJson.error;
    } catch {
      // Ignorar si no es JSON
    }
    throw new Error(errMsg);
  }

  const blob = await resp.blob();
  const objUrl = URL.createObjectURL(blob);
  const stamp = new Date().toLocaleDateString('en-CA');
  const link = document.createElement('a');
  link.href = objUrl;
  link.download = `Regularizacion_Fotos_Tecnicos_${stamp}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objUrl);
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