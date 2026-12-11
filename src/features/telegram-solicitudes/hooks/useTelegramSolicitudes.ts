import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchTelegramAnalytics,
  fetchTelegramSummary,
  fetchTelegramTokenStats,
  fetchTelegramUnifiedRows,
} from '../services/telegramService';
import type { TelegramIntervalMinutes } from '../types/telegram.types';

// === SEGMENTO: HOOK ORQUESTADOR DE BOT TELEGRAM (CARGA PARALELA Y CACHÉ REAL) ===
export function useTelegramSolicitudes(params: {
  startDate: string;
  endDate: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger: number;
  enableAnalytics: boolean;
  enableRows: boolean;
}) {
  const [estadoFilter, setEstadoFilter] = useState<string>('TODOS');
  const [tipoFilter, setTipoFilter] = useState<string>('TODOS');
  const [asesorFilter, setAsesorFilter] = useState<string>('TODOS');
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
    setAsesorFilter((prev) => (prev === next ? 'TODOS' : next));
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
    setHoraFilter(null);
    setOnlyAuto(false);
    setPage(1);
  };

  // === SEGMENTO: CONSULTAS REACT QUERY (RESUMEN, GRÁFICOS, TOKENS Y TABLA) ===
  const summaryQuery = useQuery({
    queryKey: [
      'telegramUnifiedSummary',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      debouncedQ,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) => {
      const shouldRefresh = params.consultTrigger > seenSumTriggerRef.current;
      seenSumTriggerRef.current = params.consultTrigger;
      return fetchTelegramSummary({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        refresh: shouldRefresh,
        signal,
      });
    },
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
  });

  const analyticsQuery = useQuery({
    queryKey: [
      'telegramAnalytics',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      debouncedQ,
      estadoFilter,
      tipoFilter,
      asesorFilter,
      horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) => {
      const shouldRefresh = params.consultTrigger > seenAnalyticsTriggerRef.current;
      seenAnalyticsTriggerRef.current = params.consultTrigger;
      return fetchTelegramAnalytics({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
        hora: horaFilter,
        intervalMinutes,
        onlyAuto,
        tzOffset,
        refresh: shouldRefresh,
        signal,
      });
    },
    enabled: params.enableAnalytics,
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
  });

  const tokenStatsQuery = useQuery({
    queryKey: [
      'telegramTokenStats',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      debouncedQ,
      estadoFilter,
      tipoFilter,
      asesorFilter,
      horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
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
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
        hora: horaFilter,
        intervalMinutes,
        onlyAuto,
        tzOffset,
        refresh: shouldRefresh,
        signal,
      });
    },
    enabled: params.enableAnalytics,
    placeholderData: (prev) => prev,
    staleTime: 1000 * 120,
  });

  const rowsQuery = useQuery({
    queryKey: [
      'telegramUnifiedRows',
      estadoFilter,
      tipoFilter,
      asesorFilter,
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
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        asesor: asesorFilter,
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
  });

  const hasLocalPills =
    estadoFilter !== 'TODOS' ||
    tipoFilter !== 'TODOS' ||
    asesorFilter !== 'TODOS' ||
    horaFilter !== null ||
    onlyAuto;

  // === SEGMENTO: RETORNO DEL HOOK ===
  return {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    asesorFilter,
    updateAsesor,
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
    summaryData: summaryQuery.data,
    loadingSummary: summaryQuery.isFetching,
    summaryError: summaryQuery.error ? (summaryQuery.error as Error).message : null,
    analyticsData: analyticsQuery.data,
    loadingAnalytics: analyticsQuery.isFetching,
    tokenStatsData: tokenStatsQuery.data,
    loadingTokenStats: tokenStatsQuery.isFetching,
    tableData: rowsQuery.data,
    loadingRows: rowsQuery.isFetching,
    rowsError: rowsQuery.error ? (rowsQuery.error as Error).message : null,
    refetchAll: () => {
      summaryQuery.refetch();
      if (params.enableAnalytics) {
        analyticsQuery.refetch();
        tokenStatsQuery.refetch();
      }
      if (params.enableRows) rowsQuery.refetch();
    },
  };
}