import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchTelegramSummary, fetchTelegramUnifiedRows } from '../services/telegramService';

// === SEGMENTO: HOOK DE ESTADO SOBRE LA BASE PRINCIPAL UNIFICADA ===
export function useTelegramSolicitudes() {
  const [estadoFilter, setEstadoFilter] = useState<string>('TODOS');
  const [tipoFilter, setTipoFilter] = useState<string>('TODOS');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedQ, setDebouncedQ] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const pageSize = 50;

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const updateEstado = (next: string) => {
    setEstadoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const updateTipo = (next: string) => {
    setTipoFilter((prev) => (prev === next ? 'TODOS' : next));
    setPage(1);
  };

  const clearFilters = () => {
    setEstadoFilter('TODOS');
    setTipoFilter('TODOS');
    setStartDate('');
    setEndDate('');
    setSearchInput('');
    setDebouncedQ('');
    setPage(1);
  };

  const summaryQuery = useQuery({
    queryKey: ['telegramUnifiedSummary'],
    queryFn: ({ signal }) => fetchTelegramSummary(false, signal),
    staleTime: 1000 * 60 * 3,
  });

  const rowsQuery = useQuery({
    queryKey: [
      'telegramUnifiedRows',
      estadoFilter,
      tipoFilter,
      startDate,
      endDate,
      page,
      pageSize,
      debouncedQ,
    ],
    queryFn: ({ signal }) =>
      fetchTelegramUnifiedRows({
        origen: 'ALL',
        page,
        pageSize,
        q: debouncedQ,
        estado: estadoFilter,
        tipoSolicitud: tipoFilter,
        startDate,
        endDate,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60 * 2,
  });

  const hasActiveFilters =
    estadoFilter !== 'TODOS' ||
    tipoFilter !== 'TODOS' ||
    Boolean(startDate && endDate) ||
    Boolean(searchInput.trim());

  return {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    searchInput,
    setSearchInput,
    page,
    setPage,
    hasActiveFilters,
    clearFilters,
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