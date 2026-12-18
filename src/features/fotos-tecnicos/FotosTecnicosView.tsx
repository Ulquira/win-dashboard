import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ImageOff,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useFotosTecnicos } from './hooks/useFotosTecnicos';
import { TecnicoFotoCard } from './components/TecnicoFotoCard';
import { TecnicoFotoCompareModal } from './components/TecnicoFotoCompareModal';
import { PlantillaGuiaModal } from './components/PlantillaGuiaModal';
import type { PhotoFilterStatus } from './types/fotosTecnicos.types';

// === SEGMENTO: VISTA PRINCIPAL SIMPLIFICADA DE FOTOS DE TÉCNICOS ===
interface FotosTecnicosViewProps {
  globalSearch: string;
  consultTrigger?: number;
}

export function FotosTecnicosView({
  globalSearch,
  consultTrigger = 0,
}: FotosTecnicosViewProps) {
  const [plantillaOpen, setPlantillaOpen] = useState(false);
  const {
    data,
    loading,
    initialLoading,
    error,
    localSearch,
    setLocalSearch,
    partnerFilter,
    setPartnerFilter,
    estadoFilter,
    setEstadoFilter,
    photoStatus,
    setPhotoStatus,
    page,
    setPage,
    enhancingIds,
    reviewingIds,
    selectedItem,
    setSelectedItem,
    handleInspectItem,
    feedback,
    exporting,
    exportSuccess,
    handleExportRegularizacion,
    clearFeedback,
    handleEnhanceAi,
    handleReview,
    refetch,
  } = useFotosTecnicos({ globalSearch, consultTrigger });

  const totalRegularizar =
    Number(data?.kpis?.desaprobadas || 0) + Number(data?.kpis?.sin_foto || 0);

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');
  const kpis = data?.kpis;
  const rows = data?.rows || [];
  const totalPages = data?.totalPages || 1;

  const cards: {
    id: PhotoFilterStatus;
    label: string;
    value: number | undefined;
    sub: string;
    activeCls: string;
    valueCls: string;
    icon: React.ReactNode;
  }[] = [
    {
      id: 'TODOS',
      label: 'Total Técnicos',
      value: kpis?.total_tecnicos,
      sub: 'Con y sin fotografía',
      activeCls: 'border-[#FF5500] ring-2 ring-orange-100 bg-[#FFF0E5]/30',
      valueCls: 'text-slate-900',
      icon: <Users size={16} className="text-[#FF5500]" />,
    },
    {
      id: 'PENDIENTES_APROBAR',
      label: 'Pendientes por Aprobar',
      value: kpis?.pendientes_aprobar,
      sub: 'Con foto sin validar',
      activeCls: 'border-amber-500 ring-2 ring-amber-100 bg-amber-50/40',
      valueCls: 'text-amber-700',
      icon: <Clock size={16} className="text-amber-500" />,
    },
    {
      id: 'APROBADAS',
      label: 'Aprobados',
      value: kpis?.aprobadas,
      sub: 'Listos para WIN en Ruta',
      activeCls: 'border-emerald-500 ring-2 ring-emerald-100 bg-emerald-50/40',
      valueCls: 'text-emerald-700',
      icon: <CheckCircle2 size={16} className="text-emerald-600" />,
    },
    {
      id: 'DESAPROBADAS',
      label: 'Desaprobados',
      value: kpis?.desaprobadas,
      sub: 'Con observación',
      activeCls: 'border-rose-500 ring-2 ring-rose-100 bg-rose-50/40',
      valueCls: 'text-rose-700',
      icon: <XCircle size={16} className="text-rose-600" />,
    },
    {
      id: 'SIN_FOTO',
      label: 'Sin Fotos',
      value: kpis?.sin_foto,
      sub: 'Pendientes de carga',
      activeCls: 'border-slate-700 ring-2 ring-slate-200 bg-slate-100/70',
      valueCls: 'text-slate-700',
      icon: <ImageOff size={16} className="text-slate-500" />,
    },
  ];

  return (
    <div className="space-y-4">
      {/* === SEGMENTO: 5 TARJETAS KPI INTERACTIVAS (CLIC PARA FILTRAR) === */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        {cards.map((c) => {
          const isSelected = photoStatus === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setPhotoStatus(isSelected && c.id !== 'TODOS' ? 'TODOS' : c.id)}
              className={`text-left bg-white border rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] transition cursor-pointer ${
                isSelected ? c.activeCls : 'border-slate-100 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-600">
                <span className="truncate">{c.label}</span>
                {c.icon}
              </div>
              <div className={`mt-1.5 text-2xl font-black tabular-nums ${c.valueCls}`}>
                {fmt(c.value)}
              </div>
              <div className="text-[10.5px] text-slate-400 mt-0.5 truncate">{c.sub}</div>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          className={`px-4 py-2.5 rounded-2xl border text-xs font-bold flex items-center justify-between ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={clearFeedback} className="cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-bold">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* === SEGMENTO: BARRA LIMPIA DE BÚSQUEDA, PARTNER Y ESTADO === */}
      <div className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-extrabold text-[11px] tabular-nums">
              {fmt(data?.total)} técnicos mostrados
            </span>
            {photoStatus !== 'TODOS' && (
              <button
                type="button"
                onClick={() => setPhotoStatus('TODOS')}
                className="px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
              >
                Ver todos ✕
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-56 focus-within:border-[#FF5500]">
              <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
              <input
                type="text"
                placeholder="Técnico, DNI, cuadrilla..."
                value={localSearch}
                onChange={(e) => setLocalSearch(e.target.value)}
                className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
              />
            </div>

            <select
              value={partnerFilter}
              onChange={(e) => setPartnerFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#FF5500]"
            >
              <option value="TODOS">Todos los Partners</option>
              {(data?.catalogs?.partners || []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={estadoFilter}
              onChange={(e) => setEstadoFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 focus:outline-none focus:border-[#FF5500]"
            >
              <option value="TODOS">Todos los Estados</option>
              {(data?.catalogs?.estados || []).map((est) => (
                <option key={est} value={est}>
                  {est}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={exporting || totalRegularizar === 0}
              onClick={() => void handleExportRegularizacion()}
              title={`Descargar regularización (${fmt(totalRegularizar)})`}
              aria-label="Descargar regularización"
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white shadow-2xs transition cursor-pointer"
            >
              {exporting ? (
                <Loader2 size={15} className="animate-spin" />
              ) : exportSuccess ? (
                <Check size={16} strokeWidth={2.75} />
              ) : (
                <Download size={15} />
              )}
            </button>

            <button
              type="button"
              onClick={() => setPlantillaOpen(true)}
              title="Plantilla Guía IA"
              aria-label="Plantilla Guía IA"
              className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-[#FFF0E5] hover:bg-orange-100 text-[#FF5500] border border-orange-200 transition cursor-pointer"
            >
              <ShieldCheck size={15} />
            </button>

            <button
              type="button"
              onClick={() => void refetch()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
            >
              <RefreshCw size={12} className={loading ? 'animate-spin text-[#FF5500]' : ''} />
              <span>Actualizar</span>
            </button>
          </div>
        </div>

        {/* === SEGMENTO: GRILLA DE TÉCNICOS === */}
        {initialLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5 pt-1">
            {Array.from({ length: 12 }).map((_, idx) => (
              <div
                key={idx}
                className="h-80 rounded-2xl bg-slate-100 animate-pulse border border-slate-200/60"
              />
            ))}
          </div>
        ) : rows.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3.5 pt-1">
            {rows.map((item) => (
              <TecnicoFotoCard
                key={item.row_id}
                item={item}
                isEnhancing={Boolean(enhancingIds[item.row_id])}
                onEnhance={handleEnhanceAi}
                onInspect={(it) => void handleInspectItem(it)}
              />
            ))}
          </div>
        ) : (
          <div className="py-12 text-center text-xs text-slate-400">
            No se encontraron técnicos para los filtros seleccionados.
          </div>
        )}

        {/* Paginación sin bloqueo por carga */}
        <div className="flex items-center justify-between pt-3 border-t border-slate-100 text-xs text-slate-600">
          <span>
            Página <strong>{page}</strong> de <strong>{fmt(totalPages)}</strong> ({fmt(data?.total)} técnicos)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold cursor-pointer"
            >
              <ChevronLeft size={13} /> Anterior
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 font-semibold cursor-pointer"
            >
              Siguiente <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>

      {/* Modal comparativo Antes vs Después */}
      <TecnicoFotoCompareModal
        item={selectedItem}
        isEnhancing={Boolean(selectedItem && enhancingIds[selectedItem.row_id])}
        isReviewing={Boolean(selectedItem && reviewingIds[selectedItem.row_id])}
        onClose={() => setSelectedItem(null)}
        onEnhance={handleEnhanceAi}
        onReview={handleReview}
      />

      {/* Modal configurador de Plantilla Oficial WIN */}
      <PlantillaGuiaModal
        isOpen={plantillaOpen}
        onClose={() => setPlantillaOpen(false)}
      />
    </div>
  );
}