import { useMemo, useState } from 'react';
import { KeyRound, CheckCircle2, XCircle, HelpCircle, Search, Users } from 'lucide-react';
import type { TelegramTokenStats } from '../types/telegram.types';

// === SEGMENTO: PANEL DE CUANTIFICACIÓN DE TOKEN (Pin_token vs token_cl) ===
interface TelegramTokenValidationPanelProps {
  tokenStats?: TelegramTokenStats;
  loading: boolean;
}

type TokenFilterMode = 'ALL' | 'ERRORS' | 'PERFECT';

export function TelegramTokenValidationPanel({
  tokenStats,
  loading,
}: TelegramTokenValidationPanelProps) {
  const [search, setSearch] = useState('');
  const [mode, setMode] = useState<TokenFilterMode>('ALL');

  const fmt = (n?: number) => Number(n || 0).toLocaleString('es-PE');

  const total = tokenStats?.totalEvaluables || 0;
  const correctos = tokenStats?.correctos || 0;
  const incorrectos = tokenStats?.incorrectos || 0;
  const sinToken = tokenStats?.sinToken || 0;
  const precisionPct = tokenStats?.precisionPct || 0;

  const okBarPct = total > 0 ? (correctos / total) * 100 : 0;
  const errBarPct = total > 0 ? (incorrectos / total) * 100 : 0;
  const missBarPct = total > 0 ? (sinToken / total) * 100 : 0;

  const visibleTecnicos = useMemo(() => {
    const list = tokenStats?.byTecnico || [];
    const q = search.trim().toLowerCase();

    return list.filter((t) => {
      if (mode === 'ERRORS' && t.incorrectos === 0) return false;
      if (mode === 'PERFECT' && !(t.total > 0 && t.correctos === t.total)) return false;
      if (!q) return true;
      return (
        t.cuadrilla.toLowerCase().includes(q) ||
        t.partner.toLowerCase().includes(q)
      );
    });
  }, [tokenStats?.byTecnico, search, mode]);

  return (
    <div className="bg-white border border-slate-100 rounded-2xl p-5 shadow-[0_4px_20px_-2px_rgba(17,24,39,0.05)] space-y-4">
      {/* CABECERA Y RESUMEN DE PRECISIÓN */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-amber-50 text-amber-600">
            <KeyRound size={16} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-extrabold text-slate-900 uppercase tracking-wide">
                Validación de Token por Técnico (Pin_token vs token_cl)
              </h3>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10.5px] font-extrabold tabular-nums">
                {loading && !tokenStats ? '...' : `${precisionPct}% acierto`}
              </span>
            </div>
            <p className="text-[10.5px] text-slate-400">
              Compara el Pin_token asignado en la orden contra el token_cl ingresado por el técnico
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10.5px]">
          <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200/80">
            <button
              type="button"
              onClick={() => setMode('ALL')}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                mode === 'ALL' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Todos ({fmt(tokenStats?.tecnicosEvaluados)})
            </button>
            <button
              type="button"
              onClick={() => setMode('ERRORS')}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                mode === 'ERRORS' ? 'bg-rose-600 text-white' : 'text-rose-700'
              }`}
            >
              Con error ({fmt(tokenStats?.tecnicosConError)})
            </button>
            <button
              type="button"
              onClick={() => setMode('PERFECT')}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition ${
                mode === 'PERFECT' ? 'bg-emerald-600 text-white' : 'text-emerald-700'
              }`}
            >
              100% OK ({fmt(tokenStats?.tecnicos100Pct)})
            </button>
          </div>

          <div className="flex items-center bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1 w-48 focus-within:border-[#FF5500]">
            <Search size={12} className="text-slate-400 mr-1.5 shrink-0" />
            <input
              type="text"
              placeholder="Buscar técnico o partner..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="bg-transparent text-[11px] text-slate-800 focus:outline-none w-full"
            />
          </div>
        </div>
      </div>

      {/* TARJETAS RESUMEN + BARRA APILADA */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="bg-slate-50 border border-slate-200/70 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-slate-500">
            <span>Técnicos Evaluados</span>
            <Users size={13} className="text-indigo-600" />
          </div>
          <div className="mt-1 text-xl font-black text-slate-900">
            {fmt(tokenStats?.tecnicosEvaluados)}
          </div>
          <div className="text-[10px] text-slate-500">
            {fmt(tokenStats?.tecnicos100Pct)} al 100% • {fmt(tokenStats?.tecnicosConError)} con error
          </div>
        </div>

        <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-emerald-700">
            <span>Token Correcto</span>
            <CheckCircle2 size={13} className="text-emerald-600" />
          </div>
          <div className="mt-1 text-xl font-black text-emerald-800">{fmt(correctos)}</div>
          <div className="text-[10px] text-emerald-700">
            {precisionPct}% de {fmt(total)} solicitudes
          </div>
        </div>

        <div className="bg-rose-50/70 border border-rose-200/70 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-rose-700">
            <span>Token Incorrecto</span>
            <XCircle size={13} className="text-rose-600" />
          </div>
          <div className="mt-1 text-xl font-black text-rose-800">{fmt(incorrectos)}</div>
          <div className="text-[10px] text-rose-700">
            {total > 0 ? ((incorrectos / total) * 100).toFixed(1) : '0.0'}% no coincide
          </div>
        </div>

        <div className="bg-amber-50/70 border border-amber-200/70 rounded-xl p-3">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-amber-700">
            <span>Sin token_cl</span>
            <HelpCircle size={13} className="text-amber-600" />
          </div>
          <div className="mt-1 text-xl font-black text-amber-800">{fmt(sinToken)}</div>
          <div className="text-[10px] text-amber-700">
            {total > 0 ? ((sinToken / total) * 100).toFixed(1) : '0.0'}% sin ingresar
          </div>
        </div>
      </div>

      {/* BARRA DE DISTRIBUCIÓN VISUAL */}
      {total > 0 && (
        <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden flex">
          <div
            className="h-full bg-emerald-500 transition-all"
            style={{ width: `${okBarPct}%` }}
            title={`Correctos: ${fmt(correctos)}`}
          />
          <div
            className="h-full bg-rose-500 transition-all"
            style={{ width: `${errBarPct}%` }}
            title={`Incorrectos: ${fmt(incorrectos)}`}
          />
          <div
            className="h-full bg-amber-400 transition-all"
            style={{ width: `${missBarPct}%` }}
            title={`Sin token_cl: ${fmt(sinToken)}`}
          />
        </div>
      )}

      {/* TABLA DETALLADA POR TÉCNICO / CUADRILLA */}
      <div className="overflow-x-auto max-h-[340px] border border-slate-100 rounded-xl">
        <table className="w-full text-xs">
          <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
            <tr>
              <th className="py-2.5 px-3 text-left">Técnico / Cuadrilla</th>
              <th className="py-2.5 px-3 text-left">Partner</th>
              <th className="py-2.5 px-2.5 text-right">Evaluadas</th>
              <th className="py-2.5 px-2.5 text-right text-emerald-700">Correctos</th>
              <th className="py-2.5 px-2.5 text-right text-rose-700">Incorrectos</th>
              <th className="py-2.5 px-2.5 text-right text-amber-700">Sin token_cl</th>
              <th className="py-2.5 px-3 text-right">% Acierto</th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 tabular-nums">
            {visibleTecnicos.map((t) => {
              const badgeCls =
                t.precisionPct >= 90
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : t.precisionPct >= 60
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200';

              return (
                <tr key={t.cuadrilla} className="hover:bg-slate-50/90">
                  <td className="py-2 px-3 font-bold text-slate-900 max-w-[260px] truncate" title={t.cuadrilla}>
                    {t.cuadrilla}
                  </td>
                  <td className="py-2 px-3 text-slate-600 font-semibold whitespace-nowrap">
                    {t.partner}
                  </td>
                  <td className="py-2 px-2.5 text-right font-bold text-slate-800">
                    {fmt(t.total)}
                  </td>
                  <td className="py-2 px-2.5 text-right font-extrabold text-emerald-700">
                    {fmt(t.correctos)}
                  </td>
                  <td className="py-2 px-2.5 text-right">
                    {t.incorrectos > 0 ? (
                      <span className="px-1.5 py-0.5 rounded-md bg-rose-50 text-rose-700 font-extrabold">
                        {fmt(t.incorrectos)}
                      </span>
                    ) : (
                      <span className="text-slate-300">0</span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-right text-amber-700 font-semibold">
                    {fmt(t.sinToken)}
                  </td>
                  <td className="py-2 px-3 text-right">
                    <span className={`inline-block px-2 py-0.5 rounded-full text-[10.5px] font-extrabold border ${badgeCls}`}>
                      {t.precisionPct}%
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {visibleTecnicos.length === 0 && (
          <div className="py-8 text-center text-xs text-slate-400">
            No se encontraron registros con Pin_token en este filtro.
          </div>
        )}
      </div>
    </div>
  );
}