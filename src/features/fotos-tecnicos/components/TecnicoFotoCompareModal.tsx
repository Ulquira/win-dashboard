import { useState } from 'react';
import {
  CheckCircle2,
  ImageOff,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  PhotoReviewAction,
  TecnicoFotoItem,
  TemplateEnhanceMode,
} from '../types/fotosTecnicos.types';

// === SEGMENTO: MODAL COMPARATIVO LADO A LADO (Foto_Img vs Img_mejorada) ===
interface TecnicoFotoCompareModalProps {
  item: TecnicoFotoItem | null;
  isEnhancing: boolean;
  isReviewing: boolean;
  onClose: () => void;
  onEnhance: (rowId: string, mode?: TemplateEnhanceMode) => void;
  onReview: (rowId: string, action: PhotoReviewAction, motivo?: string) => void;
}

export function TecnicoFotoCompareModal({
  item,
  isEnhancing,
  isReviewing,
  onClose,
  onEnhance,
  onReview,
}: TecnicoFotoCompareModalProps) {
  const [motivoRechazo, setMotivoRechazo] = useState('');

  if (!item) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full bg-[#FFF0E5] text-[#FF5500] text-[10.5px] font-extrabold uppercase">
                {item.partner}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10.5px] font-bold">
                Doc: {item.documento || '-'}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10.5px] font-semibold">
                Estado: {item.estado}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-black text-slate-900 mt-1">
              {item.nombre_tecnico}
            </h3>
            <p className="text-xs text-slate-500">
              Cuadrilla: <strong className="text-slate-700">{item.cuadrilla || '-'}</strong>
              {item.telefono ? ` • Tel: ${item.telefono}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Comparador Lado a Lado */}
        <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-5 bg-slate-50/60">
          {/* Columna 1: Foto_Img (Original intacta) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-slate-700 uppercase">
                1. Foto Original (Foto_Img)
              </span>
              <span className="text-[10.5px] text-slate-400">Intacta en BD</span>
            </div>
            <div className="aspect-[3/3.6] w-full rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center border border-slate-100">
              {item.foto_original ? (
                <img
                  src={item.foto_original}
                  alt="Foto original"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-slate-400 flex flex-col items-center gap-1.5 text-xs">
                  <ImageOff size={26} />
                  <span>Sin Foto_Img registrada</span>
                </div>
              )}
            </div>
          </div>

          {/* Columna 2: Img_mejorada (Salida Gemini IA) */}
          <div className="bg-white border border-emerald-200 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-extrabold text-emerald-800 uppercase flex items-center gap-1.5">
                <Sparkles size={13} className="text-[#FF5500]" />
                2. Foto Carnet IA (Img_mejorada)
              </span>
              {item.tiene_mejorada && (
                <button
                  type="button"
                  disabled={isReviewing || isEnhancing}
                  onClick={() => onReview(item.row_id, 'DESCARTAR_MEJORA')}
                  className="inline-flex items-center gap-1 text-[10.5px] font-bold text-rose-600 hover:underline cursor-pointer"
                >
                  <RotateCcw size={11} /> Limpiar mejora
                </button>
              )}
            </div>

            <div className="relative aspect-[3/3.6] w-full rounded-xl bg-white overflow-hidden flex items-center justify-center border border-dashed border-slate-200">
              {item.img_mejorada ? (
                <img
                  src={item.img_mejorada}
                  alt="Foto mejorada con IA"
                  className="w-full h-full object-contain"
                />
              ) : (
                <div className="text-slate-400 flex flex-col items-center gap-2 text-xs p-6 text-center">
                  <Sparkles size={26} className="text-orange-300" />
                  <span>Aún no se ha generado versión mejorada en Img_mejorada.</span>
                </div>
              )}

              {isEnhancing && (
                <div className="absolute inset-0 bg-slate-900/70 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
                  <Loader2 size={26} className="animate-spin text-[#FF5500]" />
                  <span className="text-xs font-extrabold">
                    Aplicando encuadre pecho arriba y fondo blanco (#FFFFFF)...
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Barra inferior de acciones */}
        <div className="px-5 py-3.5 bg-white border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!item.tiene_original || isEnhancing}
              onClick={() => onEnhance(item.row_id, 'RESPETAR_ROPA_REAL')}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e04b00] disabled:opacity-40 text-white font-extrabold shadow-sm shadow-orange-500/20 transition cursor-pointer"
            >
              {isEnhancing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              <span>Encuadre + Fondo Blanco</span>
            </button>

            <button
              type="button"
              disabled={!item.tiene_original || isEnhancing}
              onClick={() => onEnhance(item.row_id, 'HOMOLOGAR_UNIFORME_WIN')}
              title="Aplica casco, chaleco naranja y logo oficial de la plantilla WIN conservando el rostro"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white font-extrabold transition cursor-pointer"
            >
              <Sparkles size={13} className="text-[#FF5500]" />
              <span>Aplicar Uniforme Plantilla</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              maxLength={50}
              value={motivoRechazo}
              onChange={(e) => setMotivoRechazo(e.target.value)}
              placeholder="Motivo si desaprueba (opcional)..."
              className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 w-52 focus:outline-none focus:border-rose-400"
            />

            <button
              type="button"
              disabled={isReviewing}
              onClick={() =>
                onReview(item.row_id, 'DESAPROBAR', motivoRechazo || item.desaprueba_img || 'OBSERVADA')
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold transition cursor-pointer"
            >
              <XCircle size={14} />
              <span>Desaprobar</span>
            </button>

            <button
              type="button"
              disabled={isReviewing}
              onClick={() => onReview(item.row_id, 'APROBAR')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold transition cursor-pointer"
            >
              <CheckCircle2 size={14} />
              <span>Aprobar Foto</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}