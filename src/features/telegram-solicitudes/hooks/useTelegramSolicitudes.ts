import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchTelegramSummary, fetchTelegramUnifiedRows } from '../services/telegramService';

// === SEGMENTO: HOOK DE ESTADO CONECTADO A LOS FILTROS GLOBALES SUPERIORES ===
export function useTelegramSolicitudes(params: {
  startDate: string;
  endDate: string;
  globalSearch: string;
  ignoreDates: boolean;
  consultTrigger: number;
}) {
  const [estadoFilter, setEstadoFilter] = useState<string>('TODOS');
  const [tipoFilter, setTipoFilter] = useState<string>('TODOS');
  const [debouncedQ, setDebouncedQ] = useState<string>(params.globalSearch.trim());
  const [page, setPage] = useState<number>(1);
  const pageSize = 50;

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

  const updateEstado = (next: string) => {
    setEstadoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const updateTipo = (next: string) => {
    setTipoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const clearLocalPills = () => {
    setEstadoFilter('TODOS');
    setTipoFilter('TODOS');
    setPage(1);
  };

  const summaryQuery = useQuery({
    queryKey: [
      'telegramUnifiedSummary',
      params.startDate,
      params.endDate,
      params.ignoreDates,
      debouncedQ,
      params.consultTrigger,
    ],
    queryFn: ({ signal }) =>
      fetchTelegramSummary({
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        q: debouncedQ,
        refresh: params.consultTrigger > 0,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
  });

  const rowsQuery = useQuery({
    queryKey: [
      'telegramUnifiedRows',
      estadoFilter,
      tipoFilter,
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
        startDate: params.startDate,
        endDate: params.endDate,
        ignoreDates: params.ignoreDates,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
  });

  const hasLocalPills = estadoFilter !== 'TODOS' || tipoFilter !== 'TODOS';

  return {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    debouncedQ,
    page,
    setPage,
    hasLocalPills,
    clearLocalPills,
    summaryData: summaryQuery.data,
    loadingSummary: summaryQuery.isFetching,
    summaryError: summaryQuery.error ? (summaryQuery.error as Error).message : null,
    tableData: rowsQuery.data,
    loadingRows: rowsQuery.isFetching,
    rowsError: rowsQuery.error ? (rowsQuery.error as Error).message : null,
    refetchAll: () => {
      summaryQuery.refetch();
      rowsQuery.refetch();
    },
  };
}