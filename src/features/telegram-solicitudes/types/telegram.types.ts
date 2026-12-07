// === SEGMENTO: TIPOS DEL MÓDULO SOLICITUDES TELEGRAM ===
export type TelegramTableName = 'solicitudes3' | 'solicitudes2' | 'solicitudes';

export interface TelegramColumnMeta {
  name: string;
  dataType: string;
  nullable?: string;
}

export interface TelegramTableSummary {
  table: TelegramTableName;
  exists: boolean;
  total: number;
  columns: TelegramColumnMeta[];
  error: string | null;
}

export interface TelegramSummaryResponse {
  ok: boolean;
  server: string;
  database: string;
  tables: TelegramTableSummary[];
}

export interface TelegramTableDataResponse {
  ok: boolean;
  table: TelegramTableName;
  columns: TelegramColumnMeta[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  rows: Record<string, any>[];
}