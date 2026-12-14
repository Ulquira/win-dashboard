import { useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchTelegramHomologacionStats,
  fetchTelegramHomologaciones,
  removeTelegramHomologacion,
  saveTelegramHomologacion,
  type TelegramHomologacionFilterParams,
} from '../services/telegramService';
import type {
  TelegramHomologacionResponse,
  TelegramHomologacionRule,
  TelegramUnmappedAsesor,
} from '../types/telegram.types';

function normalizeKey(raw: string): string {
  return String(raw || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function collapseQuestionMarks(key: string): string {
  return key.replace(/\?+/g, '?').replace(/\s+/g, ' ').trim();
}

function isRuleMapped(
  rawAsesor: string,
  exactKeys: Set<string>,
  qCollapsedKeys: Set<string>
): boolean {
  const trimmed = String(rawAsesor || '').trim();
  if (!trimmed || trimmed === '-') return false;

  const key = normalizeKey(trimmed);
  if (exactKeys.has(key) || qCollapsedKeys.has(collapseQuestionMarks(key))) {
    return true;
  }

  const handleMatch = trimmed.match(/^(.+?)\s*\(@[^)]+\)$/);
  if (handleMatch) {
    const baseKey = normalizeKey(handleMatch[1]);
    if (exactKeys.has(baseKey) || qCollapsedKeys.has(collapseQuestionMarks(baseKey))) {
      return true;
    }
  }

  return false;
}

// === SEGMENTO: HOOK DE HOMOLOGACIÓN CON ESTADÍSTICAS SEGMENTADAS POR FILTROS ===
export function useTelegramHomologacion(
  enabled = true,
  filters?: TelegramHomologacionFilterParams
) {
  const queryClient = useQueryClient();
  const seenTriggerRef = useRef<number>(filters?.consultTrigger ?? 0);

  const listQuery = useQuery({
    queryKey: ['telegramHomologacion'],
    queryFn: ({ signal }) => fetchTelegramHomologaciones(false, signal),
    enabled,
    staleTime: 1000 * 60 * 2,
  });

  const statsQueryKey = [
    'telegramHomologacionStats',
    filters?.startDate ?? '',
    filters?.endDate ?? '',
    filters?.ignoreDates ?? false,
    filters?.service ?? 'Todos los servicios',
    filters?.q ?? '',
    filters?.estado ?? 'TODOS',
    filters?.tipoSolicitud ?? 'TODOS',
    filters?.hora ?? null,
    filters?.intervalMinutes ?? 30,
    filters?.onlyAuto ?? false,
    filters?.tzOffset ?? -5,
    filters?.consultTrigger ?? 0,
  ] as const;

  const statsQuery = useQuery({
    queryKey: statsQueryKey,
    queryFn: ({ signal }) => {
      const currentTrigger = filters?.consultTrigger ?? 0;
      const shouldRefresh = currentTrigger > seenTriggerRef.current;
      seenTriggerRef.current = currentTrigger;
      return fetchTelegramHomologacionStats(shouldRefresh, filters, signal);
    },
    enabled,
    placeholderData: (prev) => prev,
    staleTime: 1000 * 60,
    retry: 1,
  });

  const invalidateRelated = () => {
    queryClient.invalidateQueries({ queryKey: ['telegramAnalytics'] });
    queryClient.invalidateQueries({ queryKey: ['telegramTokenStats'] });
    queryClient.invalidateQueries({ queryKey: ['telegramUnifiedRows'] });
    queryClient.invalidateQueries({ queryKey: ['telegramHomologacionStats'] });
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

  const mergedData = useMemo<TelegramHomologacionResponse | undefined>(() => {
    const base = listQuery.data;
    if (!base) return undefined;

    const stats = statsQuery.data;
    if (!stats) return base;

    const exactKeys = new Set<string>();
    const qCollapsedKeys = new Set<string>();
    for (const r of base.rules) {
      exactKeys.add(r.nombreClave);
      qCollapsedKeys.add(collapseQuestionMarks(r.nombreClave));
    }

    const rules: TelegramHomologacionRule[] = base.rules.map((r) => ({
      ...r,
      totalCasosBd: stats.countsByKey[r.nombreClave] ?? 0,
    }));

    const unmapped: TelegramUnmappedAsesor[] = (stats.rawItems || [])
      .filter((item) => !isRuleMapped(item.nombreRespondedor, exactKeys, qCollapsedKeys))
      .map((item) => ({
        nombreRespondedor: item.nombreRespondedor,
        totalCasos: item.totalCasos,
      }));

    return {
      ...base,
      statsReady: true,
      rules,
      unmapped,
    };
  }, [listQuery.data, statsQuery.data]);

  const statsReady = Boolean(statsQuery.data || listQuery.data?.statsReady);

  return {
    data: mergedData,
    loading: listQuery.isFetching,
    statsLoading: statsQuery.isFetching,
    statsReady,
    error: listQuery.error ? (listQuery.error as Error).message : null,
    statsError: statsQuery.error ? (statsQuery.error as Error).message : null,
    saving: upsertMutation.isPending,
    deleting: deleteMutation.isPending,
    mutationError:
      (upsertMutation.error as Error | null)?.message ||
      (deleteMutation.error as Error | null)?.message ||
      null,
    upsertRule: upsertMutation.mutateAsync,
    deleteRule: deleteMutation.mutateAsync,
    refresh: async () => {
      await Promise.allSettled([
        queryClient.fetchQuery({
          queryKey: ['telegramHomologacion'],
          queryFn: ({ signal }) => fetchTelegramHomologaciones(true, signal),
        }),
        queryClient.fetchQuery({
          queryKey: statsQueryKey,
          queryFn: ({ signal }) => fetchTelegramHomologacionStats(true, filters, signal),
        }),
      ]);
    },
  };
}