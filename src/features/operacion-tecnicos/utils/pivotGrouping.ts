import type {
  CrewItem,
  CrewOperationalState,
  EstadoSummaryItem,
  SectorEstadosItem,
} from '../types/tecnicos.types';

// === SEGMENTO: TIPOS DE ORDENAMIENTO Y GRUPOS DINÁMICOS ===
export type SortDirection = 'asc' | 'desc';

export type CrewSortField =
  | { kind: 'cuadrilla' }
  | { kind: 'partner' }
  | { kind: 'estado_op' }
  | { kind: 'total' }
  | { kind: 'prod' }
  | { kind: 'state_col'; estado: string };

export type SectorSortField =
  | { kind: 'sector' }
  | { kind: 'techs' }
  | { kind: 'total' }
  | { kind: 'sin_tec' }
  | { kind: 'fin_tec' }
  | { kind: 'eff' }
  | { kind: 'state_col'; estado: string };

export interface PartnerPivotGroup {
  partner: string;
  isUnassignedGroup: boolean;
  crewsCount: number;
  enRutaCount: number;
  paradasCount: number;
  programadasCount: number;
  sinMovCount: number;
  completadasCount: number;
  total: number;
  finalizadas: number;
  estados: Record<string, number>;
  efectividad_pct: number;
  avance_pct: number;
  primer_inicio_hm: string | null;
  ultima_actividad_hm: string | null;
  crews: CrewItem[];
}

export interface ProvinciaPivotGroup {
  provincia: string;
  sectoresCount: number;
  tecnicos_activos: number;
  total: number;
  sin_asignar: number;
  finalizadas: number;
  estados: Record<string, number>;
  ots_por_tecnico: number;
  fin_por_tecnico: number;
  efectividad_pct: number;
  sectors: SectorEstadosItem[];
}

// === SEGMENTO: HELPERS DE ETIQUETAS Y CLAVES DE ORDENAMIENTO ===
export function shortStateLabel(raw: string): string {
  const up = String(raw || '').trim().toUpperCase();
  if (up.includes('FINALIZ')) return 'Fin.';
  if (up.includes('INICIAD')) return 'Inic.';
  if (up.includes('CAMINO')) return 'Camino';
  if (up.includes('AGEND')) return 'Agend.';
  if (up.includes('PEND')) return 'Pend.';
  if (up.includes('REGEST')) return 'Regest.';
  if (up.includes('CANCEL')) return 'Canc.';
  if (up.includes('ANUL')) return 'Anul.';
  return raw.length > 10 ? `${raw.slice(0, 9)}.` : raw;
}

export function getCrewSortKeyId(field: CrewSortField): string {
  return field.kind === 'state_col' ? `state:${field.estado}` : field.kind;
}

export function getSectorSortKeyId(field: SectorSortField): string {
  return field.kind === 'state_col' ? `state:${field.estado}` : field.kind;
}

export function extractProvinciaFromSector(sectorRaw: string): string {
  const clean = String(sectorRaw || 'SIN SECTOR').trim().toUpperCase();
  if (!clean || clean === 'SIN SECTOR') return 'SIN SECTOR';
  const dashIdx = clean.indexOf('-');
  if (dashIdx > 0) {
    return clean.slice(0, dashIdx).trim() || clean;
  }
  return clean;
}

// === SEGMENTO: ORDENAMIENTO Y PIVOT DE PARTNER -> CUADRILLAS ===
function getCrewSortValue(
  c: CrewItem,
  field: CrewSortField,
  badgeLabels: Record<CrewOperationalState, string>
): string | number {
  switch (field.kind) {
    case 'cuadrilla':
      return String(c.cuadrilla || '').toLowerCase();
    case 'partner':
      return `${c.partner || ''} ${c.zona || ''}`.toLowerCase();
    case 'estado_op':
      return (badgeLabels[c.estado_operativo] || '').toLowerCase();
    case 'total':
      return Number(c.total || 0);
    case 'prod':
      return Number(c.efectividad_pct || 0);
    case 'state_col':
      return Number(c.estados?.[field.estado] || 0);
  }
}

