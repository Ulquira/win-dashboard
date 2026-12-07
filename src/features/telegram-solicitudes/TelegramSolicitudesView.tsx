import React from 'react';
import { AlertCircle, CheckCircle2, Database, Layers } from 'lucide-react';
import { useTelegramSolicitudes } from './hooks/useTelegramSolicitudes';
import { TelegramTableViewer } from './components/TelegramTableViewer';
import type { TelegramTableName } from './types/telegram.types';

// === SEGMENTO: VISTA ORQUESTADORA DE SOLICITUDES TELEGRAM (SQL SERVER) ===
export function TelegramSolicitudesView() {
  const {
    activeTable,
    handleSelectTable,
    searchInput,
    setSearchInput,
    page,
    setPage,
    summaryData,
    loadingSummary,
    summaryError,
    tableData,
    loadingRows,
    rowsError,
    refetchRows,
  } = useTelegramSolicitudes();

  const tables = summaryData?.tables || [];

  return (
    <div className="space-y-5">
      {/* === SEGMENTO: BANNER DE CONEXIÓN AZURE SQL SERVER === */}
      <div className="bg-white border border-slate-100 rounded-2xl px-4 py-3.5 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
            <CheckCircle2 size={12} />
            SQL Server Telegram
          </span>
          <span className="text-slate-600 font-medium">
            Base: <strong className="text-slate-900">{summaryData?.database || 'telegram-bot-db_Copiar'}</strong>
          </span>
        </div>

        <span className="text-[11px] text-slate-400 font-mono">
          {summaryData?.server || 'telegram-server-insta.database.windows.net'}
        </span>
      </div>

      {summaryError && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>Error de conexión SQL Server: {summaryError}</span>
        </div>
      )}

      {/* === SEGMENTO: TARJETAS SELECTORAS DE TABLAS (solicitudes3, solicitudes2, solicitudes) === */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {(['solicitudes3', 'solicitudes2', 'solicitudes'] as TelegramTableName[]).map((tblName) => {
          const meta = tables.find((t) => t.table === tblName);
          const isSelected = activeTable === tblName;

          return (
            <button
              key={tblName}
              type="button"
              onClick={() => handleSelectTable(tblName)}
              className={`text-left rounded-2xl p-4 border transition cursor-pointer flex flex-col justify-between gap-2 ${
                isSelected
                  ? 'bg-[#FFF0E5]/70 border-[#FF5500] shadow-sm'
                  : 'bg-white border-slate-100 hover:border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                  <Database size={14} className={isSelected ? 'text-[#FF5500]' : 'text-slate-400'} />
                  dbo.{tblName}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold">
                  <Layers size={10} /> {meta?.columns?.length ?? 0} cols
                </span>
              </div>

              <div className="flex items-baseline justify-between pt-1">
                <span className="text-2xl font-black text-slate-900 tabular-nums">
                  {loadingSummary && !meta ? '...' : (meta?.total ?? 0).toLocaleString('es-PE')}
                </span>
                <span className="text-[11px] font-medium text-slate-500">
                  {meta?.error ? 'Error de lectura' : 'registros'}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {rowsError && (
        <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-2xl text-xs font-semibold">
          <AlertCircle size={15} />
          <span>{rowsError}</span>
        </div>
      )}

      {/* === SEGMENTO: TABLA DINÁMICA DE LA TABLA SELECCIONADA === */}
      <TelegramTableViewer
        table={activeTable}
        columns={tableData?.columns || []}
        rows={tableData?.rows || []}
        total={tableData?.total || 0}
        page={tableData?.page || page}
        totalPages={tableData?.totalPages || 1}
        loading={loadingRows}
        searchInput={searchInput}
        onChangeSearch={setSearchInput}
        onChangePage={setPage}
        onRefresh={() => refetchRows()}
      />
    </div>
  );
}