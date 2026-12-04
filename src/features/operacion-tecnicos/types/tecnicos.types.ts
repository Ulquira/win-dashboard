import { RealOrder } from '../../../types/dashboard';

// === SEGMENTO: TIPOS DE DOMINIO PARA OPERACIÓN TÉCNICOS ===
export type CrewOperationalState =
  | 'SIN_MOVIMIENTO'
  | 'PARADA'
  | 'EN_EJECUCION'
  | 'COMPLETADA'
  | 'SOLO_QUIEBRES';

export type CrewQuickFilter =
  | 'TODAS'
  | 'SIN_MOVIMIENTO'
  | 'PARADA'
  | 'EN_EJECUCION'
  | 'COMPLETADA'
  | 'INCUMPLE_PRIMER_TRAMO';

export interface CrewOrderSlot {
  orden_id: number;
  ticket: string;
  cliente: string;
  fecha_sol: string;
  servicio: string;
  distrito: string;
  estado_ot: string;
  bucket: 'FIN' | 'CURSO' | 'CANCEL' | 'AGEND';
  tramo: string | null;
  is_first_tramo: boolean;
  hora_llegada: string | null;
  hora_fin: string | null;
  sla_status: 'EN_TRAMO' | 'FUERA_TRAMO' | 'SIN_LLEGADA_VENCIDA' | 'EN_VENTANA' | 'SIN_TRAMO';
  desvio_min: number | null;
  ingreso_tracking: string;
}

export interface CrewItem {
  cuadrilla: string;
  partner: string;
  zona: string;
  servicios: string[];
  tiene_asistencia: boolean;
  estado_operativo: CrewOperationalState;
  motivo_parada: string | null;
  minutos_inactividad: number | null;
  primer_inicio_hm: string | null;
  ultima_actividad_hm: string | null;
  total: number;
  finalizadas: number;
  en_curso: number;
  agendadas: number;
  canceladas: number;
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
  desvio_promedio_min: number;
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
  avance_pct: number;
  primer_tramo_pct: number;
  cumplimiento_tramo_pct: number;
}

export interface TecnicosKpis {
  cuadrillas_con_carga: number;
  cuadrillas_asistencia: number;
  asistencia_pct: number;
  cuadrillas_sin_movimiento: number;
  ordenes_retenidas_sin_mov: number;
  cuadrillas_paradas: number;
  cuadrillas_en_ejecucion: number;
  cuadrillas_completadas: number;
  cuadrillas_solo_quiebres: number;
  primer_tramo_eval: number;
  primer_tramo_cumple: number;
  primer_tramo_pct: number;
  tramo_eval: number;
  tramo_cumple: number;
  tramo_fuera: number;
  tramo_vencido: number;
  cumplimiento_tramo_pct: number;
  total_asignadas: number;
  total_finalizadas: number;
  total_en_curso: number;
  total_agendadas: number;
  total_canceladas: number;
  avance_global_pct: number;
  efectividad_global_pct: number;
  prod_fin_por_cuadrilla: number;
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