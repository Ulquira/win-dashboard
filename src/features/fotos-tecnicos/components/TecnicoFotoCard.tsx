import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  ImageOff,
  Loader2,
  Phone,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { fetchTecnicoFotoDetail } from '../services/fotosTecnicosService';
import type { TecnicoFotoItem } from '../types/fotosTecnicos.types';

// === SEGMENTO: TARJETA VISUAL DE FOTO DEL TÉCNICO (INCLUYE SIN FOTO Y PENDIENTE) ===
interface TecnicoFotoCardProps {
  item: TecnicoFotoItem;
  isEnhancing: boolean;
  onEnhance: (rowId: string) => void;
  onInspect: (item: TecnicoFotoItem) => void;
}

export function TecnicoFotoCard({
  item,
  isEnhancing,
  onEnhance,
  onInspect,
}: TecnicoFotoCardProps) {
  const [showOriginal, setShowOriginal] = useState(false);
  const [lazyOriginal, setLazyOriginal] = useState<string | null>(null);
  const [loadingOrig, setLoadingOrig] = useState(false);

  const resolvedOriginal = item.foto_original || lazyOriginal;
  const activePhoto =
    showOriginal || !item.img_mejorada
      ? resolvedOriginal || item.img_mejorada
      : item.img_mejorada;

  const handleToggleOriginal = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!showOriginal && !resolvedOriginal && item.tiene_original) {
      setLoadingOrig(true);
      try {
        const res = await fetchTecnicoFotoDetail(item.row_id);
        if (res?.row?.foto_original) {
          setLazyOriginal(res.row.foto_original);
        }
      } catch {
        // Fallback silencioso
      } finally {
        setLoadingOrig(false);
      }
    }
    setShowOriginal((prev) => !prev);
  };

  const isShowingAi = Boolean(item.img_mejorada && !showOriginal);

  return (
    <div
      className={`bg-white border rounded-2xl overflow-hidden shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-col justify-between transition group ${
        item.estado_revision === 'SIN_FOTO'
          ? 'border-rose-200/80 hover:border-rose-400'
          : 'border-slate-200/80 hover:border-[#FF5500]'
      }`}
    >
      {/* === SEGMENTO: LIENZO DE RETRATO 3:4 ESTILO FOTO CARNET === */}
      <div
        onClick={() => onInspect(item)}
        className={`relative aspect-[4/4.3] w-full overflow-hidden cursor-pointer flex items-center justify-center ${
          activePhoto ? 'bg-slate-100' : 'bg-rose-50/50'
        }`}
      >
        {activePhoto ? (
          <img
            src={activePhoto}
            alt={item.nombre_tecnico}
            loading="lazy"
            className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="flex flex-col items-center gap-1.5 text-rose-400 px-4 text-center">
            <ImageOff size={30} />
            <span className="text-xs font-extrabold text-rose-700">Sin Fotografía</span>
            <span className="text-[10px] text-slate-400">Técnico sin imagen cargada</span>
          </div>
        )}

        {/* Badges superiores */}
        <div className="absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-1.5 pointer-events-none">
          <span className="px-2 py-0.5 rounded-lg bg-slate-900/75 backdrop-blur-xs text-white text-[10px] font-extrabold uppercase truncate max-w-[60%]">
            {item.partner}
          </span>

          {isShowingAi ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600/95 text-white text-[10px] font-extrabold shadow-xs">
              <Sparkles size={10} /> IA Carnet
            </span>
          ) : item.tiene_original ? (
            <span className="px-2 py-0.5 rounded-lg bg-white/90 text-slate-700 border border-slate-200 text-[10px] font-bold">
              Original
            </span>
          ) : null}
        </div>

        {/* Toggle rápido Antes / Después si existe Img_mejorada */}
        {item.tiene_original && item.tiene_mejorada && (
          <button
            type="button"
            disabled={loadingOrig}
            onClick={(e) => void handleToggleOriginal(e)}
            className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-[10px] font-bold backdrop-blur-xs transition cursor-pointer"
          >
            {loadingOrig ? 'Cargando...' : showOriginal ? 'Ver Mejorada IA' : 'Ver Original'}
          </button>
        )}

        {/* Estado de revisión exacto */}
        {item.estado_revision === 'APROBADA' && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100/95 text-emerald-800 border border-emerald-300 text-[10px] font-extrabold">
            <CheckCircle2 size={11} /> Aprobada
          </span>
        )}
        {item.estado_revision === 'PENDIENTE' && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100/95 text-amber-800 border border-amber-300 text-[10px] font-extrabold">
            <Clock size={11} /> Pendiente
          </span>
        )}
        {item.estado_revision === 'DESAPROBADA' && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-100/95 text-rose-800 border border-rose-300 text-[10px] font-extrabold">
            <XCircle size={11} /> {item.desaprueba_img || 'Desaprobada'}
          </span>
        )}

        {isEnhancing && (
          <div className="absolute inset-0 bg-slate-900/65 backdrop-blur-xs flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
            <Loader2 size={24} className="animate-spin text-[#FF5500]" />
            <span className="text-xs font-extrabold">Mejorando retrato con Nano Banana 3...</span>
            <span className="text-[10px] text-slate-300">Fondo blanco y encuadre carnet</span>
          </div>
        )}
      </div>

      {/* === SEGMENTO: METADATOS Y ACCIONES DEL TÉCNICO === */}
      <div className="p-3.5 space-y-2.5 text-xs">
        <div>
          <div
            className="font-extrabold text-slate-900 truncate text-[12.5px]"
            title={item.nombre_tecnico}
          >
            {item.nombre_tecnico}
          </div>
          <div
            className="text-[10.5px] text-slate-500 truncate mt-0.5"
            title={item.cuadrilla}
          >
            {item.cuadrilla || 'Sin código de cuadrilla'}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] text-slate-600 pt-1.5 border-t border-slate-100 tabular-nums">
          <span className="inline-flex items-center gap-1 font-semibold">
            <UserCheck size={11} className="text-[#FF5500]" />
            {item.documento || 'Sin doc.'}
          </span>
          {item.telefono && (
            <span className="inline-flex items-center gap-1 text-slate-500">
              <Phone size={10} />
              {item.telefono}
            </span>
          )}
          <span
            className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold uppercase ${
              item.estado.toUpperCase().includes('ACTIV')
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {item.estado}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1.5 pt-1">
          <button
            type="button"
            disabled={!item.tiene_original || isEnhancing}
            onClick={() => onEnhance(item.row_id)}
            className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-[#FFF0E5] hover:bg-[#FF5500] text-[#FF5500] hover:text-white disabled:opacity-40 font-extrabold text-[11px] transition cursor-pointer"
          >
            <Sparkles size={12} />
            <span>{item.tiene_mejorada ? 'Re-mejorar' : 'Mejorar IA'}</span>
          </button>

          <button
            type="button"
            onClick={() => onInspect(item)}
            className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition cursor-pointer"
          >
            <Eye size={12} />
            <span>Revisar</span>
          </button>
        </div>
      </div>
    </div>
  );
}