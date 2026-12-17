import { useEffect, useState } from 'react';
import { CheckCircle2, ImagePlus, Loader2, ShieldCheck, Trash2, X } from 'lucide-react';
import { fetchFotoPlantilla, saveFotoPlantilla } from '../services/fotosTecnicosService';
import type { FotoPlantillaConfig, TemplateEnhanceMode } from '../types/fotosTecnicos.types';

// === SEGMENTO: MODAL CONFIGURADOR DE PLANTILLA OFICIAL WIN PARA NANO BANANA 3 ===
interface PlantillaGuiaModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved?: (cfg: FotoPlantillaConfig) => void;
}

function resizeImageFileToDataUrl(file: File, maxSide = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagen no válido.'));
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.9));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function PlantillaGuiaModal({ isOpen, onClose, onSaved }: PlantillaGuiaModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [modeloCarnet, setModeloCarnet] = useState<string | null>(null);
  const [kitLogos, setKitLogos] = useState<string | null>(null);
  const [modoUniforme, setModoUniforme] = useState<TemplateEnhanceMode>('RESPETAR_ROPA_REAL');
  const [notasExtra, setNotasExtra] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    setMsg(null);
    fetchFotoPlantilla()
      .then((res) => {
        if (res?.config) {
          setModeloCarnet(res.config.modelo_carnet);
          setKitLogos(res.config.kit_logos);
          setModoUniforme(res.config.modo_uniforme);
          setNotasExtra(res.config.notas_extra || '');
        }
      })
      .catch((err) => setMsg(err?.message || 'Error cargando plantilla.'))
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    slot: 'CARNET' | 'KIT'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file, 1024);
      if (slot === 'CARNET') setModeloCarnet(dataUrl);
      else setKitLogos(dataUrl);
    } catch (err: any) {
      setMsg(err?.message || 'Archivo inválido');
    } finally {
      e.target.value = '';
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await saveFotoPlantilla({
        modelo_carnet: modeloCarnet,
        kit_logos: kitLogos,
        modo_uniforme: modoUniforme,
        notas_extra: notasExtra,
      });
      onSaved?.(res.config);
      onClose();
    } catch (err: any) {
      setMsg(err?.message || 'No se pudo guardar la plantilla.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h3 className="text-base font-black text-slate-900 flex items-center gap-2">
              <ShieldCheck size={18} className="text-[#FF5500]" />
              Plantilla Oficial WIN para Nano Banana 3
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Sube recortes limpios (PNG/JPG sin textos ni ejemplos con "X") para guiar encuadre y logos WIN.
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

        <div className="p-5 overflow-y-auto space-y-4 text-xs bg-slate-50/50">
          {loading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-slate-500">
              <Loader2 size={18} className="animate-spin text-[#FF5500]" />
              <span>Cargando configuración actual...</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-800">
                      1. Guía Visual para Revisores (Opcional)
                    </span>
                    {modeloCarnet && (
                      <button
                        type="button"
                        onClick={() => setModeloCarnet(null)}
                        className="text-rose-600 hover:underline inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Trash2 size={11} /> Quitar
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Solo referencia en pantalla (no se envía a la IA para evitar que copie otro rostro).
                  </p>
                  <label className="aspect-[4/4.2] w-full rounded-xl border-2 border-dashed border-slate-200 hover:border-[#FF5500] bg-slate-50 flex flex-col items-center justify-center overflow-hidden cursor-pointer transition">
                    {modeloCarnet ? (
                      <img src={modeloCarnet} alt="Modelo Carnet" className="w-full h-full object-contain bg-white" />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400 p-4 text-center">
                        <ImagePlus size={24} className="text-[#FF5500]" />
                        <span className="font-bold text-slate-600">Subir PNG / JPG</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleFileChange(e, 'CARNET')}
                    />
                  </label>
                </div>

                <div className="bg-white border border-orange-200 rounded-2xl p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-slate-900">
                      2. Prendas y Logos WIN (SIN PERSONA)
                    </span>
                    {kitLogos && (
                      <button
                        type="button"
                        onClick={() => setKitLogos(null)}
                        className="text-rose-600 hover:underline inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                      >
                        <Trash2 size={11} /> Quitar
                      </button>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Sube SOLO las prendas sueltas sin rostro (casco + chaleco + polo gris). Se usa al pulsar "Aplicar Uniforme Plantilla".
                  </p>
                  <label className="aspect-[4/4.2] w-full rounded-xl border-2 border-dashed border-slate-200 hover:border-[#FF5500] bg-slate-50 flex flex-col items-center justify-center overflow-hidden cursor-pointer transition">
                    {kitLogos ? (
                      <img src={kitLogos} alt="Kit Uniforme WIN" className="w-full h-full object-contain bg-white" />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-slate-400 p-4 text-center">
                        <ImagePlus size={24} className="text-[#FF5500]" />
                        <span className="font-bold text-slate-600">Subir PNG / JPG</span>
                      </div>
                    )}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={(e) => void handleFileChange(e, 'KIT')}
                    />
                  </label>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <span className="font-extrabold text-slate-800 block">
                  Modo predeterminado al pulsar "Mejorar IA"
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setModoUniforme('RESPETAR_ROPA_REAL')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      modoUniforme === 'RESPETAR_ROPA_REAL'
                        ? 'border-[#FF5500] bg-[#FFF0E5]/50 ring-1 ring-[#FF5500]'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-slate-900">Respetar uniforme real</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Iguala encuadre carnet, fondo blanco #FFFFFF y cuida el logo sin cambiar su ropa.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setModoUniforme('HOMOLOGAR_UNIFORME_WIN')}
                    className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                      modoUniforme === 'HOMOLOGAR_UNIFORME_WIN'
                        ? 'border-[#FF5500] bg-[#FFF0E5]/50 ring-1 ring-[#FF5500]'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-extrabold text-slate-900">Homologar uniforme WIN</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Coloca casco, chaleco naranja con logo "win" y polo gris conservando su rostro real.
                    </div>
                  </button>
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1.5">
                <label className="font-extrabold text-slate-800 block">
                  Instrucción adicional opcional
                </label>
                <input
                  type="text"
                  maxLength={500}
                  value={notasExtra}
                  onChange={(e) => setNotasExtra(e.target.value)}
                  placeholder="Ej: Mantener el fotocheck colgado visible si aparece en la foto original..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-800 focus:outline-none focus:border-[#FF5500]"
                />
              </div>

              {msg && (
                <div className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 font-bold">
                  {msg}
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3.5 bg-white border-t border-slate-100 flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={saving || loading}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e04b00] disabled:opacity-40 text-white font-extrabold cursor-pointer"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
            <span>Guardar Plantilla IA</span>
          </button>
        </div>
      </div>
    </div>
  );
}