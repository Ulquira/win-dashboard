// === SEGMENTO: TIPOS Y DICCIONARIO OPCIONAL DE ETIQUETAS LEGIBLES ===
export interface ParsedContextInfo {
  ordenId: number | null;
  nombre: string | null;
  prettyJson: string | null;
  rawObj: Record<string, any>;
  entries: { key: string; label: string; value: string }[];
}

const CONTEXT_KEY_LABELS: Record<string, string> = {
  orden_id: 'N° Orden',
  nombre: 'Solicitante / Técnico',
  codigo: 'Código',
  token_cl: 'Token Cliente',
  tipo_dni: 'Tipo Solicitante',
  dni: 'Documento / DNI',
  telefono: 'Teléfono',
  cliente: 'Cliente',
  cto: 'CTO / Caja',
  puerto: 'Puerto',
  potencia: 'Potencia Óptica',
  motivo: 'Motivo',
  observacion: 'Observación',
  coordenadas: 'Coordenadas',
  ubicacion: 'Ubicación',
};

export function humanizeDynamicKey(rawKey: string): string {
  const lower = rawKey.toLowerCase();
  if (CONTEXT_KEY_LABELS[lower]) return CONTEXT_KEY_LABELS[lower];
  return rawKey
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

// === SEGMENTO: EXTRACTOR DINÁMICO DE JSON Y DESCUBRIMIENTO AUTOMÁTICO DE COLUMNAS ===
export function parseContextColumn(raw: unknown): ParsedContextInfo {
  if (!raw || typeof raw !== 'string') {
    return { ordenId: null, nombre: null, prettyJson: null, rawObj: {}, entries: [] };
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) {
    return { ordenId: null, nombre: null, prettyJson: null, rawObj: {}, entries: [] };
  }
  try {
    const obj = JSON.parse(trimmed);
    const rawOrd =
      obj?.orden_id ?? obj?.ordenId ?? obj?.OrdenId ?? obj?.orden ?? obj?.nro_orden ?? null;
    const cleanDigits = rawOrd ? String(rawOrd).replace(/\D/g, '') : '';
    const numOrd = cleanDigits.length >= 5 ? Number(cleanDigits) : null;
    const nombre = obj?.nombre ?? obj?.tecnico ?? obj?.cuadrilla ?? obj?.cliente ?? null;

    const entries = Object.entries(obj || {})
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(([k, v]) => ({
        key: k,
        label: humanizeDynamicKey(k),
        value: typeof v === 'object' ? JSON.stringify(v) : String(v),
      }));

    return {
      ordenId: numOrd,
      nombre: nombre ? String(nombre) : null,
      prettyJson: JSON.stringify(obj, null, 2),
      rawObj: obj || {},
      entries,
    };
  } catch {
    return { ordenId: null, nombre: null, prettyJson: trimmed, rawObj: {}, entries: [] };
  }
}

export function extractDynamicContextKeys(
  rows: Record<string, any>[],
  contextColName: string | null
): string[] {
  if (!contextColName || rows.length === 0) return [];
  const keySet = new Set<string>();
  for (const r of rows) {
    const parsed = parseContextColumn(r[contextColName]);
    for (const k of Object.keys(parsed.rawObj)) {
      keySet.add(k);
    }
  }
  return Array.from(keySet);
}

export function extractSqlRowEntries(
  row: Record<string, any>
): { key: string; label: string; value: string }[] {
  return Object.entries(row)
    .filter(([k]) => {
      const low = k.toLowerCase();
      return low !== 'origen_tabla' && low !== 'contexto';
    })
    .map(([k, v]) => ({
      key: k,
      label: humanizeDynamicKey(k),
      value: formatSqlDateTime(v),
    }));
}

// === SEGMENTO: FORMATEADORES DE FECHAS, DURACIÓN Y ESTADOS ===
export function formatSqlDateTime(val: unknown): string {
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

export function calcResponseDuration(startRaw: unknown, endRaw: unknown): string | null {
  if (!startRaw || !endRaw) return null;
  const t1 = Date.parse(String(startRaw));
  const t2 = Date.parse(String(endRaw));
  if (Number.isNaN(t1) || Number.isNaN(t2) || t2 < t1) return null;
  const totalSec = Math.round((t2 - t1) / 1000);
  if (totalSec < 60) return `${totalSec} seg`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins} min`;
}

export function getTelegramEstadoBadgeCls(raw: unknown): string {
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

export function readRowField(row: Record<string, any>, targetLower: string): any {
  for (const k of Object.keys(row)) {
    if (k.toLowerCase() === targetLower) return row[k];
  }
  return null;
}