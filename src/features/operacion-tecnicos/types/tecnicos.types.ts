import { RealOrder } from '../../../types/dashboard';

// === SEGMENTO: TIPOS DE PRODUCTIVIDAD DE TÉCNICOS Y SECTORES (TODOS LOS ESTADOS, CERO WSP) ===
export type EstadoCategory = 'FIN' | 'CURSO' | 'PEND' | 'REGESTION' | 'CANCEL';

// === SEGMENTO: ESTADOS OPERATIVOS CON SOPORTE PARA TRAMO FUTURO (PROGRAMADA) ===
export type CrewOperationalState =
  | 'SIN_MOVIMIENTO'
  | 'PARADA'
  | 'PROGRAMADA'
  | 'EN_EJECUCION'
  | 'COMPLETADA'
  | 'SOLO_QUIEBRES'
  | 'SIN_ASIGNAR';

export type CrewQuickFilter =
  | 'TODAS'
  | 'SIN_MOVIMIENTO'
  | 'PARADA'
  | 'PROGRAMADA'
  | 'EN_EJECUCION'
  | 'COMPLETADA'
  | 'SIN_ASIGNAR';

export interface EstadoSummaryItem {
  estado: string;
  category: EstadoCategory;
  total: number;
  pct: number;
  tecnicos_involucrados: number;
}

export interface SectorEstadosItem {
  sector: string;
  tecnicos_activos: number;
  total: number;
  sin_asignar: number;
  finalizadas: number;
  en_curso: number;
  pendientes: number;
  regestion: number;
  canceladas: number;
  ots_por_tecnico: number;
  fin_por_tecnico: number;
  efectividad_pct: number;
  estados: Record<string, number>;
}

export interface CrewOrderSlot {
  orden_id: number;
  ticket: string;
  cliente: string;
  fecha_sol: string;
  servicio: string;
  sector: string;
  distrito: string;
  estado_ot: string;
  category: EstadoCategory;
  motivo_fin: string | null;
  tramo: string | null;
  is_first_tramo: boolean;
  hora_llegada: string | null;
  hora_fin: string | null;
  sla_status: 'EN_TRAMO' | 'FUERA_TRAMO' | 'SIN_LLEGADA_VENCIDA' | 'EN_VENTANA' | 'SIN_TRAMO';
  desvio_min: number | null;
}

export interface CrewItem {
  cuadrilla: string;
  is_unassigned: boolean;
  partner: string;
  zona: string;
  sectores: string[];
  servicios: string[];
  tiene_asistencia: boolean;
  estado_operativo: CrewOperationalState;
  motivo_parada: string | null;
  minutos_inactividad: number | null;
  minutos_en_estado?: number | null;
  tiempo_estado_label?: string | null;
  primer_inicio_hm: string | null;
  ultima_actividad_hm: string | null;
  total: number;
  finalizadas: number;
  en_curso: number;
  agendadas: number;
  regestion: number;
  canceladas: number;
  estados: Record<string, number>;
  avance_pct: number;
  efectividad_pct: number;
  primer_tramo_total: number;
  primer_tramo_cumple: number;
  primer_tramo_pct: number | null;
  tramo_evaluables: number;
  tramo_cumple: number;
  tramo_fuera: number;
  tramo_vencido: number;
  tramo_pct: number | null;
  ordenes: CrewOrderSlot[];
}

export interface TramoSummaryItem {
  tramo: string;
  isFirstTramo: boolean;
  total: number;
  en_tramo: number;
  fuera_tramo: number;
  vencidas: number;
  en_ventana: number;
  cumplimiento_pct: number;
}

export interface PartnerCrewSummary {
  partner: string;
  cuadrillas_carga: number;
  asistencia: number;
  asistencia_pct: number;
  sin_movimiento: number;
  paradas: number;
  en_ejecucion: number;
  completadas: number;
  total_ordenes: number;
  finalizadas: number;
  ots_por_tecnico: number;
  fin_por_tecnico: number;
  avance_pct: number;
  primer_tramo_pct: number;
  cumplimiento_tramo_pct: number;
}

export interface TecnicosKpis {
  total_ordenes: number;
  ordenes_asignadas: number;
  ordenes_sin_asignar: number;
  cuadrillas_con_carga: number;
  cuadrillas_asistencia: number;
  asistencia_pct: number;
  partners_activos: number;
  sectores_activos: number;
  cuadrillas_sin_movimiento: number;
  ordenes_retenidas_sin_mov: number;
  cuadrillas_paradas: number;
  cuadrillas_programadas: number;
  cuadrillas_en_ejecucion: number;
  cuadrillas_completadas: number;
  cuadrillas_solo_quiebres: number;
  total_finalizadas: number;
  total_en_curso: number;
  total_agendadas: number;
  total_regestion: number;
  total_canceladas: number;
  efectividad_global_pct: number;
  avance_global_pct: number;
  prod_carga_por_tecnico: number;
  prod_fin_por_tecnico: number;
  primer_tramo_eval: number;
  primer_tramo_cumple: number;
  primer_tramo_pct: number;
  tramo_eval: number;
  tramo_cumple: number;
  tramo_fuera: number;
  tramo_vencido: number;
  cumplimiento_tramo_pct: number;
}

export interface TecnicosOperacionResponse {
  ok: boolean;
  meta: {
    effectiveStartDate: string;
    effectiveEndDate: string;
    rangeClamped: boolean;
    limaHoraCorte: string;
    ordenesSinCuadrilla: number;
    timestampVerifiedCount: number;
  };
  kpis: TecnicosKpis;
  allStates: EstadoSummaryItem[];
  bySector: SectorEstadosItem[];
  byTramo: TramoSummaryItem[];
  byPartner: PartnerCrewSummary[];
  crews: CrewItem[];
}

export interface OperacionTecnicosViewProps {
  startDate: string;
  endDate: string;
  service: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger?: number;
  onSelectOrder?: (order: RealOrder) => void;
}

export interface OperacionTecnicosViewProps {
  startDate: string;
  endDate: string;
  service: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger?: number;
  onSelectOrder?: (order: RealOrder) => void;
}