export function sortCrewsList(
  crews: CrewItem[],
  sortField: CrewSortField | null,
  sortDir: SortDirection,
  badgeLabels: Record<CrewOperationalState, string>
): CrewItem[] {
  if (!sortField) return crews;
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...crews].sort((a, b) => {
    if (a.is_unassigned !== b.is_unassigned && sortField.kind !== 'cuadrilla') {
      return a.is_unassigned ? 1 : -1;
    }
    const va = getCrewSortValue(a, sortField, badgeLabels);
    const vb = getCrewSortValue(b, sortField, badgeLabels);
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * factor || String(a.cuadrilla).localeCompare(String(b.cuadrilla));
    }
    return String(va).localeCompare(String(vb), 'es') * factor;
  });
}

export function groupCrewsByPartner(
  crews: CrewItem[],
  allStates: EstadoSummaryItem[],
  sortField: CrewSortField | null,
  sortDir: SortDirection,
  badgeLabels: Record<CrewOperationalState, string>
): PartnerPivotGroup[] {
  const map = new Map<string, CrewItem[]>();

  for (const c of crews) {
    const key = c.partner || 'SIN PARTNER';
    const arr = map.get(key);
    if (arr) arr.push(c);
    else map.set(key, [c]);
  }

  const groups: PartnerPivotGroup[] = [];

  for (const [partner, list] of map.entries()) {
    const sortedChildren = sortCrewsList(list, sortField, sortDir, badgeLabels);
    const estadosAcc: Record<string, number> = {};
    let total = 0;
    let finalizadas = 0;
    let cerradas = 0;
    let enRutaCount = 0;
    let paradasCount = 0;
    let programadasCount = 0;
    let sinMovCount = 0;
    let completadasCount = 0;
    let minHm: string | null = null;
    let maxHm: string | null = null;
    let isUnassignedGroup = true;

    for (const c of sortedChildren) {
      if (!c.is_unassigned) isUnassignedGroup = false;
      total += Number(c.total || 0);
      finalizadas += Number(c.finalizadas || 0);
      cerradas += Number(c.finalizadas || 0) + Number(c.canceladas || 0) + Number(c.regestion || 0);

      if (c.estado_operativo === 'EN_EJECUCION' || Number(c.en_curso || 0) > 0) enRutaCount++;
      else if (c.estado_operativo === 'PARADA') paradasCount++;
      else if (c.estado_operativo === 'PROGRAMADA') programadasCount++;
      else if (c.estado_operativo === 'SIN_MOVIMIENTO') sinMovCount++;
      else if (c.estado_operativo === 'COMPLETADA') completadasCount++;

      if (c.primer_inicio_hm && (!minHm || c.primer_inicio_hm < minHm)) {
        minHm = c.primer_inicio_hm;
      }
      if (c.ultima_actividad_hm && (!maxHm || c.ultima_actividad_hm > maxHm)) {
        maxHm = c.ultima_actividad_hm;
      }

      for (const st of allStates) {
        estadosAcc[st.estado] = (estadosAcc[st.estado] || 0) + Number(c.estados?.[st.estado] || 0);
      }
    }

    groups.push({
      partner,
      isUnassignedGroup,
      crewsCount: sortedChildren.length,
      enRutaCount,
      paradasCount,
      programadasCount,
      sinMovCount,
      completadasCount,
      total,
      finalizadas,
      estados: estadosAcc,
      efectividad_pct: total > 0 ? Number(((finalizadas / total) * 100).toFixed(1)) : 0,
      avance_pct: total > 0 ? Number(((cerradas / total) * 100).toFixed(1)) : 0,
      primer_inicio_hm: minHm,
      ultima_actividad_hm: maxHm,
      crews: sortedChildren,
    });
  }

  const factor = sortDir === 'asc' ? 1 : -1;

  groups.sort((a, b) => {
    if (a.isUnassignedGroup !== b.isUnassignedGroup) {
      return a.isUnassignedGroup ? 1 : -1;
    }
    if (!sortField) {
      return b.total - a.total || b.finalizadas - a.finalizadas;
    }
    switch (sortField.kind) {
      case 'partner':
        return a.partner.localeCompare(b.partner, 'es') * factor;
      case 'cuadrilla':
        return (a.crewsCount - b.crewsCount) * factor;
      case 'estado_op':
        return (a.enRutaCount - b.enRutaCount) * factor;
      case 'total':
        return (a.total - b.total) * factor;
      case 'prod':
        return (a.efectividad_pct - b.efectividad_pct) * factor;
      case 'state_col':
        return ((a.estados[sortField.estado] || 0) - (b.estados[sortField.estado] || 0)) * factor;
    }
  });

  return groups;
}

