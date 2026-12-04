import React from 'react';
import { AlertCircle, Clock } from 'lucide-react';
import { OperacionTecnicosViewProps } from './types/tecnicos.types';
import { useOperacionTecnicos } from './hooks/useOperacionTecnicos';
import { TecnicosKpiStrip } from './components/TecnicosKpiStrip';
import { TramosPartnerSummary } from './components/TramosPartnerSummary';
import { CuadrillasBoard } from './components/CuadrillasBoard';
import { CrewDetailModal } from './components/CrewDetailModal';

// === SEGMENTO: CONTENEDOR ORQUESTADOR DE LA VISTA OPERACIÓN TÉCNICOS ===
export function OperacionTecnicosView({
  startDate,
  endDate,
  service,
  globalSearch,
  ignoreDates,
  consultTrigger = 0,
  onSelectOrder,
}: OperacionTecnicosViewProps) {
  const {
    data,
    loading,
    error,
    quickFilter,
    setQuickFilter,
    partnerFilter,
    setPartnerFilter,
    zonaFilter,
    setZonaFilter,
    zonesList,
    localCrewSearch,
    setLocalCrewSearch,
    layoutMode,
    setLayoutMode,
    filteredCrews,
    selectedCrew,
    setSelectedCrew,
  } = useOperacionTecnicos({
    startDate,
    endDate,
    service,
    globalSearch,
    ignoreDates,
    consultTrigger,
  });

  return (
    <div className={`space-y-5 transition-opacity ${loading ? 'opacity-75' : 'opacity-100'}`}>
      {/* CINTA DE CONTEXTO OPERATIVO Y ÓRDENES SIN CUADRILLA */}
      <div className="bg-white border border-slate-100 rounded-2xl px-4 py-3 shadow-2xs flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-extrabold text-[11px]">
            <Clock size={12} />
            Corte Lima: {data?.meta?.limaHoraCorte || '--:--'} hrs
          </span>
          {data?.meta?.rangeClamped && (
            <span className="px-2.5 py-1 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[11px] font-semibold">
              Ventana táctica evaluada: {data.meta.effectiveStartDate} al {data.meta.effectiveEndDate}
            </span>
          )}
        </div>

        {(data?.meta?.ordenesSinCuadrilla || 0) > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200 text-[11px] font-bold">
            ⚠️ {data?.meta?.ordenesSinCuadrilla.toLocaleString('es-PE')} órdenes en bolsa sin cuadrilla asignada
          </span>
        )}
      </div>

      {error && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-bold">
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* 1. TARJETAS DE PULSO TÉCNICO */}
      <TecnicosKpiStrip
        kpis={data?.kpis}
        quickFilter={quickFilter}
        onSelectFilter={setQuickFilter}
      />

      {/* 2. CUMPLIMIENTO POR TRAMO HORARIO Y CONTROL POR PARTNER */}
      <TramosPartnerSummary
        byTramo={data?.byTramo || []}
        byPartner={data?.byPartner || []}
        selectedPartner={partnerFilter}
        onSelectPartner={setPartnerFilter}
      />

      {/* 3. TABLERO MEJORADO DE CUADRILLAS (AVANCE, PARADAS Y SIN MOVIMIENTO) */}
      <CuadrillasBoard
        crews={filteredCrews}
        zonesList={zonesList}
        quickFilter={quickFilter}
        onChangeQuickFilter={setQuickFilter}
        zonaFilter={zonaFilter}
        onChangeZona={setZonaFilter}
        localSearch={localCrewSearch}
        onChangeLocalSearch={setLocalCrewSearch}
        layoutMode={layoutMode}
        onChangeLayoutMode={setLayoutMode}
        onSelectCrew={setSelectedCrew}
      />

      {/* 4. FICHA LATERAL DE RUTA Y TRAMOS DE LA CUADRILLA */}
      <CrewDetailModal
        crew={selectedCrew}
        onClose={() => setSelectedCrew(null)}
        onSelectOrder={onSelectOrder}
      />
    </div>
  );
}