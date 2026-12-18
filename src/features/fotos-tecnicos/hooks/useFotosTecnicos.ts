import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  downloadRegularizacionFotosExcel,
  enhanceTecnicoPhotoAi,
  fetchCuadrillasFotos,
  fetchTecnicoFotoDetail,
  reviewTecnicoPhoto,
} from '../services/fotosTecnicosService';
import type {
  FotosTecnicosListResponse,
  PhotoFilterStatus,
  PhotoReviewAction,
  TecnicoFotoItem,
  TemplateEnhanceMode,
} from '../types/fotosTecnicos.types';

// === SEGMENTO: HOOK DE ESTADO, FILTROS Y MUTACIONES OPTIMISTAS DE FOTOS ===
export function useFotosTecnicos(params: {
  globalSearch: string;
  consultTrigger: number;
}) {
  const queryClient = useQueryClient();
  const [localSearch, setLocalSearch] = useState('');
  const [debouncedQ, setDebouncedQ] = useState(() => params.globalSearch.trim());
  const [partnerFilter, setPartnerFilter] = useState('TODOS');
  const [estadoFilter, setEstadoFilter] = useState('TODOS');
  const [photoStatus, setPhotoStatus] = useState<PhotoFilterStatus>('TODOS');
  const [page, setPage] = useState(1);
  const [manualRefreshTick, setManualRefreshTick] = useState(0);

  const [enhancingIds, setEnhancingIds] = useState<Record<string, boolean>>({});
  const [reviewingIds, setReviewingIds] = useState<Record<string, boolean>>({});
  const [exporting, setExporting] = useState(false);
  const [exportSuccess, setExportSuccess] = useState(false);
  const [selectedItem, setSelectedItem] = useState<TecnicoFotoItem | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const combinedSearch = `${params.globalSearch} ${localSearch}`.trim();

  useEffect(() => {
    if (combinedSearch === debouncedQ) return;
    const timer = setTimeout(() => {
      setDebouncedQ(combinedSearch);
      setPage(1);
    }, 280);
    return () => clearTimeout(timer);
  }, [combinedSearch, debouncedQ]);

  const queryKey = [
    'cuadrillasFotos',
    debouncedQ,
    partnerFilter,
    estadoFilter,
    photoStatus,
    page,
    params.consultTrigger,
    manualRefreshTick,
  ] as const;

  const listQuery = useQuery({
    queryKey,
    queryFn: ({ signal }) =>
      fetchCuadrillasFotos({
        q: debouncedQ,
        partner: partnerFilter,
        estado: estadoFilter,
        photoStatus,
        page,
        pageSize: 12,
        refresh: manualRefreshTick > 0,
        signal,
      }),
    placeholderData: (prev) => prev,
    staleTime: 1000 * 120,
    refetchOnWindowFocus: false,
  });

  const patchRowInCache = (updatedRow: TecnicoFotoItem) => {
    queryClient.setQueryData<FotosTecnicosListResponse | undefined>(queryKey, (old) => {
      if (!old) return old;
      return {
        ...old,
        rows: old.rows.map((r) => (r.row_id === updatedRow.row_id ? updatedRow : r)),
      };
    });
    setSelectedItem((curr) => (curr && curr.row_id === updatedRow.row_id ? updatedRow : curr));
  };

  const handleEnhanceAi = async (rowId: string, mode?: TemplateEnhanceMode) => {
    if (enhancingIds[rowId]) return;
    setEnhancingIds((prev) => ({ ...prev, [rowId]: true }));
    setFeedback(null);
    try {
      const res = await enhanceTecnicoPhotoAi(rowId, mode);
      patchRowInCache(res.row);
      queryClient.invalidateQueries({ queryKey: ['cuadrillasFotos'] });
      setFeedback({
        type: 'ok',
        text: `Foto guardada en Img_mejorada (${res.modelUsed}${res.usedTemplate ? ' • con Plantilla WIN' : ''}).`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'No se pudo mejorar la imagen con IA.',
      });
    } finally {
      setEnhancingIds((prev) => {
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }
  };

  const handleReview = async (rowId: string, action: PhotoReviewAction, motivo?: string) => {
    if (reviewingIds[rowId]) return;
    setReviewingIds((prev) => ({ ...prev, [rowId]: true }));
    setFeedback(null);
    try {
      const res = await reviewTecnicoPhoto(rowId, action, motivo);
      patchRowInCache(res.row);
      queryClient.invalidateQueries({ queryKey: ['cuadrillasFotos'] });
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Error al guardar la revisión de la foto.',
      });
    } finally {
      setReviewingIds((prev) => {
        const next = { ...prev };
        delete next[rowId];
        return next;
      });
    }
  };

  return {
    data: listQuery.data,
    loading: listQuery.isFetching,
    error: listQuery.error ? (listQuery.error as Error).message : null,
    localSearch,
    setLocalSearch,
    partnerFilter,
    setPartnerFilter: (v: string) => {
      setPartnerFilter(v);
      setPage(1);
    },
    estadoFilter,
    setEstadoFilter: (v: string) => {
      setEstadoFilter(v);
      setPage(1);
    },
    photoStatus,
    setPhotoStatus: (v: PhotoFilterStatus) => {
      setPhotoStatus(v);
      setPage(1);
    },
    page,
    setPage,
    enhancingIds,
    reviewingIds,
    selectedItem,
    setSelectedItem,
    feedback,
    exporting,
    exportSuccess,
    handleExportRegularizacion: async () => {
      if (exporting) return;
      setExporting(true);
      setExportSuccess(false);
      setFeedback(null);
      try {
        await downloadRegularizacionFotosExcel({
          q: debouncedQ,
          partner: partnerFilter,
          estado: estadoFilter,
        });
        setExportSuccess(true);
        setTimeout(() => setExportSuccess(false), 2200);
      } catch (err: any) {
        setFeedback({
          type: 'err',
          text: err?.message || 'No se pudo descargar el reporte.',
        });
      } finally {
        setExporting(false);
      }
    },
    initialLoading: listQuery.isLoading && !listQuery.data,
    handleInspectItem: async (item: TecnicoFotoItem) => {
      setSelectedItem(item);
      if ((item.tiene_original && !item.foto_original) || (item.tiene_mejorada && !item.img_mejorada)) {
        try {
          const detail = await fetchTecnicoFotoDetail(item.row_id);
          if (detail?.row) {
            patchRowInCache(detail.row);
          }
        } catch {
          // Mantener la vista previa ya cargada en el modal
        }
      }
    },
    clearFeedback: () => setFeedback(null),
    handleEnhanceAi,
    handleReview,
    refetch: () => setManualRefreshTick((t) => t + 1),
  };
}