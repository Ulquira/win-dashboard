import { useState, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchTelegramSummary, fetchTelegramTableRows } from '../services/telegramService';
import type { TelegramTableName } from '../types/telegram.types';

// === SEGMENTO: HOOK DE ESTADO Y CONSULTAS PARA SOLICITUDES TELEGRAM ===
export function useTelegramSolicitudes() {
  const [activeTable, setActiveTable] = useState<TelegramTableName>('solicitudes3');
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

  const handleSelectTable = (tbl: TelegramTableName) => {
    setActiveTable(tbl);
    setPage(1);
  };

  const summaryQuery = useQuery({
    queryKey: ['telegramSummary'],
    queryFn: ({ signal }) => fetchTelegramSummary(signal),
    staleTime: 1000 * 60 * 5,
  });

  const rowsQuery = useQuery({
    queryKey: ['telegramTableRows', activeTable, page, pageSize, debouncedQ],
    queryFn: ({ signal }) =>
      fetchTelegramTableRows({
        table: activeTable,
        page,
        pageSize,
        q: debouncedQ,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60 * 2,
  });

  return {
    activeTable,
    handleSelectTable,
    searchInput,
    setSearchInput,
    page,
    setPage,
    pageSize,
    summaryData: summaryQuery.data,
    loadingSummary: summaryQuery.isFetching,
    summaryError: summaryQuery.error ? (summaryQuery.error as Error).message : null,
    refetchSummary: summaryQuery.refetch,
    tableData: rowsQuery.data,
    loadingRows: rowsQuery.isFetching,
    rowsError: rowsQuery.error ? (rowsQuery.error as Error).message : null,
    refetchRows: rowsQuery.refetch,
  };
}