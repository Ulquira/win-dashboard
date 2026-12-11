// === SEGMENTO: TIPOS DEL PANEL ASISTENTE ENRUTA ===
export interface ChatOrderCitation {
  orden_id: number;
  ticket: string;
  cod_segui?: string;
  documento_dni?: string;
  cliente: string;
  telefono: string;
  fecha_fmt: string;
  tipo_operacion: string;
  sector_operativo: string;
  distrito: string;
  partner: string;
  cuadrilla: string;
  estado_ot: string;
  gravedad: string | null;
  motivo_homologado: string | null;
  responsable_quiebre: string | null;
  accion_recomendada: string | null;
  resumen_ejecutivo: string | null;
  es_sos: boolean;
  num_mensajes: number;
  snippet: string;
}

export interface ChatAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  promptRef?: string;
  timestamp: string;
  citations?: ChatOrderCitation[];
  toolsUsed?: string[];
}

export interface ChatAssistantApiResponse {
  ok: boolean;
  answer: string;
  citations: ChatOrderCitation[];
  toolsUsed: string[];
  error?: string;
}