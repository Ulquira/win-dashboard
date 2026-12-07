import React from 'react';
import { Search, ChevronLeft, ChevronRight, RefreshCw, Download, Database } from 'lucide-react';
import type { TelegramColumnMeta, TelegramTableName } from '../types/telegram.types';

// === SEGMENTO: VISOR TABULAR DINÁMICO DE COLUMNAS Y REGISTROS ===
interface TelegramTableViewerProps {
  table: TelegramTableName;
  columns: TelegramColumnMeta[];
  rows: Record<string, any>[];
  total: number;
  page: number;
  totalPages: number;
  loading: boolean;
  searchInput: string;
  onChangeSearch: (val: string) => void;
  onChangePage: (p: number) => void;
  onRefresh: () => void;
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return '-';
  if (val instanceof Date) return val.toISOString().replace('T', ' ').slice(0, 19);
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) {
    return str.replace('T', ' ').slice(0, 19);
  }
  return str || '-';
}

export function TelegramTableViewer({
  table,
  columns,
  rows,
  total,
  page,
  totalPages,
  loading,
  searchInput,
  onChangeSearch,
  onChangePage,
  onRefresh,
}: TelegramTableViewerProps) {
  const handleExportCsv = () => {
    if (columns.length === 0 || rows.length === 0) return;
    const headers = columns.map((c) => c.name);
    const lines = [headers.join(';')];
    for (const r of rows) {
      lines.push(
        headers
          .map((col) => `"${formatCellValue(r[col]).replace(/"/g, '""')}"`)
          .join(';')
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${table}_pagina_${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* === SEGMENTO: BARRA DE BÚSQUEDA Y ACCIONES DE TABLA === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            <Database size={12} />
            dbo.{table}
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px] tabular-nums">
            {total.toLocaleString('es-PE')} registros
          </span>
          <span className="text-[11px] text-slate-400">
            ({columns.length} columnas detectadas)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-60 focus-within:border-[#FF5500]">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder={`Buscar en ${table}...`}
              value={searchInput}
              onChange={(e) => onChangeSearch(e.target.value)}
              className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
            />
          </div>

          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-[11px] cursor-pointer"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin text-[#FF5500]' : ''} />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={rows.length === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-medium text-[11px] cursor-pointer"
          >
            <Download size={12} /> CSV
          </button>
        </div>
      </div>

      {/* === SEGMENTO: GRILLA DE DATOS CON CABECERAS DINÁMICAS === */}
      <div className="overflow-x-auto max-h-[580px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-600">
            <tr>
              {columns.map((col) => (
                <th
                  key={col.name}
                  title={`Tipo SQL: ${col.dataType}`}
                  className="py-2.5 px-3 text-left whitespace-nowrap"
                >
                  <div>{col.name}</div>
                  <div className="text-[9px] font-normal lowercase text-slate-400">
                    {col.dataType}
                  </div>
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 tabular-nums">
            {rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-slate-50/90 transition">
                {columns.map((col) => {
                  const formatted = formatCellValue(row[col.name]);
                  return (
                    <td
                      key={col.name}
                      title={formatted}
                      className="py-2 px-3 text-slate-700 max-w-[260px] truncate whitespace-nowrap"
                    >
                      {formatted}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>

        {!loading && rows.length === 0 && (
          <div className="py-10 text-center text-xs text-slate-400">
            No se encontraron registros en dbo.{table}.
          </div>
        )}
      </div>

      {/* === SEGMENTO: PAGINACIÓN === */}
      <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
        <span>
          Página <strong>{page}</strong> de <strong>{totalPages}</strong>
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => onChangePage(Math.max(1, page - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            <ChevronLeft size={13} /> Anterior
          </button>
          <button
            type="button"
            disabled={page >= totalPages || loading}
            onClick={() => onChangePage(Math.min(totalPages, page + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
          >
            Siguiente <ChevronRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}