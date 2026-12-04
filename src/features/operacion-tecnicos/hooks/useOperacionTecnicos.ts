import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchOperacionTecnicos } from '../services/tecnicosService';
import type { CrewItem, CrewQuickFilter } from '../types/tecnicos.types';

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

  // === SEGMENTO: CATÁLOGO DE SECTORES Y FILTRADO EN MEMORIA ===
  const zonesList = useMemo(() => {
    return (query.data?.bySector || []).map((s) => s.sector);
  }, [query.data]);

  const filteredCrews = useMemo(() => {
    const all = query.data?.crews || [];
    const needle = localCrewSearch.trim().toLowerCase();

    return all.filter((c) => {
      if (partnerFilter !== 'TODOS' && c.partner !== partnerFilter) return false;
      if (zonaFilter !== 'TODAS' && !c.sectores.includes(zonaFilter) && c.zona !== zonaFilter) {
        return false;
      }
      if (estadoFilter !== 'TODOS' && !(Number(c.estados?.[estadoFilter] || 0) > 0)) {
        return false;
      }

      // === SEGMENTO: FILTRO PARADA ESTRICTO (CERO EN CURSO / CAMINO / INICIADA) ===
      if (quickFilter === 'SIN_MOVIMIENTO' && c.estado_operativo !== 'SIN_MOVIMIENTO') return false;
      if (
        quickFilter === 'PARADA' &&
        (c.estado_operativo !== 'PARADA' || Number(c.en_curso || 0) > 0 || Number(c.agendadas || 0) === 0)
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
  }, [query.data, partnerFilter, zonaFilter, estadoFilter, quickFilter, localCrewSearch]);

  const filteredSectors = useMemo(() => {
    const all = query.data?.bySector || [];
    const needle = localSectorSearch.trim().toLowerCase();
    return all.filter((s) => {
      if (estadoFilter !== 'TODOS' && !(Number(s.estados?.[estadoFilter] || 0) > 0)) return false;
      if (needle && !s.sector.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [query.data, estadoFilter, localSectorSearch]);

  // === SEGMENTO: REINICIO COMPLETO DE FILTROS ===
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