import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchOperacionTecnicos } from '../services/tecnicosService';
import type {
  CrewItem,
  CrewQuickFilter,
  EstadoSummaryItem,
  SectorEstadosItem,
  TecnicosKpis,
} from '../types/tecnicos.types';

// === SEGMENTO: HELPER PARA IDENTIFICAR ESTADO REGESTIÓN ===
function isRegestionState(estadoName: string, category?: string): boolean {
  if (category === 'REGESTION') return true;
  const norm = String(estadoName || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return norm.includes('regest');
}

// === SEGMENTO: ESTADO LOCAL Y PARÁMETROS DEL HOOK ===
export function useOperacionTecnicos(params: {
  startDate: string;
  endDate: string;
  service: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger: number;
}) {
  const [debouncedQ, setDebouncedQ] = useState<string>(params.globalSearch);
  const [includeRegestion, setIncludeRegestion] = useState<boolean>(true);
  const [quickFilter, setQuickFilter] = useState<CrewQuickFilter>('TODAS');
  const [estadoFilter, setEstadoFilter] = useState<string>('TODOS');
  const [partnerFilter, setPartnerFilter] = useState<string>('TODOS');
  const [zonaFilter, setZonaFilter] = useState<string>('TODAS');
  const [localCrewSearch, setLocalCrewSearch] = useState<string>('');
  const [localSectorSearch, setLocalSectorSearch] = useState<string>('');
  const [layoutMode, setLayoutMode] = useState<'TABLE' | 'CARDS'>('TABLE');
  const [selectedCrew, setSelectedCrew] = useState<CrewItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(params.globalSearch), 300);
    return () => clearTimeout(t);
  }, [params.globalSearch]);

  // === SEGMENTO: CONSULTA REACT QUERY AL BACKEND DE TÉCNICOS ===
  const query = useQuery({
    queryKey: [
      'operacionTecnicos',
      params.startDate,
      params.endDate,
      params.service,
      debouncedQ,
      params.ignoreDates,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) =>
      fetchOperacionTecnicos({
        startDate: params.startDate,
        endDate: params.endDate,
        service: params.service,
        q: debouncedQ,
        ignoreDates: params.ignoreDates,
        refresh: params.consultTrigger > 0,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 45,
  });

  // === SEGMENTO: RECÁLCULO DINÁMICO CON / SIN ESTADO REGESTIÓN ===
  const computed = useMemo(() => {
    const raw = query.data;
    if (!raw) {
      return {
        kpis: undefined as TecnicosKpis | undefined,
        allStates: [] as EstadoSummaryItem[],
        bySector: [] as SectorEstadosItem[],
        crews: [] as CrewItem[],
        regestionCount: 0,
      };
    }

    const regestionStatesSet = new Set<string>();
    let totalRegestionDetected = 0;

    for (const st of raw.allStates || []) {
      if (isRegestionState(st.estado, st.category)) {
        regestionStatesSet.add(st.estado);
        totalRegestionDetected += Number(st.total || 0);
      }
    }

    if (includeRegestion) {
      return {
        kpis: raw.kpis,
        allStates: raw.allStates || [],
        bySector: raw.bySector || [],
        crews: raw.crews || [],
        regestionCount: totalRegestionDetected,
      };
    }

    // Filtrar estados que no sean Regestión
    const baseStates = (raw.allStates || []).filter(
      (st) => !regestionStatesSet.has(st.estado) && !isRegestionState(st.estado, st.category)
    );

    // Recalcular cuadrillas sin órdenes ni estados de Regestión
    const nextCrews: CrewItem[] = (raw.crews || []).map((c) => {
      const nextEstados: Record<string, number> = {};
      let excludedReg = 0;

      for (const [k, v] of Object.entries(c.estados || {})) {
        const num = Number(v || 0);
        if (regestionStatesSet.has(k) || isRegestionState(k)) {
          excludedReg += num;
        } else {
          nextEstados[k] = num;
        }
      }

      const crewReg = Math.max(Number(c.regestion || 0), excludedReg);
      const nextTotal = Math.max(0, Number(c.total || 0) - crewReg);
      const nextFin = Number(c.finalizadas || 0);
      const nextCancel = Number(c.canceladas || 0);
      const cerradas = nextFin + nextCancel;

      const nextAvance = nextTotal > 0 ? Number(((cerradas / nextTotal) * 100).toFixed(1)) : 0;
      const nextEfectividad = nextTotal > 0 ? Number(((nextFin / nextTotal) * 100).toFixed(1)) : 0;
      const nextOrdenes = (c.ordenes || []).filter(
        (o) => !isRegestionState(o.estado_ot, o.category)
      );

      return {
        ...c,
        total: nextTotal,
        regestion: 0,
        estados: nextEstados,
        avance_pct: nextAvance,
        efectividad_pct: nextEfectividad,
        ordenes: nextOrdenes,
      };
    });

    // Recalcular sectores sin Regestión
    const nextSectors: SectorEstadosItem[] = (raw.bySector || []).map((sec) => {
      const nextEstados: Record<string, number> = {};
      let excludedSecReg = 0;

      for (const [k, v] of Object.entries(sec.estados || {})) {
        const num = Number(v || 0);
        if (regestionStatesSet.has(k) || isRegestionState(k)) {
          excludedSecReg += num;
        } else {
          nextEstados[k] = num;
        }
      }

      const secReg = Math.max(Number(sec.regestion || 0), excludedSecReg);
      const nextSecTotal = Math.max(0, Number(sec.total || 0) - secReg);
      const nextSecFin = Number(sec.finalizadas || 0);
      const tecAct = Number(sec.tecnicos_activos || 0);
      const asigSinReg = Math.max(0, nextSecTotal - Number(sec.sin_asignar || 0));

      return {
        ...sec,
        total: nextSecTotal,
        regestion: 0,
        estados: nextEstados,
        ots_por_tecnico: tecAct > 0 ? Number((asigSinReg / tecAct).toFixed(1)) : 0,
        fin_por_tecnico: tecAct > 0 ? Number((nextSecFin / tecAct).toFixed(1)) : 0,
        efectividad_pct:
          nextSecTotal > 0 ? Number(((nextSecFin / nextSecTotal) * 100).toFixed(1)) : 0,
      };
    });

    // Recalcular totales globales y porcentajes de allStates
    const totalOtsSinReg = nextSectors.reduce((acc, s) => acc + Number(s.total || 0), 0);
    const sinAsignarSinReg = nextSectors.reduce((acc, s) => acc + Number(s.sin_asignar || 0), 0);
    const asignadasSinReg = Math.max(0, totalOtsSinReg - sinAsignarSinReg);
    const finSinReg = nextSectors.reduce((acc, s) => acc + Number(s.finalizadas || 0), 0);
    const cursoSinReg = nextSectors.reduce((acc, s) => acc + Number(s.en_curso || 0), 0);
    const pendSinReg = nextSectors.reduce((acc, s) => acc + Number(s.pendientes || 0), 0);
    const cancelSinReg = nextSectors.reduce((acc, s) => acc + Number(s.canceladas || 0), 0);
    const tecConCarga = Number(raw.kpis?.cuadrillas_con_carga || 0);

    const nextAllStates: EstadoSummaryItem[] = baseStates.map((st) => ({
      ...st,
      pct: totalOtsSinReg > 0 ? Number(((st.total / totalOtsSinReg) * 100).toFixed(1)) : 0,
    }));

    const nextKpis: TecnicosKpis | undefined = raw.kpis
      ? {
          ...raw.kpis,
          total_ordenes: totalOtsSinReg,
          ordenes_asignadas: asignadasSinReg,
          ordenes_sin_asignar: sinAsignarSinReg,
          total_finalizadas: finSinReg,
          total_en_curso: cursoSinReg,
          total_agendadas: pendSinReg,
          total_regestion: 0,
          total_canceladas: cancelSinReg,
          efectividad_global_pct:
            totalOtsSinReg > 0 ? Number(((finSinReg / totalOtsSinReg) * 100).toFixed(1)) : 0,
          avance_global_pct:
            totalOtsSinReg > 0
              ? Number((((finSinReg + cancelSinReg) / totalOtsSinReg) * 100).toFixed(1))
              : 0,
          prod_carga_por_tecnico:
            tecConCarga > 0 ? Number((asignadasSinReg / tecConCarga).toFixed(1)) : 0,
          prod_fin_por_tecnico:
            tecConCarga > 0 ? Number((finSinReg / tecConCarga).toFixed(1)) : 0,
        }
      : undefined;

    return {
      kpis: nextKpis,
      allStates: nextAllStates,
      bySector: nextSectors,
      crews: nextCrews,
      regestionCount: totalRegestionDetected,
    };
  }, [query.data, includeRegestion]);

  // Si el usuario desactiva Regestión mientras tenía un estado de regestión seleccionado, limpiar ese filtro
  useEffect(() => {
    if (!includeRegestion && estadoFilter !== 'TODOS' && isRegestionState(estadoFilter)) {
      setEstadoFilter('TODOS');
    }
  }, [includeRegestion, estadoFilter]);

  // === SEGMENTO: CATÁLOGO DE SECTORES Y FILTRADO EN MEMORIA ===
  const zonesList = useMemo(() => {
    return computed.bySector.map((s) => s.sector);
  }, [computed.bySector]);

  const filteredCrews = useMemo(() => {
    const all = computed.crews;
    const needle = localCrewSearch.trim().toLowerCase();

    return all.filter((c) => {
      if (partnerFilter !== 'TODOS' && c.partner !== partnerFilter) return false;
      if (zonaFilter !== 'TODAS' && !c.sectores.includes(zonaFilter) && c.zona !== zonaFilter) {
        return false;
      }
      if (estadoFilter !== 'TODOS' && !(Number(c.estados?.[estadoFilter] || 0) > 0)) {
        return false;
      }

      // === SEGMENTO: FILTROS OPERATIVOS INCLUYENDO PROGRAMADAS EN ESPERA DE TRAMO ===
      if (quickFilter === 'SIN_MOVIMIENTO' && c.estado_operativo !== 'SIN_MOVIMIENTO') return false;
      if (quickFilter === 'PROGRAMADA' && c.estado_operativo !== 'PROGRAMADA') return false;
      if (
        quickFilter === 'PARADA' &&
        (c.estado_operativo !== 'PARADA' ||
          Number(c.en_curso || 0) > 0 ||
          Number(c.agendadas || 0) === 0)
      ) {
        return false;
      }
      if (
        quickFilter === 'EN_EJECUCION' &&
        c.estado_operativo !== 'EN_EJECUCION' &&
        Number(c.en_curso || 0) === 0
      ) {
        return false;
      }
      if (quickFilter === 'COMPLETADA' && c.estado_operativo !== 'COMPLETADA') return false;
      if (quickFilter === 'SIN_ASIGNAR' && !c.is_unassigned) return false;

      if (needle) {
        const hay = `${c.cuadrilla} ${c.partner} ${c.zona} ${c.servicios.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });
  }, [computed.crews, partnerFilter, zonaFilter, estadoFilter, quickFilter, localCrewSearch]);

  const filteredSectors = useMemo(() => {
    const all = computed.bySector;
    const needle = localSectorSearch.trim().toLowerCase();
    return all.filter((s) => {
      if (estadoFilter !== 'TODOS' && !(Number(s.estados?.[estadoFilter] || 0) > 0)) return false;
      if (needle && !s.sector.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [computed.bySector, estadoFilter, localSectorSearch]);

  const resetAllLocalFilters = () => {
    setQuickFilter('TODAS');
    setEstadoFilter('TODOS');
    setPartnerFilter('TODOS');
    setZonaFilter('TODAS');
    setLocalCrewSearch('');
    setLocalSectorSearch('');
  };

  return {
    data: query.data,
    kpis: computed.kpis,
    allStates: computed.allStates,
    regestionCount: computed.regestionCount,
    includeRegestion,
    setIncludeRegestion,
    loading: query.isFetching,
    error: query.error ? (query.error as Error).message : null,
    quickFilter,
    setQuickFilter,
    estadoFilter,
    setEstadoFilter,
    partnerFilter,
    setPartnerFilter,
    zonaFilter,
    setZonaFilter,
    zonesList,
    localCrewSearch,
    setLocalCrewSearch,
    localSectorSearch,
    setLocalSectorSearch,
    layoutMode,
    setLayoutMode,
    filteredCrews,
    filteredSectors,
    selectedCrew,
    setSelectedCrew,
    resetAllLocalFilters,
  };
}