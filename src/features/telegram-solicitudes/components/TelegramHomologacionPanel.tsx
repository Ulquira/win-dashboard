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
} from 'lucide-react';
import { useTelegramHomologacion } from '../hooks/useTelegramHomologacion';
import { TelegramUnmappedBanner } from './TelegramUnmappedBanner';
import type { TelegramHomologacionRule } from '../types/telegram.types';

// === SEGMENTO: TABLA EDITABLE DE CONTROL DE HOMOLOGACIÓN DE ASESORES ===
export function TelegramHomologacionPanel() {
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
  } = useTelegramHomologacion(true);

  const [newResp, setNewResp] = useState('');
  const [newCorto, setNewCorto] = useState('');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editResp, setEditResp] = useState('');
  const [editCorto, setEditCorto] = useState('');

  const datalistId = 'tg-homolog-nombres-cortos';
  const rules = data?.rules || [];

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.nombreRespondedor.toLowerCase().includes(q) ||
        r.nombreCorto.toLowerCase().includes(q)
    );
  }, [rules, search]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newResp.trim() || !newCorto.trim()) return;
    await upsertRule({ nombreRespondedor: newResp.trim(), nombreCorto: newCorto.trim() });
    setNewResp('');
    setNewCorto('');
  };

  const startEdit = (rule: TelegramHomologacionRule) => {
    setEditingId(rule.id);
    setEditResp(rule.nombreRespondedor);
    setEditCorto(rule.nombreCorto);
  };

  const confirmEdit = async (rule: TelegramHomologacionRule) => {
    if (!editResp.trim() || !editCorto.trim()) return;
    await upsertRule({
      id: rule.id,
      nombreRespondedor: editResp.trim(),
      nombreCorto: editCorto.trim(),
    });
    setEditingId(null);
  };

  const handleExportCsv = () => {
    if (rules.length === 0) return;
    const lines = ['Nombre Respondedor;Nombre corto;Casos en BD'];
    for (const r of rules) {
      lines.push(
        `"${r.nombreRespondedor.replace(/"/g, '""')}";"${r.nombreCorto.replace(/"/g, '""')}";${r.totalCasosBd}`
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

      {/* BANDEJA DE NOMBRES DETECTADOS EN SQL SERVER SIN HOMOLOGAR */}
      <TelegramUnmappedBanner
        unmapped={data?.unmapped || []}
        datalistId={datalistId}
        saving={saving}
        onAssign={(nombreRespondedor, nombreCorto) =>
          upsertRule({ nombreRespondedor, nombreCorto })
        }
      />

      {/* FORMULARIO PARA AGREGAR NUEVA FILA A LA TABLA DE CONTROL */}
      <form
        onSubmit={handleAdd}
        className="bg-white border border-slate-100 rounded-2xl p-4 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] flex flex-wrap items-end gap-3 text-xs"
      >
        <div className="flex-1 min-w-[210px]">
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

        <div className="flex-1 min-w-[210px]">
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

        <button
          type="submit"
          disabled={saving || !newResp.trim() || !newCorto.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FF5500] hover:bg-[#e64d00] disabled:opacity-40 text-white font-extrabold cursor-pointer transition"
        >
          <Plus size={14} />
          <span>{saving ? 'Guardando...' : 'Agregar Fila'}</span>
        </button>
      </form>

      {/* TABLA DE CONTROL EDITABLE */}
      <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#FFF0E5] text-[#FF5500] font-bold text-[11px]">
              <Users size={12} />
              Tabla Homologación ({data?.totalRules || 0} filas → {data?.totalNombresCortos || 0} asesores)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 w-60 focus-within:border-[#FF5500]">
              <Search size={13} className="text-slate-400 mr-1.5 shrink-0" />
              <input
                type="text"
                placeholder="Buscar respondedor o nombre corto..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent text-xs text-slate-800 focus:outline-none w-full"
              />
            </div>

            <button
              type="button"
              onClick={() => refresh()}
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
                <th className="py-2.5 px-3 text-right">Casos Exactos BD</th>
                <th className="py-2.5 px-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums">
              {filteredRules.map((rule) => {
                const isEditing = editingId === rule.id;
                return (
                  <tr key={rule.id} className="hover:bg-slate-50/90">
                    <td className="py-2 px-3">
                      {isEditing ? (
                        <input
                          type="text"
                          value={editResp}
                          onChange={(e) => setEditResp(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') confirmEdit(rule);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#FF5500] bg-white font-mono text-[11.5px] text-slate-900 focus:outline-none w-64"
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
                            if (e.key === 'Enter') confirmEdit(rule);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-[#FF5500] bg-white text-xs font-bold text-slate-900 focus:outline-none w-56"
                        />
                      ) : (
                        <span className="font-extrabold text-slate-900">{rule.nombreCorto}</span>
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
                            onClick={() => confirmEdit(rule)}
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
                            onClick={() => deleteRule(rule.id)}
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