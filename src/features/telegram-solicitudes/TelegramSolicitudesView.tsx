import { AlertCircle } from 'lucide-react';
import { apiFetch } from '../../config/api';
import type { RealOrder } from '../../types/dashboard';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramUnifiedHeader } from './components/TelegramUnifiedHeader';
import { TelegramTableViewer } from './components/TelegramTableViewer';

// === SEGMENTO: VISTA PRINCIPAL UNIFICADA DE SOLICITUDES TELEGRAM ===
interface TelegramSolicitudesViewProps {
  onSelectOrder?: (order: RealOrder) => void;
}

export function TelegramSolicitudesView({ onSelectOrder }: TelegramSolicitudesViewProps) {
  const {
    origen,
    updateOrigen,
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
    summaryData,
    loadingSummary,
    summaryError,
    tableData,
    loadingRows,
    rowsError,
    refetchAll,
  } = useTelegramSolicitudes();

  const handleOpenOrdenFromContext = async (ordenId: number, ctxObj: Record<string, any>) => {
    if (!onSelectOrder) return;

    // 1. Apertura inmediata en 0 ms con datos base del contexto de Telegram
    onSelectOrder({
      orden_id: ordenId,
      ticket: String(ctxObj.ticket || ctxObj.codisegui || ''),
      cliente: String(ctxObj.cliente || '-'),
      telefono: String(ctxObj.telefono || ''),
      producto: String(ctxObj.tipo || ctxObj.servicio || '-'),
      servicio_tipo: String(ctxObj.servicio || ''),
      tipo_trabajo: String(ctxObj.motivo || ''),
      estado_ot: 'Consultando...',
      fecha_solicitud_fmt: '-',
      sector_operativo: String(ctxObj.sector || '-'),
      distrito: String(ctxObj.distrito || '-'),
      partner: String(ctxObj.partner || '-'),
      cuadrilla: String(ctxObj.nombre || ctxObj.cuadrilla || '-'),
      se_envio_wsp: 'NO',
      estado_wsp: '',
      ingreso_tracking: 'NO',
      link_tracking: '',
    });

    // 2. Hidratación por Primary Key (< 15 ms) contra MySQL
    try {
      const sp = new URLSearchParams({
        service: 'Todos los servicios',
        orden: String(ordenId),
        exactOrden: 'true',
        ignoreDates: 'true',
        page: '1',
        pageSize: '1',
      });
      const res: any = await apiFetch(`/api/orders/search?${sp.toString()}`);
      if (Array.isArray(res?.orders) && res.orders[0]) {
        onSelectOrder(res.orders[0]);
      }
    } catch {
      // Mantiene los datos extraídos del contexto si la orden no existe en MySQL
    }
  };

  return (
    <div className="space-y-5">
      {summaryError && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>Error de conexión SQL Server: {summaryError}</span>
        </div>
      )}

      <TelegramUnifiedHeader
        summary={summaryData}
        loadingSummary={loadingSummary}
        origen={origen}
        onSelectOrigen={updateOrigen}
        estadoFilter={estadoFilter}
        onToggleEstado={updateEstado}
        tipoFilter={tipoFilter}
        onToggleTipo={updateTipo}
        startDate={startDate}
        endDate={endDate}
        onChangeDates={(s, e) => {
          setStartDate(s);
          setEndDate(e);
          setPage(1);
        }}
        hasActiveFilters={hasActiveFilters}
        onClearFilters={clearFilters}
      />

      {rowsError && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>{rowsError}</span>
        </div>
      )}

      <TelegramTableViewer
        origen={origen}
        columns={tableData?.columns || []}
        rows={tableData?.rows || []}
        total={tableData?.total || 0}
        page={tableData?.page || page}
        totalPages={tableData?.totalPages || 1}
        loading={loadingRows}
        searchInput={searchInput}
        onChangeSearch={setSearchInput}
        onChangePage={setPage}
        onRefresh={refetchAll}
        onOpenOrdenId={onSelectOrder ? handleOpenOrdenFromContext : undefined}
      />
    </div>
  );
}