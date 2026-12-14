import { useState, useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import type { RealOrder } from '../../types/dashboard';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramUnifiedHeader, type BotTelegramTab } from './components/TelegramUnifiedHeader';
import { TelegramKpiCards } from './components/TelegramKpiCards';
import { TelegramAsesoresPanel } from './components/TelegramAsesoresPanel';
import { TelegramHourlyControlTable } from './components/TelegramHourlyControlTable';
import { TelegramHourlyAutoApprovalChart } from './components/TelegramHourlyAutoApprovalChart';
import { TelegramTableViewer } from './components/TelegramTableViewer';
import { TelegramOrderDetailDrawer } from './components/TelegramOrderDetailDrawer';
import { TelegramHomologacionPanel } from './components/TelegramHomologacionPanel';
import { TelegramTokenValidationPanel } from './components/TelegramTokenValidationPanel';
import { TelegramAsesoresHeatmap } from './components/TelegramAsesoresHeatmap';

// === SEGMENTO: PROPIEDADES DE LA VISTA ORQUESTADORA BOT TELEGRAM ===
export interface TelegramSolicitudesViewProps {
  startDate?: string;
  endDate?: string;
  service?: string;
  globalSearch?: string;
  ignoreDates?: boolean;
  consultTrigger?: number;
  onEnableHistory?: () => void;
  onSelectOrder?: (order: RealOrder) => void;
}

// === SEGMENTO: COMPONENTE PRINCIPAL CON PESTAÑAS Y SEGMENTACIÓN TOTAL DE FILTROS ===
export function TelegramSolicitudesView({
  startDate = '',
  endDate = '',
  service = 'Todos los servicios',
  globalSearch = '',
  ignoreDates = false,
  consultTrigger = 0,
  onEnableHistory,
  onSelectOrder,
}: TelegramSolicitudesViewProps) {
  const [activeTab, setActiveTab] = useState<BotTelegramTab>('graficos');
  const [selectedRow, setSelectedRow] = useState<Record<string, any> | null>(null);

  const {
    estadoFilter,
    updateEstado,
    tipoFilter,
    updateTipo,
    asesorFilter,
    updateAsesor,
    cargoFilter,
    updateCargo,
    horaFilter,
    updateHora,
    intervalMinutes,
    updateIntervalMinutes,
    onlyAuto,
    toggleOnlyAuto,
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
    analyticsError,
    tokenStatsData,
    loadingTokenStats,
    tableData,
    loadingRows,
    rowsError,
    refetchAll,
  } = useTelegramSolicitudes({
    startDate,
    endDate,
    service,
    globalSearch,
    ignoreDates,
    consultTrigger,
    enableAnalytics: true,
    enableTokenStats: activeTab === 'graficos',
    enableRows: activeTab === 'datos',
  });

  const homologacionFilters = useMemo(
    () => ({
      startDate,
      endDate,
      ignoreDates,
      service,
      q: debouncedQ,
      estado: estadoFilter,
      tipoSolicitud: tipoFilter,
      hora: horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      consultTrigger,
    }),
    [
      startDate,
      endDate,
      ignoreDates,
      service,
      debouncedQ,
      estadoFilter,
      tipoFilter,
      horaFilter,
      intervalMinutes,
      onlyAuto,
      tzOffset,
      consultTrigger,
    ]
  );

  return (
    <div
      className={`space-y-5 transition-opacity ${
        loadingRows || loadingAnalytics ? 'opacity-85' : 'opacity-100'
      }`}
    >
      {(summaryError || (activeTab === 'graficos' && analyticsError)) && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>Error de consulta SQL Server: {summaryError || analyticsError}</span>
        </div>
      )}

      <TelegramUnifiedHeader
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        filteredTotal={
          activeTab === 'datos'
            ? (tableData?.total ?? analyticsData?.kpis?.totalSolicitudes)
            : analyticsData?.kpis?.totalSolicitudes
        }
        summary={summaryData}
        byCargo={analyticsData?.byCargo}
        loadingSummary={loadingSummary}
        startDate={startDate}
        endDate={endDate}
        ignoreDates={ignoreDates}
        activeService={service}
        activeSearch={debouncedQ}
        cargoFilter={cargoFilter}
        onChangeCargo={updateCargo}
        estadoFilter={estadoFilter}
        onToggleEstado={updateEstado}
        tipoFilter={tipoFilter}
        onToggleTipo={updateTipo}
        asesorFilter={asesorFilter}
        onClearAsesor={() => updateAsesor('TODOS')}
        horaFilter={horaFilter}
        intervalMinutes={intervalMinutes}
        onClearHora={() => updateHora(null)}
        onlyAuto={onlyAuto}
        onClearOnlyAuto={toggleOnlyAuto}
        hasLocalPills={hasLocalPills}
        onClearLocalPills={clearLocalPills}
      />

      {/* === SEGMENTO: PESTAÑA 1 - PANEL DE CONTROL Y GRÁFICOS === */}
      {activeTab === 'graficos' && (
        <div className="space-y-4">
          <TelegramKpiCards
            kpis={analyticsData?.kpis}
            byHora={analyticsData?.byHora || []}
            cargoFilter={cargoFilter}
            loading={loadingAnalytics}
          />

          <TelegramHourlyControlTable
            byHora={analyticsData?.byHora || []}
            selectedHora={horaFilter}
            onSelectHora={updateHora}
            intervalMinutes={intervalMinutes}
            onChangeIntervalMinutes={updateIntervalMinutes}
            tzOffset={tzOffset}
            onChangeTzOffset={updateTzOffset}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <div className="xl:col-span-6">
              <TelegramHourlyAutoApprovalChart
                byHora={analyticsData?.byHora || []}
                totalAutoaprobadas={analyticsData?.kpis?.autoaprobadas || 0}
                globalAutoPct={analyticsData?.kpis?.autoaprobacionPct || 0}
                intervalMinutes={intervalMinutes}
                selectedHora={horaFilter}
                onSelectHora={updateHora}
                onlyAuto={onlyAuto}
                onToggleOnlyAuto={toggleOnlyAuto}
              />
            </div>

            <div className="xl:col-span-6">
              <TelegramAsesoresPanel
                asesores={analyticsData?.byAsesor || []}
                sinAsesorCount={analyticsData?.kpis?.sinAsesor || 0}
                selectedAsesor={asesorFilter}
                onSelectAsesor={updateAsesor}
                cargoFilter={cargoFilter}
                onChangeCargo={updateCargo}
              />
            </div>
          </div>

          <TelegramAsesoresHeatmap
            rows={analyticsData?.heatmapByAsesor || []}
            byHora={analyticsData?.byHora || []}
            intervalMinutes={intervalMinutes}
            onChangeIntervalMinutes={updateIntervalMinutes}
            selectedAsesor={asesorFilter}
            onSelectAsesor={updateAsesor}
            selectedHora={horaFilter}
            onSelectHora={updateHora}
          />

          <TelegramTokenValidationPanel
            tokenStats={tokenStatsData?.tokenStats}
            loading={loadingTokenStats}
          />
        </div>
      )}

      {/* === SEGMENTO: PESTAÑA 2 - BASE DE DATOS UNIFICADA === */}
      {activeTab === 'datos' && (
        <>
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
        </>
      )}

      {/* === SEGMENTO: PESTAÑA 3 - TABLA DE CONTROL DE HOMOLOGACIÓN SEGMENTADA === */}
      {activeTab === 'homologacion' && (
        <TelegramHomologacionPanel
          filters={homologacionFilters}
          cargoFilter={cargoFilter}
          onChangeCargo={updateCargo}
        />
      )}
    </div>
  );
}