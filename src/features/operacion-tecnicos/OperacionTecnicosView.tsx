import { useState } from 'react';
import { AlertCircle, Clock, RotateCcw, Siren, SlidersHorizontal } from 'lucide-react';
import type { OperacionTecnicosViewProps } from './types/tecnicos.types';
import { useOperacionTecnicos } from './hooks/useOperacionTecnicos';
import { TecnicosKpiStrip } from './components/TecnicosKpiStrip';
import { CuadrillasCommandPanel } from './components/CuadrillasCommandPanel';
import { CuadrillasBoard } from './components/CuadrillasBoard';
import { SectoresEstadosMatrix } from './components/SectoresEstadosMatrix';
import { TramosPartnerSummary } from './components/TramosPartnerSummary';
import { CrewDetailModal } from './components/CrewDetailModal';

// === SEGMENTO: VISTA ORQUESTADORA DE OPERACIÓN TÉCNICOS ===
export function OperacionTecnicosView({
  startDate,
  endDate,
  service,
  globalSearch,
  ignoreDates,
  consultTrigger = 0,
  onSelectOrder,
}: OperacionTecnicosViewProps) {
  const [commandPanelOpen, setCommandPanelOpen] = useState<boolean>(false);

  const {
    data,
    kpis,
    allStates,
    regestionCount,
    includeRegestion,
    setIncludeRegestion,
    loading,
    error,
    quickFilter,
    setQuickFilter,
    estadoFilter,
    setEstadoFilter,
    partnerFilter,
    setPartnerFilter,
    zonaFilter,
    setZonaFilter,
    zonesList,
    localCrewSearch,
    setLocalCrewSearch,
    localSectorSearch,
    setLocalSectorSearch,
    allCrews,
    filteredCrews,
    filteredSectors,
    selectedCrew,
    setSelectedCrew,
    resetAllLocalFilters,
  } = useOperacionTecnicos({
    startDate,
    endDate,
    service,
    globalSearch,
    ignoreDates,
    consultTrigger,
  });

  const hasActiveLocalFilter =
    quickFilter !== 'TODAS' ||
    estadoFilter !== 'TODOS' ||
    partnerFilter !== 'TODOS' ||
    zonaFilter !== 'TODAS' ||
    Boolean(localCrewSearch) ||
    Boolean(localSectorSearch);

  const sinMovCount = Number(kpis?.cuadrillas_sin_movimiento || 0);
  const alertasAccionCount = sinMovCount + Number(kpis?.cuadrillas_paradas || 0);

  return (
    <div className={`space-y-5 transition-opacity ${loading ? 'opacity-75' : 'opacity-100'}`}>
      {/* === SEGMENTO: CINTA DE CORTE, BOTÓN DEL PANEL OCULTO Y FILTROS === */}
      <div className="bg-white border border-slate-100 rounded-2xl px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-extrabold text-[11px]">
            <Clock size={12} />
            Corte Operativo Lima: {data?.meta?.limaHoraCorte || '--:--'} hrs
          </span>

          <button
            type="button"
            onClick={() => setIncludeRegestion((prev) => !prev)}
            title="Alternar cálculo del reporte incluyendo o excluyendo el estado Regestión"
            className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-[11px] font-bold transition cursor-pointer ${
              includeRegestion
                ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
            }`}
          >
            <SlidersHorizontal size={12} />
            <span>
              {includeRegestion
                ? `Con Regestión (${regestionCount.toLocaleString('es-PE')})`
                : `Sin Regestión (excluye ${regestionCount.toLocaleString('es-PE')})`}
            </span>
          </button>

          {data?.meta?.rangeClamped && (
            <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-semibold">
              Periodo evaluado: {data.meta.effectiveStartDate} al {data.meta.effectiveEndDate}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* BOTÓN PARA ABRIR EL PANEL INTERACTIVO OCULTO DE CUADRILLAS */}
          <button
            type="button"
            onClick={() => setCommandPanelOpen(true)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-extrabold text-[11px] transition cursor-pointer shadow-2xs ${
              sinMovCount > 0
                ? 'bg-rose-600 hover:bg-rose-700 text-white ring-2 ring-rose-500/30'
                : 'bg-slate-900 hover:bg-slate-800 text-white'
            }`}
          >
            {sinMovCount > 0 ? (
              <span className="w-2 h-2 rounded-full bg-white animate-ping shrink-0" />
            ) : (
              <Siren size={13} className="text-[#FF5500]" />
            )}
            <span>Panel Control Cuadrillas</span>
            {alertasAccionCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-white/20 text-white text-[10px] tabular-nums">
                {alertasAccionCount.toLocaleString('es-PE')}
              </span>
            )}
          </button>

          {hasActiveLocalFilter && (
            <button
              type="button"
              onClick={resetAllLocalFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
            >
              <RotateCcw size={12} /> Limpiar filtros internos
            </button>
          )}

          {(data?.meta?.ordenesSinCuadrilla || 0) > 0 && (
            <button
              type="button"
              onClick={() =>
                setQuickFilter(quickFilter === 'SIN_ASIGNAR' ? 'TODAS' : 'SIN_ASIGNAR')
              }
              className="px-2.5 py-1 rounded-full bg-violet-50 text-violet-800 border border-violet-200 text-[11px] font-bold cursor-pointer"
            >
              {data?.meta?.ordenesSinCuadrilla.toLocaleString('es-PE')} OTs en bolsa sin técnico
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-bold">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* === SEGMENTO: KPIS Y DISTRIBUCIÓN DE ESTADOS OT === */}
      <TecnicosKpiStrip
        kpis={kpis}
        allStates={allStates}
        quickFilter={quickFilter}
        estadoFilter={estadoFilter}
        onSelectFilter={setQuickFilter}
        onSelectEstado={setEstadoFilter}
      />

      {/* === SEGMENTO: TABLA DETALLADA DE PRODUCTIVIDAD DE TÉCNICOS (SOLO LISTA / PARTNER) === */}
      <CuadrillasBoard
        crews={filteredCrews}
        allStates={allStates}
        zonesList={zonesList}
        quickFilter={quickFilter}
        onChangeQuickFilter={setQuickFilter}
        zonaFilter={zonaFilter}
        onChangeZona={setZonaFilter}
        localSearch={localCrewSearch}
        onChangeLocalSearch={setLocalCrewSearch}
        onSelectCrew={setSelectedCrew}
      />

      {/* === SEGMENTO: MATRIZ DE ESTADOS Y PRODUCTIVIDAD POR SECTOR OPERATIVO === */}
      <SectoresEstadosMatrix
        sectors={filteredSectors}
        allStates={allStates}
        selectedSector={zonaFilter}
        onSelectSector={setZonaFilter}
        searchSector={localSectorSearch}
        onChangeSearchSector={setLocalSectorSearch}
      />

      {/* === SEGMENTO: TRAMOS HORARIOS Y CONTROL POR PARTNER === */}
      <TramosPartnerSummary
        byTramo={data?.byTramo || []}
        byPartner={data?.byPartner || []}
        selectedPartner={partnerFilter}
        onSelectPartner={setPartnerFilter}
      />

      {/* === SEGMENTO: PANEL MODAL OCULTO DE TARJETAS INTERACTIVAS === */}
      <CuadrillasCommandPanel
        isOpen={commandPanelOpen}
        onClose={() => setCommandPanelOpen(false)}
        limaHoraCorte={data?.meta?.limaHoraCorte}
        allCrews={allCrews}
        filteredCrews={filteredCrews}
        quickFilter={quickFilter}
        onChangeQuickFilter={setQuickFilter}
        partnerFilter={partnerFilter}
        onChangePartnerFilter={setPartnerFilter}
        zonaFilter={zonaFilter}
        estadoFilter={estadoFilter}
        localSearch={localCrewSearch}
        onChangeLocalSearch={setLocalCrewSearch}
        onSelectCrew={setSelectedCrew}
      />

      {/* === SEGMENTO: DRAWER LATERAL DE ÓRDENES DEL TÉCNICO === */}
      <CrewDetailModal
        crew={selectedCrew}
        allStates={allStates}
        startDate={startDate}
        endDate={endDate}
        onClose={() => setSelectedCrew(null)}
        onSelectOrder={onSelectOrder}
      />
    </div>
  );
}