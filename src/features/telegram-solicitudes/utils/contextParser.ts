// === SEGMENTO: TIPOS Y DICCIONARIO DE ETIQUETAS LEGIBLES ===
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

// === SEGMENTO: EXTRACTOR DINÁMICO DE JSON ===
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

// === SEGMENTO: CONVERSIÓN EXACTA UTC -> HORA PERÚ (CAMBIA FECHA Y HORA AL CRUZAR MEDIANOCHE) ===
function formatShiftedUtcMs(utcMs: number, tzOffsetHours: number): string {
  const shifted = new Date(utcMs + tzOffsetHours * 3600_000);
  const yyyy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  const hh = String(shifted.getUTCHours()).padStart(2, '0');
  const mi = String(shifted.getUTCMinutes()).padStart(2, '0');
  const ss = String(shifted.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}:${ss}`;
}

export function formatSqlDateTime(val: unknown, tzOffsetHours: number = -5): string {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? '-' : formatShiftedUtcMs(val.getTime(), tzOffsetHours);
  }
  if (typeof val === 'object') return JSON.stringify(val);

  const str = String(val).trim();
  if (!str) return '-';

  const isoMatch = str.match(
    /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/
  );
  if (isoMatch) {
    const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(str);
    const utcMs = hasExplicitTz
      ? Date.parse(str)
      : Date.UTC(
          Number(isoMatch[1]),
          Number(isoMatch[2]) - 1,
          Number(isoMatch[3]),
          Number(isoMatch[4]),
          Number(isoMatch[5]),
          Number(isoMatch[6])
        );
    if (!Number.isNaN(utcMs)) {
      return formatShiftedUtcMs(utcMs, tzOffsetHours);
    }
  }

  return str;
}

export function formatDurationSeconds(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || Number.isNaN(sec)) return '-';
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}s`;
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remM = mins % 60;
    return `${hrs}h ${remM}m`;
  }
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export function getSlaDurationBadgeCls(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return 'bg-slate-100 text-slate-500 border-slate-200';
  if (sec <= 180) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (sec <= 600) return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-rose-50 text-rose-700 border-rose-200';
}

export function calcResponseDuration(startRaw: unknown, endRaw: unknown): string | null {
  if (!startRaw || !endRaw) return null;
  const t1 = Date.parse(String(startRaw));
  const t2 = Date.parse(String(endRaw));
  if (Number.isNaN(t1) || Number.isNaN(t2) || t2 < t1) return null;
  return formatDurationSeconds(Math.round((t2 - t1) / 1000));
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