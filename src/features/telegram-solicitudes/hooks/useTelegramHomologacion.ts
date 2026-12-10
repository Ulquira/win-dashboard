import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchTelegramHomologaciones,
  removeTelegramHomologacion,
  saveTelegramHomologacion,
} from '../services/telegramService';

// === SEGMENTO: HOOK DE GESTIÓN Y SINCRONIZACIÓN DE HOMOLOGACIÓN DE ASESORES ===
export function useTelegramHomologacion(enabled = true) {
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['telegramHomologacion'],
    queryFn: ({ signal }) => fetchTelegramHomologaciones(false, signal),
    enabled,
    staleTime: 1000 * 60 * 2,
  });

  const invalidateRelated = () => {
    queryClient.invalidateQueries({ queryKey: ['telegramAnalytics'] });
    queryClient.invalidateQueries({ queryKey: ['telegramUnifiedRows'] });
  };

  const upsertMutation = useMutation({
    mutationFn: saveTelegramHomologacion,
    onSuccess: (nextData) => {
      queryClient.setQueryData(['telegramHomologacion'], nextData);
      invalidateRelated();
    },
  });

  const deleteMutation = useMutation({
    mutationFn: removeTelegramHomologacion,
    onSuccess: (nextData) => {
      queryClient.setQueryData(['telegramHomologacion'], nextData);
      invalidateRelated();
    },
  });

  return {
    data: listQuery.data,
    loading: listQuery.isFetching,
    error: listQuery.error ? (listQuery.error as Error).message : null,
    saving: upsertMutation.isPending,
    deleting: deleteMutation.isPending,
    mutationError:
      (upsertMutation.error as Error | null)?.message ||
      (deleteMutation.error as Error | null)?.message ||
      null,
    upsertRule: upsertMutation.mutateAsync,
    deleteRule: deleteMutation.mutateAsync,
    refresh: () =>
      queryClient.fetchQuery({
        queryKey: ['telegramHomologacion'],
        queryFn: ({ signal }) => fetchTelegramHomologaciones(true, signal),
      }),
  };
}