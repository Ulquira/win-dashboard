import { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { RealOrder } from '../../types/dashboard';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramUnifiedHeader } from './components/TelegramUnifiedHeader';
import { TelegramKpiCards } from './components/TelegramKpiCards';
import { TelegramAsesoresPanel } from './components/TelegramAsesoresPanel';
import { TelegramHourlyControlTable } from './components/TelegramHourlyControlTable';
import { TelegramTableViewer } from './components/TelegramTableViewer';
import { TelegramOrderDetailDrawer } from './components/TelegramOrderDetailDrawer';

// === SEGMENTO: VISTA ORQUESTADORA CON PANEL DE CONTROL DE ASESORES Y HORAS PICO ===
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
  const [showControlPanel, setShowControlPanel] = useState<boolean>(true);

  const {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    asesorFilter,
    updateAsesor,
    horaFilter,
    updateHora,
    tzOffset,
    updateTzOffset,
    debouncedQ,
    page,
    setPage,
    hasLocalPills,
    clearLocalPills,
    summaryData,
    loadingSummary,
    summaryError,
    analyticsData,
    loadingAnalytics,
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
    <div
      className={`space-y-5 transition-opacity ${
        loadingRows || loadingAnalytics ? 'opacity-85' : 'opacity-100'
      }`}
    >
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
        asesorFilter={asesorFilter}
        onClearAsesor={() => updateAsesor('TODOS')}
        horaFilter={horaFilter}
        onClearHora={() => updateHora(null)}
        showControlPanel={showControlPanel}
        onToggleControlPanel={() => setShowControlPanel((prev) => !prev)}
        hasLocalPills={hasLocalPills}
        onClearLocalPills={clearLocalPills}
      />

      {/* === SEGMENTO: PANEL DE CONTROL DINÁMICO (KPIS + ASESORES + HORAS PICO) === */}
      {showControlPanel && (
        <div className="space-y-4">
          <TelegramKpiCards
            kpis={analyticsData?.kpis}
            loading={loadingAnalytics}
            selectedHora={horaFilter}
            onSelectPeakHour={updateHora}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
            <div className="xl:col-span-6">
              <TelegramAsesoresPanel
                asesores={analyticsData?.byAsesor || []}
                sinAsesorCount={analyticsData?.kpis?.sinAsesor || 0}
                selectedAsesor={asesorFilter}
                onSelectAsesor={updateAsesor}
              />
            </div>

            <div className="xl:col-span-6">
              <TelegramHourlyControlTable
                byHora={analyticsData?.byHora || []}
                selectedHora={horaFilter}
                onSelectHora={updateHora}
                tzOffset={tzOffset}
                onChangeTzOffset={updateTzOffset}
              />
            </div>
          </div>
        </div>
      )}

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