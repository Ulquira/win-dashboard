import { useState, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchTelegramAnalytics,
  fetchTelegramSummary,
  fetchTelegramTokenStats,
  fetchTelegramUnifiedRows,
} from '../services/telegramService';
import type {
  TelegramCargoFilter,
  TelegramIntervalMinutes,
} from '../types/telegram.types';

// === SEGMENTO: HOOK ORQUESTADOR DE BOT TELEGRAM (ESCANEOS ESCALONADOS, CARGO Y CACHÉ COMPARTIDA) ===
export function useTelegramSolicitudes(params: {
  startDate: string;
  endDate: string;
  service: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger: number;
  enableAnalytics: boolean;
  enableTokenStats?: boolean;
  enableRows: boolean;
}) {
  const queryClient = useQueryClient();
  const [estadoFilter, setEstadoFilter] = useState<string>('TODOS');
  const [tipoFilter, setTipoFilter] = useState<string>('TODOS');
  const [asesorFilter, setAsesorFilter] = useState<string>('TODOS');
  const [cargoFilter, setCargoFilter] = useState<TelegramCargoFilter>('TODOS');
  const [horaFilter, setHoraFilter] = useState<number | null>(null);
  const [intervalMinutes, setIntervalMinutes] = useState<TelegramIntervalMinutes>(30);
  const [onlyAuto, setOnlyAuto] = useState<boolean>(false);
  const [tzOffset, setTzOffset] = useState<number>(-5);
  const [debouncedQ, setDebouncedQ] = useState<string>(params.globalSearch.trim());
  const [page, setPage] = useState<number>(1);
  const pageSize = 50;

  // === SEGMENTO: CONTROL DE REFRESH EXPLÍCITO SIN ROMPER CACHÉ EN FILTROS LOCALES ===
  const seenSumTriggerRef = useRef<number>(params.consultTrigger);
  const seenAnalyticsTriggerRef = useRef<number>(params.consultTrigger);
  const seenTokenTriggerRef = useRef<number>(params.consultTrigger);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(params.globalSearch.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [params.globalSearch]);

  useEffect(() => {
    setPage(1);
  }, [params.startDate, params.endDate, params.ignoreDates, params.consultTrigger]);

  // === SEGMENTO: MANEJADORES DE FILTROS INTERACTIVOS ===
  const updateEstado = (next: string) => {
    setEstadoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const updateTipo = (next: string) => {
    setTipoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const updateAsesor = (next: string) => {
    if (next === 'SIN_ASESOR') {
      setCargoFilter('TODOS');
    }
    setAsesorFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const updateCargo = (next: TelegramCargoFilter) => {
    setCargoFilter((prev) => {
      const resolved = next === 'TODOS' ? 'TODOS' : prev === next ? 'TODOS' : next;
      if (resolved !== 'TODOS' && asesorFilter === 'SIN_ASESOR') {
        setAsesorFilter('TODOS');
      }
      return resolved;
    });
    if (asesorFilter !== 'TODOS') {
      setAsesorFilter('TODOS');
    }
    setPage(1);
  };

  const updateHora = (next: number | null) => {
    setHoraFilter((prev) => (prev === next ? null : next));
    setPage(1);
  };

  const toggleOnlyAuto = () => {
    setOnlyAuto((prev) => !prev);
    setPage(1);
  };

  const updateIntervalMinutes = (next: TelegramIntervalMinutes) => {
    setIntervalMinutes(next);
    setHoraFilter(null);
    setPage(1);
  };

  const updateTzOffset = (offset: number) => {
    setTzOffset(offset);
    setHoraFilter(null);
    setPage(1);
  };

  const clearLocalPills = () => {
    setEstadoFilter('TODOS');
    setTipoFilter('TODOS');
    setAsesorFilter('TODOS');
    setCargoFilter('TODOS');
    setHoraFilter(null);
    setOnlyAuto(false);
    setPage(1);
  };

  const summaryQueryKey = [
    'telegramUnifiedSummary',
    params.startDate,
    params.endDate,
    params.ignoreDates,
    params.service,
    debouncedQ,
    tzOffset,
    params.consultTrigger,
  ] as const;

  // 1. Consulta principal de Gráficos + Resumen unificado (1 solo escaneo SQL en pestaña Gráficos)
  const analyticsQuery = useQuery({
    queryKey: [
      'telegramAnalytics',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      params.service,
      debouncedQ,
      estadoFilter,
      tipoFilter,
      asesorFilter,
      cargoFilter,
      horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      params.consultTrigger,
    ],
    queryFn: async ({ signal }) => {
      const shouldRefresh = params.consultTrigger > seenAnalyticsTriggerRef.current;
      seenAnalyticsTriggerRef.current = params.consultTrigger;
      const res = await fetchTelegramAnalytics({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        service: params.service,
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
        cargo: cargoFilter,
        hora: horaFilter,
        intervalMinutes,
        onlyAuto,
        tzOffset,
        refresh: shouldRefresh,
        signal,
      });
      if (res?.summary) {
        queryClient.setQueryData(summaryQueryKey, res.summary);
      }
      return res;
    },
    enabled: params.enableAnalytics,
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
    retry: 1,
  });

  // 2. Resumen independiente cuando el usuario está en Datos u Homologación
  const summaryQuery = useQuery({
    queryKey: summaryQueryKey,
    queryFn: ({ signal }) => {
      const shouldRefresh = params.consultTrigger > seenSumTriggerRef.current;
      seenSumTriggerRef.current = params.consultTrigger;
      return fetchTelegramSummary({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        service: params.service,
        tzOffset,
        refresh: shouldRefresh,
        signal,
      });
    },
    enabled: !params.enableAnalytics || Boolean(analyticsQuery.isError),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
    retry: 1,
  });

  // 3. Validación de Token escalonada detrás de analytics
  const effectiveTokenIntervalKey = horaFilter !== null ? intervalMinutes : 0;
  const effectiveTokenTzKey = horaFilter !== null ? tzOffset : 0;

  const tokenStatsQuery = useQuery({
    queryKey: [
      'telegramTokenStats',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      params.service,
      debouncedQ,
      estadoFilter,
      tipoFilter,
      asesorFilter,
      cargoFilter,
      horaFilter,
      effectiveTokenIntervalKey,
      onlyAuto,
      effectiveTokenTzKey,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) => {
      const shouldRefresh = params.consultTrigger > seenTokenTriggerRef.current;
      seenTokenTriggerRef.current = params.consultTrigger;
      return fetchTelegramTokenStats({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        service: params.service,
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
        cargo: cargoFilter,
        hora: horaFilter,
        intervalMinutes,
        onlyAuto,
        tzOffset,
        refresh: shouldRefresh,
        signal,
      });
    },
    enabled:
      (params.enableTokenStats ?? params.enableAnalytics) &&
      (Boolean(analyticsQuery.data) || Boolean(analyticsQuery.isError)),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 120,
    retry: 1,
  });

  // 4. Listado paginado de Base de Datos (TOP 51)
  const rowsQuery = useQuery({
    queryKey: [
      'telegramUnifiedRows',
      params.service,
      estadoFilter,
      tipoFilter,
      asesorFilter,
      cargoFilter,
      horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      params.startDate,
      params.endDate,
      params.ignoreDates,
      page,
      pageSize,
      debouncedQ,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) =>
      fetchTelegramUnifiedRows({
        origen: 'ALL',
        page,
        pageSize,
        q: debouncedQ,
        service: params.service,
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
        cargo: cargoFilter,
        hora: horaFilter,
        intervalMinutes,
        onlyAuto,
        tzOffset,
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        signal,
      }),
    enabled: params.enableRows,
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
    retry: 1,
  });

  const hasLocalPills =
    estadoFilter !== 'TODOS' ||
    tipoFilter !== 'TODOS' ||
    asesorFilter !== 'TODOS' ||
    cargoFilter !== 'TODOS' ||
    horaFilter !== null ||
    onlyAuto;

  const resolvedSummary = analyticsQuery.data?.summary ?? summaryQuery.data;
  const resolvedLoadingSummary = params.enableAnalytics
    ? analyticsQuery.isFetching && !resolvedSummary
    : summaryQuery.isFetching;

  return {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    asesorFilter,
    updateAsesor,
    cargoFilter,
    updateCargo,
    horaFilter,
    updateHora,
    intervalMinutes,
    updateIntervalMinutes,
    onlyAuto,
    toggleOnlyAuto,
    tzOffset,
    updateTzOffset,
    debouncedQ,
    page,
    setPage,
    hasLocalPills,
    clearLocalPills,
    summaryData: resolvedSummary,
    loadingSummary: resolvedLoadingSummary,
    summaryError: summaryQuery.error ? (summaryQuery.error as Error).message : null,
    analyticsData: analyticsQuery.data,
    loadingAnalytics: analyticsQuery.isFetching,
    analyticsError: analyticsQuery.error ? (analyticsQuery.error as Error).message : null,
    tokenStatsData: tokenStatsQuery.data,
    loadingTokenStats:
      tokenStatsQuery.isFetching || (params.enableAnalytics && analyticsQuery.isLoading),
    tableData: rowsQuery.data,
    loadingRows: rowsQuery.isFetching,
    rowsError: rowsQuery.error ? (rowsQuery.error as Error).message : null,
    refetchAll: () => {
      if (params.enableAnalytics) {
        analyticsQuery.refetch();
        tokenStatsQuery.refetch();
      } else {
        summaryQuery.refetch();
      }
      if (params.enableRows) rowsQuery.refetch();
    },
  };
}