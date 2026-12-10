// === SEGMENTO: TIPOS DEL MÓDULO UNIFICADO Y DESGLOSE DE ORDEN TELEGRAM ===
export type TelegramTableName = 'solicitudes3' | 'solicitudes2' | 'solicitudes';
export type TelegramOriginFilter = 'ALL' | TelegramTableName;

export interface TelegramColumnMeta {
  name: string;
  dataType: string;
}

export interface TelegramTableSummary {
  table: TelegramTableName;
  exists: boolean;
  total: number;
  columnsCount: number;
}

export interface TelegramCountBucket {
  label: string;
  total: number;
}

export interface TelegramSummaryResponse {
  ok: boolean;
  server: string;
  database: string;
  unifiedTotal: number;
  unifiedColumns: TelegramColumnMeta[];
  tables: TelegramTableSummary[];
  byEstado: TelegramCountBucket[];
  byTipoSolicitud: TelegramCountBucket[];
}

export interface TelegramUnifiedDataResponse {
  ok: boolean;
  origen: TelegramOriginFilter;
  columns: TelegramColumnMeta[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  rows: Record<string, any>[];
}

export interface TelegramByOrderResponse {
  ok: boolean;
  ordenId: number;
  rows: Record<string, any>[];
}