import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { RealOrder } from '../../types/dashboard';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramUnifiedHeader } from './components/TelegramUnifiedHeader';
import { TelegramTableViewer } from './components/TelegramTableViewer';
import { TelegramOrderDetailDrawer } from './components/TelegramOrderDetailDrawer';

// === SEGMENTO: VISTA ORQUESTADORA DE SOLICITUDES TELEGRAM Y DRAWER DE DESGLOSE ===
interface TelegramSolicitudesViewProps {
  onSelectOrder?: (order: RealOrder) => void;
}

export function TelegramSolicitudesView({ onSelectOrder }: TelegramSolicitudesViewProps) {
  const [selectedRow, setSelectedRow] = useState<Record<string, any> | null>(null);

  const {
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
        onSelectRow={setSelectedRow}
      />

      <TelegramOrderDetailDrawer
        selectedRow={selectedRow}
        onClose={() => setSelectedRow(null)}
        onOpenGlobalDrawer={onSelectOrder}
      />
    </div>
  );
}