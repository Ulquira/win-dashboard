// === SEGMENTO: TIPOS SIMPLIFICADOS DE AUDITORÍA DE FOTOS DE TÉCNICOS ===
export type PhotoFilterStatus =
  | 'TODOS'
  | 'PENDIENTES_APROBAR'
  | 'SIN_FOTO'
  | 'DESAPROBADAS'
  | 'APROBADAS';

export type PhotoReviewAction = 'APROBAR' | 'DESAPROBAR' | 'DESCARTAR_MEJORA';

export interface TecnicoFotoItem {
  row_id: string;
  empresa: string;
  cuadrilla: string;
  nombre_tecnico: string;
  partner: string;
  partner_raw: string;
  telefono: string;
  documento: string;
  foto_original: string | null;
  img_mejorada: string | null;
  tiene_original: boolean;
  tiene_mejorada: boolean;
  estado_revision: 'APROBADA' | 'DESAPROBADA' | 'PENDIENTE' | 'SIN_FOTO';
  foto_aprobada: boolean | null;
  desaprueba_img: string | null;
  estado: string;
}

export interface FotosTecnicosKpis {
  total_tecnicos: number;
  pendientes_aprobar: number;
  sin_foto: number;
  desaprobadas: number;
  aprobadas: number;
}

export interface FotosTecnicosListResponse {
  ok: boolean;
  tableName: string;
  kpis: FotosTecnicosKpis;
  catalogs: {
    partners: string[];
    estados: string[];
  };
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  rows: TecnicoFotoItem[];
}

export type TemplateEnhanceMode = 'RESPETAR_ROPA_REAL' | 'HOMOLOGAR_UNIFORME_WIN';

export interface FotoPlantillaConfig {
  modelo_carnet: string | null;
  kit_logos: string | null;
  modo_uniforme: TemplateEnhanceMode;
  notas_extra: string;
  updated_at: string | null;
}