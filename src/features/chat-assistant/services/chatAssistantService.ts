import { API_BASE_URL, AUTH_TOKEN_KEY, apiFetch } from '../../../config/api';
import type { RealOrder } from '../../../types/dashboard';
import type {
  ChatAssistantApiResponse,
  ChatOrderCitation,
} from '../types/chatAssistant.types';

// === SEGMENTO: CLIENTE API PARA CONSULTAS Y EXPORTACIÓN DE ASISTENTE ENRUTA ===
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

export async function downloadAssistantSearchXlsx(params: {
  title: string;
  answer?: string;
  citations: ChatOrderCitation[];
}): Promise<void> {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const response = await fetch(`${API_BASE_URL}/api/chat-assistant/export`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    throw new Error('No se pudo generar el archivo Excel.');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `Asistente_EnRuta_${stamp}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadAssistantSearchCsv(citations: ChatOrderCitation[]): void {
  if (!citations.length) return;
  const headers = [
    'Orden',
    'Ticket',
    'Cod_Segui',
    'DNI',
    'Cliente',
    'Telefono',
    'Fecha',
    'Servicio',
    'Partner',
    'Cuadrilla',
    'Sector',
    'Distrito',
    'Estado_OT',
    'SOS',
    'Gravedad',
    'Motivo_IA',
    'Responsable_IA',
    'Accion_IA',
    'Mensajes',
    'Resumen_Extracto',
  ];

  const esc = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [headers.join(';')];

  for (const c of citations) {
    lines.push(
      [
        c.orden_id,
        esc(c.ticket),
        esc(c.cod_segui || '-'),
        esc(c.documento_dni || '-'),
        esc(c.cliente),
        esc(c.telefono),
        esc(c.fecha_fmt),
        esc(c.tipo_operacion),
        esc(c.partner),
        esc(c.cuadrilla),
        esc(c.sector_operativo),
        esc(c.distrito),
        esc(c.estado_ot),
        c.es_sos ? 'SI' : 'NO',
        esc(c.gravedad || 'SIN AUDITAR'),
        esc(c.motivo_homologado || '-'),
        esc(c.responsable_quiebre || '-'),
        esc(c.accion_recomendada || '-'),
        c.num_mensajes,
        esc(c.resumen_ejecutivo || c.snippet),
      ].join(';')
    );
  }

  const blob = new Blob(['\uFEFF' + lines.join('\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Asistente_EnRuta_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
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