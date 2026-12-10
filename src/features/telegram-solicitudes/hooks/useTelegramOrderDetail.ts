import { useQuery } from '@tanstack/react-query';
import {
  fetchOrder360ByExactId,
  fetchTelegramHistoryByOrder,
} from '../services/telegramService';
import { parseContextColumn, readRowField } from '../utils/contextParser';

// === SEGMENTO: HOOK DE HIDRATACIÓN PARALELA (ORDEN MYSQL + HISTORIAL TELEGRAM SQL SERVER) ===
export function useTelegramOrderDetail(selectedRow: Record<string, any> | null) {
  const rawContext = selectedRow ? readRowField(selectedRow, 'contexto') : null;
  const parsedContext = parseContextColumn(rawContext);
  const ordenId = parsedContext.ordenId;

  const orderQuery = useQuery({
    queryKey: ['telegramOrder360', ordenId],
    queryFn: ({ signal }) => fetchOrder360ByExactId(ordenId!, signal),
    enabled: Boolean(ordenId),
    staleTime: 1000 * 60,
  });

  const historyQuery = useQuery({
    queryKey: ['telegramOrderHistory', ordenId],
    queryFn: ({ signal }) => fetchTelegramHistoryByOrder(ordenId!, signal),
    enabled: Boolean(ordenId),
    staleTime: 1000 * 45,
  });

  return {
    ordenId,
    parsedContext,
    order360: orderQuery.data || null,
    loadingOrder: orderQuery.isFetching,
    telegramHistory: historyQuery.data?.rows || [],
    loadingHistory: historyQuery.isFetching,
  };
}