// === SEGMENTO: ORDENAMIENTO Y PIVOT DE PROVINCIA -> SECTORES ===
function getSectorSortValue(s: SectorEstadosItem, field: SectorSortField): string | number {
  switch (field.kind) {
    case 'sector':
      return String(s.sector || '').toLowerCase();
    case 'techs':
      return Number(s.tecnicos_activos || 0);
    case 'total':
      return Number(s.total || 0);
    case 'sin_tec':
      return Number(s.sin_asignar || 0);
    case 'fin_tec':
      return Number(s.fin_por_tecnico || 0);
    case 'eff':
      return Number(s.efectividad_pct || 0);
    case 'state_col':
      return Number(s.estados?.[field.estado] || 0);
  }
}

export function sortSectorsList(
  sectors: SectorEstadosItem[],
  sortField: SectorSortField | null,
  sortDir: SortDirection
): SectorEstadosItem[] {
  if (!sortField) return sectors;
  const factor = sortDir === 'asc' ? 1 : -1;
  return [...sectors].sort((a, b) => {
    const va = getSectorSortValue(a, sortField);
    const vb = getSectorSortValue(b, sortField);
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * factor || String(a.sector).localeCompare(String(b.sector));
    }
    return String(va).localeCompare(String(vb), 'es') * factor;
  });
}

export function groupSectorsByProvincia(
  sectors: SectorEstadosItem[],
  allStates: EstadoSummaryItem[],
  sortField: SectorSortField | null,
  sortDir: SortDirection
): ProvinciaPivotGroup[] {
  const map = new Map<string, SectorEstadosItem[]>();

  for (const sec of sectors) {
    const prov = extractProvinciaFromSector(sec.sector);
    const arr = map.get(prov);
    if (arr) arr.push(sec);
    else map.set(prov, [sec]);
  }

  const groups: ProvinciaPivotGroup[] = [];

  for (const [provincia, list] of map.entries()) {
    const sortedChildren = sortSectorsList(list, sortField, sortDir);
    const estadosAcc: Record<string, number> = {};
    let tecnicos_activos = 0;
    let total = 0;
    let sin_asignar = 0;
    let finalizadas = 0;

    for (const s of sortedChildren) {
      tecnicos_activos += Number(s.tecnicos_activos || 0);
      total += Number(s.total || 0);
      sin_asignar += Number(s.sin_asignar || 0);
      finalizadas += Number(s.finalizadas || 0);

      for (const st of allStates) {
        estadosAcc[st.estado] = (estadosAcc[st.estado] || 0) + Number(s.estados?.[st.estado] || 0);
      }
    }

    const asig = Math.max(0, total - sin_asignar);

    groups.push({
      provincia,
      sectoresCount: sortedChildren.length,
      tecnicos_activos,
      total,
      sin_asignar,
      finalizadas,
      estados: estadosAcc,
      ots_por_tecnico: tecnicos_activos > 0 ? Number((asig / tecnicos_activos).toFixed(1)) : 0,
      fin_por_tecnico: tecnicos_activos > 0 ? Number((finalizadas / tecnicos_activos).toFixed(1)) : 0,
      efectividad_pct: total > 0 ? Number(((finalizadas / total) * 100).toFixed(1)) : 0,
      sectors: sortedChildren,
    });
  }

  const factor = sortDir === 'asc' ? 1 : -1;

  groups.sort((a, b) => {
    if (!sortField) return b.total - a.total;
    switch (sortField.kind) {
      case 'sector':
        return a.provincia.localeCompare(b.provincia, 'es') * factor;
      case 'techs':
        return (a.tecnicos_activos - b.tecnicos_activos) * factor;
      case 'total':
        return (a.total - b.total) * factor;
      case 'sin_tec':
        return (a.sin_asignar - b.sin_asignar) * factor;
      case 'fin_tec':
        return (a.fin_por_tecnico - b.fin_por_tecnico) * factor;
      case 'eff':
        return (a.efectividad_pct - b.efectividad_pct) * factor;
      case 'state_col':
        return ((a.estados[sortField.estado] || 0) - (b.estados[sortField.estado] || 0)) * factor;
    }
  });

  return groups;
}