import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { RealOrder } from '../../types/dashboard';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramUnifiedHeader } from './components/TelegramUnifiedHeader';
import { TelegramTableViewer } from './components/TelegramTableViewer';
import { TelegramOrderDetailDrawer } from './components/TelegramOrderDetailDrawer';

// === SEGMENTO: VISTA ORQUESTADORA SINCRONIZADA CON FILTROS INICIALES SUPERIORES ===
export interface TelegramSolicitudesViewProps {
  startDate?: string;
  endDate?: string;
  globalSearch?: string;
  ignoreDates?: boolean;
  consultTrigger?: number;
  onEnableHistory?: () => void;
  onSelectOrder?: (order: RealOrder) => void;
}

export function TelegramSolicitudesView({
  startDate = '',
  endDate = '',
  globalSearch = '',
  ignoreDates = false,
  consultTrigger = 0,
  onEnableHistory,
  onSelectOrder,
}: TelegramSolicitudesViewProps) {
  const [selectedRow, setSelectedRow] = useState<Record<string, any> | null>(null);

  const {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    debouncedQ,
    page,
    setPage,
    hasLocalPills,
    clearLocalPills,
    summaryData,
    loadingSummary,
    summaryError,
    tableData,
    loadingRows,
    rowsError,
    refetchAll,
  } = useTelegramSolicitudes({
    startDate,
    endDate,
    globalSearch,
    ignoreDates,
    consultTrigger,
  });

  return (
    <div className={`space-y-5 transition-opacity ${loadingRows ? 'opacity-80' : 'opacity-100'}`}>
      {summaryError && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>Error de conexión SQL Server: {summaryError}</span>
        </div>
      )}

      <TelegramUnifiedHeader
        summary={summaryData}
        loadingSummary={loadingSummary}
        startDate={startDate}
        endDate={endDate}
        ignoreDates={ignoreDates}
        activeSearch={debouncedQ}
        estadoFilter={estadoFilter}
        onToggleEstado={updateEstado}
        tipoFilter={tipoFilter}
        onToggleTipo={updateTipo}
        hasLocalPills={hasLocalPills}
        onClearLocalPills={clearLocalPills}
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
        ignoreDates={ignoreDates}
        activeSearch={debouncedQ}
        onEnableHistory={onEnableHistory}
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