// === SEGMENTO: TIPOS BASE DE TABLAS Y RESUMEN UNIFICADO ===
export type TelegramTableName = 'solicitudes3' | 'solicitudes2' | 'solicitudes';
export type TelegramOriginFilter = 'ALL' | TelegramTableName;
export type TelegramCargo = 'Asesor' | 'Supervisor';
export type TelegramCargoFilter = 'TODOS' | TelegramCargo;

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

// === SEGMENTO: TIPOS DE MÉTRICAS DE ASESORES Y HOMOLOGACIÓN CON CARGO ===
export interface TelegramAsesorMetric {
  asesorRaw: string;
  asesorNombre: string;
  cargo?: TelegramCargo;
  asesorHandle: string | null;
  aliases?: string[];
  isHomologado?: boolean;
  totalCasos: number;
  sharePct: number;
  aprobados: number;
  pendientes: number;
  conRespuesta: number;
  avgRespuestaSeg: number | null;
  minRespuestaSeg: number | null;
  maxRespuestaSeg: number | null;
  dentro5Min: number;
  mayor15Min: number;
  sla5MinPct: number;
}

export interface TelegramHomologacionRule {
  id: number;
  nombreRespondedor: string;
  nombreClave: string;
  nombreCorto: string;
  cargo: TelegramCargo;
  updatedAt: string;
  totalCasosBd: number;
}

export interface TelegramUnmappedAsesor {
  nombreRespondedor: string;
  totalCasos: number;
}

export interface TelegramRawResponderStat {
  nombreRespondedor: string;
  nombreClave: string;
  totalCasos: number;
}

export interface TelegramHomologacionResponse {
  ok: boolean;
  statsReady?: boolean;
  totalRules: number;
  totalNombresCortos: number;
  totalAsesores?: number;
  totalSupervisores?: number;
  nombresCortosCatalog: string[];
  unmapped: TelegramUnmappedAsesor[];
  rules: TelegramHomologacionRule[];
}

export interface TelegramHomologacionStatsResponse {
  ok: boolean;
  windowDays: number;
  countsByKey: Record<string, number>;
  rawItems: TelegramRawResponderStat[];
  unmapped: TelegramUnmappedAsesor[];
}

// === SEGMENTO: TIPOS DE TRAMOS HORARIOS, KPIS, LÍNEA DE CALOR Y TOKENS ===
export type TelegramIntervalMinutes = 60 | 30 | 15;

export interface TelegramHoraMetric {
  hora: number;
  shortLabel?: string;
  label: string;
  total: number;
  pct: number;
  atendidasAsesor: number;
  autoaprobadas: number;
  autoaprobacionPct: number;
  pendientes: number;
  sinAsesor: number;
  asesoresActivos: number;
  cargaPorAsesor: number;
  avgRespuestaSeg: number | null;
  peakRank: number | null;
}

export interface TelegramAnalyticsKpis {
  totalSolicitudes: number;
  atendidasAsesor: number;
  autoaprobadas: number;
  autoaprobacionPct: number;
  sinAsesor: number;
  asesoresActivos: number;
  avgRespuestaSeg: number | null;
  sla5MinPct: number;
  alertas15Min: number;
  peakHour: {
    hora: number;
    shortLabel?: string;
    label: string;
    total: number;
    pct: number;
  } | null;
}

export interface TelegramCargoBreakdown {
  Asesor: { personas: number; casos: number };
  Supervisor: { personas: number; casos: number };
}

export interface TelegramTecnicoTokenMetric {
  cuadrilla: string;
  partner: string;
  total: number;
  correctos: number;
  incorrectos: number;
  precisionPct: number;
}

export interface TelegramTokenStats {
  totalEvaluables: number;
  correctos: number;
  incorrectos: number;
  precisionPct: number;
  tecnicosEvaluados: number;
  tecnicos100Pct: number;
  tecnicosConError: number;
  byTecnico: TelegramTecnicoTokenMetric[];
}

export interface TelegramTokenStatsResponse {
  ok: boolean;
  tokenStats: TelegramTokenStats;
}

export interface TelegramAsesorHeatmapRow {
  asesorRaw: string;
  asesorNombre: string;
  cargo: TelegramCargo;
  isHomologado: boolean;
  totalDia: number;
  peakSlotCount: number;
  slots: Record<number, number>;
}

export interface TelegramAnalyticsResponse {
  ok: boolean;
  tzOffset: number;
  intervalMinutes?: TelegramIntervalMinutes;
  summary?: TelegramSummaryResponse;
  byCargo?: TelegramCargoBreakdown;
  kpis: TelegramAnalyticsKpis;
  byAsesor: TelegramAsesorMetric[];
  byHora: TelegramHoraMetric[];
  heatmapByAsesor?: TelegramAsesorHeatmapRow[];
}