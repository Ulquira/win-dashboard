import {
  X,
  ExternalLink,
  User,
  MapPin,
  Wrench,
  Clock,
  FileText,
  MessageSquare,
  Loader2,
} from 'lucide-react';
import type { RealOrder } from '../../../types/dashboard';
import { useTelegramOrderDetail } from '../hooks/useTelegramOrderDetail';
import {
  calcResponseDuration,
  extractSqlRowEntries,
  formatSqlDateTime,
  getTelegramEstadoBadgeCls,
  readRowField,
} from '../utils/contextParser';

// === SEGMENTO: DRAWER LATERAL CON 100% DE COLUMNAS SQL Y CONTEXTO DINÁMICO ===
interface TelegramOrderDetailDrawerProps {
  selectedRow: Record<string, any> | null;
  onClose: () => void;
  onOpenGlobalDrawer?: (order: RealOrder) => void;
}

export function TelegramOrderDetailDrawer({
  selectedRow,
  onClose,
  onOpenGlobalDrawer,
}: TelegramOrderDetailDrawerProps) {
  const {
    ordenId,
    parsedContext,
    order360,
    loadingOrder,
    telegramHistory,
    loadingHistory,
  } = useTelegramOrderDetail(selectedRow);

  if (!selectedRow) return null;

  const solId = readRowField(selectedRow, 'id');
  const estadoTg = formatSqlDateTime(readRowField(selectedRow, 'estado'));
  const duracion = calcResponseDuration(
    readRowField(selectedRow, 'fecha_creacion'),
    readRowField(selectedRow, 'fecha_respuesta')
  );
  const allSqlEntries = extractSqlRowEntries(selectedRow);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-xs flex justify-end"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white h-full overflow-y-auto p-6 shadow-2xl border-l border-slate-200 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* === SEGMENTO: CABECERA DE LA ORDEN === */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[11px] font-extrabold uppercase">
                {order360?.servicio_tipo || order360?.producto || 'Solicitud Telegram'}
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${getTelegramEstadoBadgeCls(
                  estadoTg
                )}`}
              >
                Telegram: {estadoTg}
              </span>
              {order360?.estado_ot && (
                <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white text-[10.5px] font-bold">
                  OT: {order360.estado_ot}
                </span>
              )}
            </div>

            <h3 className="text-xl font-black text-slate-900">
              {ordenId ? `Orden #${ordenId}` : `Solicitud Telegram #${solId ?? '-'}`}
            </h3>
            <p className="text-xs text-slate-500 font-medium">
              {order360?.cliente || parsedContext.nombre || 'Sin titular registrado'}
              {order360?.ticket ? ` • Ticket: ${order360.ticket}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {order360 && onOpenGlobalDrawer && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenGlobalDrawer(order360);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FF5500] hover:bg-[#e64d00] text-white text-xs font-bold transition cursor-pointer"
              >
                <span>Ficha 360 / Chat</span>
                <ExternalLink size={13} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 transition cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* === SEGMENTO: DESGLOSE OPERATIVO EN BD_PHOENIX === */}
        <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 uppercase">
              <Wrench size={13} className="text-[#FF5500]" />
              Desglose de la Orden
            </span>
            {loadingOrder && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[#FF5500] font-semibold">
                <Loader2 size={12} className="animate-spin" /> Consultando BD...
              </span>
            )}
          </div>

          {order360 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div className="bg-white rounded-xl p-3 border border-slate-200/70">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <User size={11} /> Cliente / Contacto
                </div>
                <div className="font-bold text-slate-900 mt-0.5">{order360.cliente || '-'}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Doc: {order360.numero_documento || '-'} • Tel: {order360.telefono || '-'}
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-slate-200/70">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <Wrench size={11} /> Partner / Cuadrilla
                </div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {order360.proveedor_ot || order360.partner || '-'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                  {order360.cuadrilla_completa || order360.cuadrilla || '-'}
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-slate-200/70">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <MapPin size={11} /> Ubicación Operativa
                </div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {order360.sector_operativo || '-'} • {order360.distrito || '-'}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  {order360.direccion_cliente || 'Sin dirección especificada'}
                </div>
              </div>

              <div className="bg-white rounded-xl p-3 border border-slate-200/70">
                <div className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
                  <FileText size={11} /> Servicio y Seguimiento
                </div>
                <div className="font-bold text-slate-900 mt-0.5">
                  {order360.producto || '-'} ({order360.fecha_solicitud_fmt || '-'})
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  WSP: {order360.se_envio_wsp || 'NO'} ({order360.estado_wsp || '-'}) • Tracking:{' '}
                  {order360.ingreso_tracking || 'NO'}
                </div>
              </div>
            </div>
          ) : !loadingOrder ? (
            <div className="text-xs text-slate-500 bg-white rounded-xl p-3 border border-slate-200/70">
              {ordenId
                ? `La orden #${ordenId} no registra ficha adicional en BD_Phoenix.`
                : 'Solicitud sin orden_id numérico en contexto.'}
            </div>
          ) : null}
        </div>

        {/* === SEGMENTO: TODAS LAS COLUMNAS SQL DE LA TABLA + TODAS LAS LLAVES DE CONTEXTO === */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 uppercase">
              <MessageSquare size={13} className="text-[#FF5500]" />
              Columnas de la Tabla SQL ({allSqlEntries.length})
            </span>
            {duracion && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 text-[11px] font-bold">
                <Clock size={11} /> Atención: {duracion}
              </span>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
            {allSqlEntries.map((col) => (
              <div key={col.key} className="bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                <div className="text-[10px] text-slate-400 font-bold uppercase truncate">
                  {col.key}
                </div>
                <div className="font-bold text-slate-900 mt-0.5 break-words">{col.value}</div>
              </div>
            ))}
          </div>

          {parsedContext.entries.length > 0 && (
            <div className="pt-2 border-t border-slate-100">
              <div className="text-[10.5px] font-bold uppercase text-slate-400 mb-2">
                Campos enviados en Contexto ({parsedContext.entries.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {parsedContext.entries.map((item) => (
                  <div
                    key={item.key}
                    className="px-3 py-2 rounded-xl border border-slate-100 bg-slate-50/70 flex flex-col"
                  >
                    <span className="text-[10px] font-bold uppercase text-slate-400">
                      {item.label} ({item.key})
                    </span>
                    <span className="text-xs font-semibold text-slate-800 break-words">
                      {item.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* === SEGMENTO: HISTORIAL TELEGRAM DE LA ORDEN === */}
        {ordenId && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-extrabold text-slate-800 uppercase">
                Historial Telegram de la Orden #{ordenId} ({telegramHistory.length})
              </h4>
              {loadingHistory && <Loader2 size={13} className="animate-spin text-[#FF5500]" />}
            </div>

            <div className="space-y-2">
              {telegramHistory.map((hRow, idx) => {
                const hId = readRowField(hRow, 'id');
                const hTipo = formatSqlDateTime(readRowField(hRow, 'tipo_solicitud'));
                const hEstado = formatSqlDateTime(readRowField(hRow, 'estado'));
                const hAsesor = formatSqlDateTime(readRowField(hRow, 'asesor_nombre'));
                const hIni = readRowField(hRow, 'fecha_creacion');
                const hDur = calcResponseDuration(hIni, readRowField(hRow, 'fecha_respuesta'));

                return (
                  <div
                    key={`${hId}-${idx}`}
                    className={`rounded-xl p-3 border text-xs flex items-center justify-between gap-3 ${
                      String(hId) === String(solId)
                        ? 'bg-[#FFF0E5]/50 border-[#FF5500]'
                        : 'bg-white border-slate-200/80'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-extrabold text-slate-900 uppercase">{hTipo}</span>
                        <span className="text-[10.5px] text-slate-400 font-mono">ID #{hId}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        Asesor: <strong className="text-slate-700">{hAsesor}</strong>
                        {hDur ? ` • Respuesta en ${hDur}` : ''}
                      </div>
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${getTelegramEstadoBadgeCls(
                          hEstado
                        )}`}
                      >
                        {hEstado}
                      </span>
                      <div className="text-[10.5px] text-slate-400 tabular-nums">
                        {formatSqlDateTime(hIni)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}