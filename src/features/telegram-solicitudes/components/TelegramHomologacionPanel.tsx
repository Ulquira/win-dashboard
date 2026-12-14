import { useMemo, useState } from 'react';
import {
  Plus,
  Search,
  Pencil,
  Trash2,
  Check,
  X,
  Download,
  RefreshCw,
  Users,
  ShieldCheck,
} from 'lucide-react';
import { useTelegramHomologacion } from '../hooks/useTelegramHomologacion';
import type { TelegramHomologacionFilterParams } from '../services/telegramService';
import { TelegramUnmappedBanner } from './TelegramUnmappedBanner';
import type {
  TelegramCargo,
  TelegramCargoFilter,
  TelegramHomologacionRule,
} from '../types/telegram.types';

// === SEGMENTO: TABLA EDITABLE DE CONTROL DE HOMOLOGACIÓN SEGMENTADA POR FILTROS ===
interface TelegramHomologacionPanelProps {
  filters?: TelegramHomologacionFilterParams;
  cargoFilter?: TelegramCargoFilter;
  onChangeCargo?: (cargo: TelegramCargoFilter) => void;
}

export function TelegramHomologacionPanel({
  filters,
  cargoFilter,
  onChangeCargo,
}: TelegramHomologacionPanelProps) {
  const {
    data,
    loading,
    statsLoading,
    statsReady,
    error,
    statsError,
    saving,
    deleting,
    mutationError,
    upsertRule,
    deleteRule,
    refresh,
  } = useTelegramHomologacion(true, filters);

  const [newResp, setNewResp] = useState('');
  const [newCorto, setNewCorto] = useState('');
  const [newCargo, setNewCargo] = useState<TelegramCargo>('Asesor');
  const [search, setSearch] = useState('');
  const [localCargoFilter, setLocalCargoFilter] = useState<TelegramCargoFilter>('TODOS');
  const [onlyWithCases, setOnlyWithCases] = useState<boolean>(false);

  const effectiveCargoFilter = cargoFilter ?? localCargoFilter;
  const handleSelectCargo = (next: TelegramCargoFilter) => {
    setLocalCargoFilter(next);
    if (onChangeCargo) onChangeCargo(next);
  };

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editResp, setEditResp] = useState('');
  const [editCorto, setEditCorto] = useState('');
  const [editCargo, setEditCargo] = useState<TelegramCargo>('Asesor');

  const datalistId = 'tg-homolog-nombres-cortos';
  const rules = data?.rules || [];

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rules.filter((r) => {
      const ruleCargo = r.cargo || 'Asesor';
      if (effectiveCargoFilter !== 'TODOS' && ruleCargo !== effectiveCargoFilter) {
        return false;
      }
      if (onlyWithCases && r.totalCasosBd <= 0) {
        return false;
      }
      if (!q) return true;
      return (
        r.nombreRespondedor.toLowerCase().includes(q) ||
        r.nombreCorto.toLowerCase().includes(q) ||
        ruleCargo.toLowerCase().includes(q)
      );
    });
  }, [rules, search, effectiveCargoFilter, onlyWithCases]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newResp.trim() || !newCorto.trim()) return;
    await upsertRule({
      nombreRespondedor: newResp.trim(),
      nombreCorto: newCorto.trim(),
      cargo: newCargo,
    });
    setNewResp('');
    setNewCorto('');
    setNewCargo('Asesor');
  };

  const startEdit = (rule: TelegramHomologacionRule) => {
    setEditingId(rule.id);
    setEditResp(rule.nombreRespondedor);
    setEditCorto(rule.nombreCorto);
    setEditCargo(rule.cargo || 'Asesor');
  };

  const confirmEdit = async (rule: TelegramHomologacionRule) => {
    if (!editResp.trim() || !editCorto.trim()) return;
    await upsertRule({
      id: rule.id,
      nombreRespondedor: editResp.trim(),
      nombreCorto: editCorto.trim(),
      cargo: editCargo,
    });
    setEditingId(null);
  };

  const handleQuickCargoChange = async (
    rule: TelegramHomologacionRule,
    nextCargo: TelegramCargo
  ) => {
    if ((rule.cargo || 'Asesor') === nextCargo) return;
    await upsertRule({
      id: rule.id,
      nombreRespondedor: rule.nombreRespondedor,
      nombreCorto: rule.nombreCorto,
      cargo: nextCargo,
    });
  };

  const handleExportCsv = () => {
    if (rules.length === 0) return;
    const lines = ['Nombre Respondedor;Nombre corto;Cargo;Casos en BD'];
    for (const r of rules) {
      lines.push(
        `"${r.nombreRespondedor.replace(/"/g, '""')}";"${r.nombreCorto.replace(/"/g, '""')}";"${r.cargo || 'Asesor'}";${r.totalCasosBd}`
      );
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'TB_Nombres_Homologacion_Telegram.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <datalist id={datalistId}>
        {(data?.nombresCortosCatalog || []).map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>

      {(error || mutationError) && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-2.5 rounded-2xl text-xs font-semibold">
          {error || mutationError}
        </div>
      )}

      {statsError && !error && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 px-4 py-2 rounded-2xl text-xs font-medium">
          La tabla de homologación está activa y editable; el conteo secundario de casos tardó en responder ({statsError}).
        </div>
      )}

      {/* === SEGMENTO: BANDEJA DE NOMBRES DETECTADOS EN SQL SERVER SIN HOMOLOGAR === */}
      <TelegramUnmappedBanner
        unmapped={data?.unmapped || []}
        datalistId={datalistId}
        saving={saving}
        onAssign={(nombreRespondedor, nombreCorto, cargo) =>
          upsertRule({ nombreRespondedor, nombreCorto, cargo })
        }
      />

      {/* === SEGMENTO: FORMULARIO PARA AGREGAR NUEVA FILA CON CARGO === */}
      <form
        onSubmit={handleAdd}
        className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-wrap items-end gap-3 text-xs"
      >
        <div className="flex-1 min-w-[200px]">
          <label className="block text-[10.5px] font-extrabold uppercase text-slate-500 mb-1">
            Nombre Respondedor (Telegram / SQL)
          </label>
          <input
            type="text"
            placeholder="Ej: Paola (@PaolaOlorteguiCarlos)"
            value={newResp}
            onChange={(e) => setNewResp(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:border-[#FF5500]"
          />
        </div>

        <div className="flex-1 min-w-[200px]">
          <label className="block text-[10.5px] font-extrabold uppercase text-slate-500 mb-1">
            Nombre Corto (Homologado)
          </label>
          <input
            type="text"
            list={datalistId}
            placeholder="Ej: Paola Olortegui"
            value={newCorto}
            onChange={(e) => setNewCorto(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:border-[#FF5500]"
          />
        </div>

        <div className="w-40">
          <label className="block text-[10.5px] font-extrabold uppercase text-slate-500 mb-1">
            Cargo
          </label>
          <select
            value={newCargo}
            onChange={(e) => setNewCargo(e.target.value as TelegramCargo)}
            className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800 focus:outline-none focus:border-[#FF5500] cursor-pointer"
          >
            <option value="Asesor">Asesor</option>
            <option value="Supervisor">Supervisor</option>
          </select>
        </div>

        <button
          type="submit"
          disabled={saving || !newResp.trim() || !newCorto.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e64d00] disabled:opacity-40 text-white font-extrabold cursor-pointer transition"
        >
          <Plus size={14} />
          <span>{saving ? 'Guardando...' : 'Agregar Fila'}</span>
        </button>
      </form>

      {/* === SEGMENTO: TABLA DE CONTROL EDITABLE CON COLUMNA CARGO === */}
      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-bold text-[11px]">
              <Users size={12} />
              Tabla Homologación ({data?.totalRules || 0} filas → {data?.totalNombresCortos || 0} personas)
            </span>

            {data?.totalSupervisores !== undefined && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-violet-50 text-violet-700 border border-violet-200 font-bold text-[10.5px]">
                <ShieldCheck size={12} />
                {data.totalAsesores ?? 0} Asesores • {data.totalSupervisores} Supervisores
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* FILTRO RÁPIDO POR ACTIVIDAD EN EL SEGMENTO */}
            <button
              type="button"
              onClick={() => setOnlyWithCases((prev) => !prev)}
              className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold border cursor-pointer transition ${
                onlyWithCases
                  ? 'bg-[#FF5500] text-white border-[#FF5500]'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {onlyWithCases ? 'Con casos (>0) ✕' : 'Solo con casos'}
            </button>

            {/* FILTRO RÁPIDO POR CARGO EN TABLA */}
            <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80 text-[10.5px]">
              {(['TODOS', 'Asesor', 'Supervisor'] as const).map((opt) => {
                const active = effectiveCargoFilter === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => handleSelectCargo(opt)}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                      active
                        ? opt === 'Supervisor'
                          ? 'bg-violet-600 text-white shadow-2xs'
                          : opt === 'Asesor'
                            ? 'bg-sky-600 text-white shadow-2xs'
                            : 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt === 'TODOS' ? 'Todos' : opt === 'Asesor' ? 'Asesores' : 'Supervisores'}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-56 focus-within:border-[#FF5500]">
              <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
              <input
                type="text"
                placeholder="Buscar respondedor o nombre..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
              />
            </div>

            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] cursor-pointer"
            >
              <RefreshCw
                size={12}
                className={loading || statsLoading ? 'animate-spin text-[#FF5500]' : ''}
              />
              <span>Actualizar</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              disabled={rules.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-semibold text-[11px] cursor-pointer"
            >
              <Download size={12} /> CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto max-h-[480px] border border-slate-100 rounded-xl">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10.5px] font-bold uppercase text-slate-500">
              <tr>
                <th className="py-2.5 px-3 text-left">Nombre Respondedor</th>
                <th className="py-2.5 px-3 text-left">Nombre Corto</th>
                <th className="py-2.5 px-3 text-left">Cargo</th>
                <th className="py-2.5 px-3 text-right">Casos Exactos BD</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredRules.map((rule) => {
                const isEditing = editingId === rule.id;
                const currentCargo = rule.cargo || 'Asesor';
                const isSup = currentCargo === 'Supervisor';

                return (
                  <tr key={rule.id} className="hover:bg-slate-50/90">
                    <td className="py-2 px-3">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editResp}
                          onChange={(e) => setEditResp(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void confirmEdit(rule);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#FF5500] bg-white font-mono text-[11.5px] text-slate-900 focus:outline-none w-60"
                          autoFocus
                        />
                      ) : (
                        <span className="font-mono text-[11.5px] text-slate-700">
                          {rule.nombreRespondedor}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-3">
                      {isEditing ? (
                        <input
                          type="text"
                          list={datalistId}
                          value={editCorto}
                          onChange={(e) => setEditCorto(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void confirmEdit(rule);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#FF5500] bg-white text-xs font-bold text-slate-900 focus:outline-none w-52"
                        />
                      ) : (
                        <span className="font-extrabold text-slate-900">{rule.nombreCorto}</span>
                      )}
                    </td>

                    <td className="py-2 px-3 whitespace-nowrap">
                      {isEditing ? (
                        <select
                          value={editCargo}
                          onChange={(e) => setEditCargo(e.target.value as TelegramCargo)}
                          className="px-2.5 py-1 rounded-lg border border-[#FF5500] bg-white text-[11px] font-bold text-slate-900 focus:outline-none cursor-pointer"
                        >
                          <option value="Asesor">Asesor</option>
                          <option value="Supervisor">Supervisor</option>
                        </select>
                      ) : (
                        <select
                          value={currentCargo}
                          disabled={saving}
                          onChange={(e) =>
                            void handleQuickCargoChange(rule, e.target.value as TelegramCargo)
                          }
                          title="Cambiar cargo (sincroniza los alias del mismo nombre corto)"
                          className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-extrabold border cursor-pointer focus:outline-none transition ${
                            isSup
                              ? 'bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100'
                              : 'bg-sky-50 text-sky-700 border-sky-200 hover:bg-sky-100'
                          }`}
                        >
                          <option value="Asesor">Asesor</option>
                          <option value="Supervisor">Supervisor</option>
                        </select>
                      )}
                    </td>

                    <td className="py-2 px-3 text-right font-semibold text-slate-600">
                      {!statsReady && statsLoading ? (
                        <span className="text-slate-400 font-normal">...</span>
                      ) : (
                        rule.totalCasosBd.toLocaleString('es-PE')
                      )}
                    </td>

                    <td className="py-2 px-3 text-right whitespace-nowrap">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => void confirmEdit(rule)}
                            className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                            title="Guardar cambios"
                          >
                            <Check size={12} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-lg bg-slate-200 text-slate-700 hover:bg-slate-300 cursor-pointer"
                            title="Cancelar"
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEdit(rule)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                            title="Modificar fila"
                          >
                            <Pencil size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void deleteRule(rule.id)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 cursor-pointer"
                            title="Eliminar fila"
                          >
                            <Trash2 size={12} />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}