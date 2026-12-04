import { useState, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchOperacionTecnicos } from '../services/tecnicosService';
import { CrewItem, CrewQuickFilter } from '../types/tecnicos.types';

// === SEGMENTO: HOOK DE ESTADO, CONSULTA Y FILTRADO REACTIVO EN MEMORIA ===
export function useOperacionTecnicos(params: {
  startDate: string;
  endDate: string;
  service: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger: number;
}) {
  const [debouncedQ, setDebouncedQ] = useState(params.globalSearch);
  const [quickFilter, setQuickFilter] = useState<CrewQuickFilter>('TODAS');
  const [partnerFilter, setPartnerFilter] = useState<string>('TODOS');
  const [zonaFilter, setZonaFilter] = useState<string>('TODAS');
  const [localCrewSearch, setLocalCrewSearch] = useState<string>('');
  const [layoutMode, setLayoutMode] = useState<'CARDS' | 'TABLE'>('CARDS');
  const [selectedCrew, setSelectedCrew] = useState<CrewItem | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(params.globalSearch), 300);
    return () => clearTimeout(t);
  }, [params.globalSearch]);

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

  const zonesList = useMemo(() => {
    const set = new Set<string>();
    for (const c of query.data?.crews || []) {
      if (c.zona) set.add(c.zona);
    }
    return Array.from(set).sort();
  }, [query.data]);

  const filteredCrews = useMemo(() => {
    const all = query.data?.crews || [];
    const needle = localCrewSearch.trim().toLowerCase();

    return all.filter((c) => {
      if (partnerFilter !== 'TODOS' && c.partner !== partnerFilter) return false;
      if (zonaFilter !== 'TODAS' && c.zona !== zonaFilter) return false;

      if (quickFilter === 'SIN_MOVIMIENTO' && c.estado_operativo !== 'SIN_MOVIMIENTO') return false;
      if (quickFilter === 'PARADA' && c.estado_operativo !== 'PARADA') return false;
      if (quickFilter === 'EN_EJECUCION' && c.estado_operativo !== 'EN_EJECUCION') return false;
      if (quickFilter === 'COMPLETADA' && c.estado_operativo !== 'COMPLETADA') return false;
      if (
        quickFilter === 'INCUMPLE_PRIMER_TRAMO' &&
        (c.primer_tramo_pct === null || c.primer_tramo_pct >= 100)
      ) {
        return false;
      }

      if (needle) {
        const hay = `${c.cuadrilla} ${c.partner} ${c.zona} ${c.servicios.join(' ')}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }

      return true;
    });
  }, [query.data, partnerFilter, zonaFilter, quickFilter, localCrewSearch]);

  return {
    data: query.data,
    loading: query.isFetching,
    error: query.error ? (query.error as Error).message : null,
    quickFilter,
    setQuickFilter,
    partnerFilter,
    setPartnerFilter,
    zonaFilter,
    setZonaFilter,
    zonesList,
    localCrewSearch,
    setLocalCrewSearch,
    layoutMode,
    setLayoutMode,
    filteredCrews,
    selectedCrew,
    setSelectedCrew,
  };
}