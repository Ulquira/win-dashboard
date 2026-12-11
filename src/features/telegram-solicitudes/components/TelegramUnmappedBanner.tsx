import { useState } from 'react';
import { AlertTriangle, Check } from 'lucide-react';
import type {
  TelegramCargo,
  TelegramUnmappedAsesor,
} from '../types/telegram.types';

// === SEGMENTO: BANDEJA RÁPIDA DE RESPONDEDORES SIN HOMOLOGAR CON SELECTOR DE CARGO ===
interface TelegramUnmappedBannerProps {
  unmapped: TelegramUnmappedAsesor[];
  datalistId: string;
  saving: boolean;
  onAssign: (
    nombreRespondedor: string,
    nombreCorto: string,
    cargo: TelegramCargo
  ) => Promise<unknown>;
}

export function TelegramUnmappedBanner({
  unmapped,
  datalistId,
  saving,
  onAssign,
}: TelegramUnmappedBannerProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cargos, setCargos] = useState<Record<string, TelegramCargo>>({});

  if (unmapped.length === 0) return null;

  const handleSave = async (rawName: string) => {
    const target = (drafts[rawName] || '').trim();
    if (!target) return;
    const selectedCargo = cargos[rawName] || 'Asesor';
    await onAssign(rawName, target, selectedCargo);
    setDrafts((prev) => {
      const copy = { ...prev };
      delete copy[rawName];
      return copy;
    });
    setCargos((prev) => {
      const copy = { ...prev };
      delete copy[rawName];
      return copy;
    });
  };

  return (
    <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-amber-900">
          <AlertTriangle size={16} className="text-amber-600 shrink-0" />
          <div>
            <h4 className="text-xs font-extrabold uppercase">
              Detectados en BD sin Homologar ({unmapped.length})
            </h4>
            <p className="text-[11px] text-amber-700">
              Asigna su Nombre Corto y Cargo (Asesor / Supervisor) para consolidarlos en los gráficos
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5 max-h-56 overflow-y-auto pr-1">
        {unmapped.map((u) => {
          const currentCargo = cargos[u.nombreRespondedor] || 'Asesor';
          return (
            <div
              key={u.nombreRespondedor}
              className="bg-white border border-amber-200/80 rounded-xl p-2.5 flex items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0 flex-1">
                <div
                  className="font-bold text-slate-900 truncate"
                  title={u.nombreRespondedor}
                >
                  {u.nombreRespondedor}
                </div>
                <div className="text-[10px] text-slate-500 tabular-nums">
                  {u.totalCasos.toLocaleString('es-PE')} casos en BD
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  type="text"
                  list={datalistId}
                  placeholder="Nombre corto..."
                  value={drafts[u.nombreRespondedor] || ''}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [u.nombreRespondedor]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSave(u.nombreRespondedor);
                  }}
                  className="w-32 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] text-slate-800 focus:outline-none focus:border-[#FF5500]"
                />
                <select
                  value={currentCargo}
                  onChange={(e) =>
                    setCargos((prev) => ({
                      ...prev,
                      [u.nombreRespondedor]: e.target.value as TelegramCargo,
                    }))
                  }
                  className="px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 text-[10.5px] font-bold text-slate-700 focus:outline-none focus:border-[#FF5500] cursor-pointer"
                >
                  <option value="Asesor">Asesor</option>
                  <option value="Supervisor">Supervisor</option>
                </select>
                <button
                  type="button"
                  disabled={saving || !(drafts[u.nombreRespondedor] || '').trim()}
                  onClick={() => void handleSave(u.nombreRespondedor)}
                  className="p-1.5 rounded-lg bg-[#FF5500] hover:bg-[#e64d00] disabled:opacity-40 text-white cursor-pointer"
                  title="Guardar homologación"
                >
                  <Check size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}