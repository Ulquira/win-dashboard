import { useState, useMemo } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Download,
  Database,
  ExternalLink,
  X,
} from 'lucide-react';
import type { TelegramColumnMeta } from '../types/telegram.types';
import {
  formatSqlDateTime,
  getTelegramEstadoBadgeCls,
  parseContextColumn,
} from '../utils/contextParser';

// === SEGMENTO: PROPIEDADES DEL VISOR TABULAR PRINCIPAL ===
interface TelegramTableViewerProps {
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
  onSelectRow: (row: Record<string, any>) => void;
}

export function TelegramTableViewer({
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
  onSelectRow,
}: TelegramTableViewerProps) {
  const [inspectedJson, setInspectedJson] = useState<{ title: string; content: string } | null>(
    null
  );

  const visibleColumns = useMemo(
    () => columns.filter((c) => c.name.toLowerCase() !== 'origen_tabla'),
    [columns]
  );

  const contextColName =
    visibleColumns.find((c) => c.name.toLowerCase() === 'contexto')?.name || null;

  const handleExportCsv = () => {
    if (visibleColumns.length === 0 || rows.length === 0) return;
    const headers = ['ORDEN_ID_CTX', 'NOMBRE_CTX', ...visibleColumns.map((c) => c.name)];
    const lines = [headers.join(';')];

    for (const r of rows) {
      const ctx = contextColName ? parseContextColumn(r[contextColName]) : null;
      const rowCells = [
        ctx?.ordenId ? String(ctx.ordenId) : '',
        ctx?.nombre ? `"${ctx.nombre.replace(/"/g, '""')}"` : '',
        ...visibleColumns.map((col) => `"${formatSqlDateTime(r[col.name]).replace(/"/g, '""')}"`),
      ];
      lines.push(rowCells.join(';'));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `solicitudes_telegram_p${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* === SEGMENTO: BARRA DE BÚSQUEDA Y EXPORTACIÓN === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            <Database size={12} />
            Base Principal
          </span>
          <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 font-semibold text-[11px] tabular-nums">
            {total.toLocaleString('es-PE')} registros
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-64 focus-within:border-[#FF5500]">
            <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar N° Orden, asesor, usuario, ID..."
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

      {/* === SEGMENTO: TABLA INTERACTIVA CON APERTURA DE DESGLOSE === */}
      <div className="overflow-x-auto max-h-[580px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-600">
            <tr>
              {contextColName && (
                <th className="py-2.5 px-3 text-left whitespace-nowrap bg-orange-50/60 text-[#FF5500]">
                  <div>Orden / Solicitante</div>
                  <div className="text-[9px] font-normal lowercase text-slate-400">
                    clic para ver desglose
                  </div>
                </th>
              )}
              {visibleColumns.map((col) => (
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
            {rows.map((row, idx) => {
              const ctx = contextColName ? parseContextColumn(row[contextColName]) : null;

              return (
                <tr
                  key={idx}
                  onClick={() => onSelectRow(row)}
                  className="hover:bg-[#FFF0E5]/40 transition cursor-pointer"
                >
                  {contextColName && (
                    <td className="py-2 px-3 whitespace-nowrap bg-orange-50/20">
                      {ctx?.ordenId ? (
                        <span className="inline-flex items-center gap-1 font-extrabold text-[#FF5500] hover:underline">
                          <span>#{ctx.ordenId}</span>
                          <ExternalLink size={11} />
                        </span>
                      ) : (
                        <span className="text-slate-500 font-semibold">Ver detalle</span>
                      )}
                      {ctx?.nombre && (
                        <div
                          className="text-[10.5px] text-slate-600 max-w-[180px] truncate"
                          title={ctx.nombre}
                        >
                          {ctx.nombre}
                        </div>
                      )}
                    </td>
                  )}

                  {visibleColumns.map((col) => {
                    const colLower = col.name.toLowerCase();
                    const rawVal = row[col.name];
                    const formatted = formatSqlDateTime(rawVal);

                    if (colLower === 'estado') {
                      return (
                        <td key={col.name} className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${getTelegramEstadoBadgeCls(
                              rawVal
                            )}`}
                          >
                            {formatted}
                          </span>
                        </td>
                      );
                    }

                    if (colLower === 'contexto' && ctx?.prettyJson) {
                      return (
                        <td key={col.name} className="py-2 px-3 max-w-[260px] whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setInspectedJson({
                                title: `JSON Crudo Solicitud #${row.ID ?? row.id ?? idx + 1}`,
                                content: ctx.prettyJson!,
                              });
                            }}
                            className="text-left text-slate-600 hover:text-[#FF5500] truncate max-w-[240px] block cursor-pointer font-mono text-[11px]"
                            title="Clic para ver JSON crudo"
                          >
                            {formatted}
                          </button>
                        </td>
                      );
                    }

                    return (
                      <td
                        key={col.name}
                        title={formatted}
                        className="py-2 px-3 text-slate-700 max-w-[240px] truncate whitespace-nowrap"
                      >
                        {formatted}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>

        {!loading && rows.length === 0 && (
          <div className="py-10 text-center text-xs text-slate-400">
            No se encontraron registros con los filtros aplicados.
          </div>
        )}
      </div>

      {/* === SEGMENTO: PAGINACIÓN === */}
      <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
        <span>
          Página <strong>{page}</strong> de <strong>{totalPages.toLocaleString('es-PE')}</strong>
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

      {/* === SEGMENTO: MODAL OPCIONAL DE JSON CRUDO === */}
      {inspectedJson && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setInspectedJson(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg p-5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
              <h4 className="text-xs font-extrabold text-slate-900">{inspectedJson.title}</h4>
              <button
                type="button"
                onClick={() => setInspectedJson(null)}
                className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
              >
                <X size={14} />
              </button>
            </div>
            <pre className="bg-slate-900 text-emerald-300 rounded-xl p-3.5 text-[11px] font-mono overflow-auto max-h-96">
              {inspectedJson.content}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}