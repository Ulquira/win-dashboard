import { useState } from 'react';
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
import type { TelegramColumnMeta, TelegramOriginFilter } from '../types/telegram.types';

// === SEGMENTO: PROPIEDADES Y EXTRACTOR DE JSON DE LA COLUMNA CONTEXTO ===
interface TelegramTableViewerProps {
  origen: TelegramOriginFilter;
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
  onOpenOrdenId?: (ordenId: number, contextMeta: Record<string, any>) => void;
}

interface ParsedContextInfo {
  ordenId: number | null;
  nombre: string | null;
  prettyJson: string | null;
  rawObj: Record<string, any>;
}

function parseContextColumn(raw: unknown): ParsedContextInfo {
  if (!raw || typeof raw !== 'string') {
    return { ordenId: null, nombre: null, prettyJson: null, rawObj: {} };
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) {
    return { ordenId: null, nombre: null, prettyJson: null, rawObj: {} };
  }
  try {
    const obj = JSON.parse(trimmed);
    const rawOrd = obj?.orden_id ?? obj?.ordenId ?? obj?.OrdenId ?? obj?.orden ?? null;
    const numOrd = rawOrd && /^\d+$/.test(String(rawOrd).trim()) ? Number(rawOrd) : null;
    const nombre = obj?.nombre ?? obj?.tecnico ?? obj?.cuadrilla ?? obj?.cliente ?? null;
    return {
      ordenId: numOrd,
      nombre: nombre ? String(nombre) : null,
      prettyJson: JSON.stringify(obj, null, 2),
      rawObj: obj || {},
    };
  } catch {
    return { ordenId: null, nombre: null, prettyJson: trimmed, rawObj: {} };
  }
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (val instanceof Date) return val.toISOString().replace('T', ' ').slice(0, 19);
  if (typeof val === 'object') return JSON.stringify(val);
  const str = String(val);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(str)) {
    return str.replace('T', ' ').slice(0, 19);
  }
  return str || '-';
}

function getEstadoBadgeCls(raw: unknown): string {
  const st = String(raw || '').trim().toLowerCase();
  if (st.includes('aprobad') || st.includes('finaliz') || st.includes('complet')) {
    return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  }
  if (st.includes('pendient') || st.includes('espera')) {
    return 'bg-amber-100 text-amber-800 border-amber-200';
  }
  if (st.includes('rechaz') || st.includes('cancel') || st.includes('error')) {
    return 'bg-rose-100 text-rose-800 border-rose-200';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

// === SEGMENTO: VISOR TABULAR UNIFICADO CON EXTRACCIÓN DE ORDEN_ID Y MODAL JSON ===
export function TelegramTableViewer({
  origen,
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
  onOpenOrdenId,
}: TelegramTableViewerProps) {
  const [inspectedJson, setInspectedJson] = useState<{ title: string; content: string } | null>(
    null
  );

  const contextColName = columns.find((c) => c.name.toLowerCase() === 'contexto')?.name || null;

  const handleExportCsv = () => {
    if (columns.length === 0 || rows.length === 0) return;
    const headers = ['ORDEN_ID_CTX', 'NOMBRE_CTX', ...columns.map((c) => c.name)];
    const lines = [headers.join(';')];

    for (const r of rows) {
      const ctx = contextColName ? parseContextColumn(r[contextColName]) : null;
      const rowCells = [
        ctx?.ordenId ? String(ctx.ordenId) : '',
        ctx?.nombre ? `"${ctx.nombre.replace(/"/g, '""')}"` : '',
        ...columns.map((col) => `"${formatCellValue(r[col.name]).replace(/"/g, '""')}"`),
      ];
      lines.push(rowCells.join(';'));
    }

    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `telegram_unificado_${origen.toLowerCase()}_p${page}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* === SEGMENTO: BARRA DE BÚSQUEDA GLOBAL SOBRE LAS 3 TABLAS === */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-semibold text-[11px]">
            <Database size={12} />
            {origen === 'ALL' ? '3 Tablas Unificadas' : `dbo.${origen}`}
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

      {/* === SEGMENTO: TABLA UNIFICADA === */}
      <div className="overflow-x-auto max-h-[580px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-semibold uppercase text-slate-600">
            <tr>
              {contextColName && (
                <th className="py-2.5 px-3 text-left whitespace-nowrap bg-orange-50/60 text-[#FF5500]">
                  <div>Orden / Solicitante</div>
                  <div className="text-[9px] font-normal lowercase text-slate-400">
                    extraído de contexto
                  </div>
                </th>
              )}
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
            {rows.map((row, idx) => {
              const ctx = contextColName ? parseContextColumn(row[contextColName]) : null;

              return (
                <tr key={idx} className="hover:bg-slate-50/90 transition">
                  {contextColName && (
                    <td className="py-2 px-3 whitespace-nowrap bg-orange-50/20">
                      {ctx?.ordenId ? (
                        <button
                          type="button"
                          onClick={() => onOpenOrdenId?.(ctx.ordenId!, ctx.rawObj)}
                          className="inline-flex items-center gap-1 font-extrabold text-[#FF5500] hover:underline cursor-pointer"
                          title="Abrir ficha 360 de la Orden"
                        >
                          <span>#{ctx.ordenId}</span>
                          <ExternalLink size={11} />
                        </button>
                      ) : (
                        <span className="text-slate-400">-</span>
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

                  {columns.map((col) => {
                    const colLower = col.name.toLowerCase();
                    const rawVal = row[col.name];
                    const formatted = formatCellValue(rawVal);

                    if (colLower === 'origen_tabla') {
                      return (
                        <td key={col.name} className="py-2 px-3 whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10.5px] font-semibold">
                            {formatted}
                          </span>
                        </td>
                      );
                    }

                    if (colLower === 'estado') {
                      return (
                        <td key={col.name} className="py-2 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${getEstadoBadgeCls(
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
                            onClick={() =>
                              setInspectedJson({
                                title: `Contexto ID #${row.ID ?? row.id ?? idx + 1} (${row.ORIGEN_TABLA})`,
                                content: ctx.prettyJson!,
                              })
                            }
                            className="text-left text-slate-600 hover:text-[#FF5500] truncate max-w-[240px] block cursor-pointer font-mono text-[11px]"
                            title="Clic para inspeccionar JSON completo"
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

      {/* === SEGMENTO: VISOR MODAL DEL JSON CONTEXTO === */}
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