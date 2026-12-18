import { pool } from '../config/db';
import { env } from '../config/env';
import { cleanPartnerName } from '../domain/index';

// === SEGMENTO: PROMPT ESTRICTO DE RECORTE Y MEJORA DE FOTO CARNET WIN ===
export const TECHNICIAN_ID_PHOTO_PROMPT = `CRITICAL INSTRUCTIONS:

1. FRAMING & CROPPING (MOST IMPORTANT):
- Crop the image tightly to a chest-up portrait (head, safety helmet, face, neck, and upper chest/shoulders only).
- If the original photo is long, tall, 3/4 body, or full body, SHORTEN AND CROP IT TIGHTLY from mid-chest up to just above the top of the helmet.
- Completely CUT OFF and DO NOT SHOW the waist, belt, hips, legs, or lower body.
- Center the person horizontally and vertically, matching a standard corporate ID card photo.

2. ORIENTATION & STRAIGHTENING:
- Ensure the person is perfectly upright and vertical.
- Head and helmet MUST be at the top, shoulders and chest at the bottom.
- Straighten the subject if tilted or angled.

3. BACKGROUND REPLACEMENT:
- Replace the entire background behind the person with a solid, seamless, pure clean white background (#FFFFFF).
- No background shadows, no objects, no clutter, no walls, no borders.

4. ABSOLUTE ZERO FACE OR BODY ALTERATION:
- DO NOT change the person's face, facial features, eyes, nose, mouth, skin tone, beard, wrinkles, or expression.
- DO NOT apply aggressive beauty filters, plastic skin smoothing, or makeup effects.
- DO NOT alter the body shape or posture.
- Keep the real person 100% authentic, natural, and recognizable.

5. ABSOLUTE ZERO CLOTHING OR GEAR MODIFICATION:
- Keep the EXACT same uniform, fabric, orange vest, helmet, shirt, badges, lanyard, and logos exactly as shown in the original photo.
- DO NOT replace, redraw, or recolor the clothes, helmet, or vest.
- Only apply minimal subtle lighting and clarity cleanup to make the photo look neat and professional on white background.`;

// === SEGMENTO: ESTADOS SIMPLIFICADOS DE AUDITORÍA DE FOTOS ===
export type PhotoFilterStatus =
  | 'TODOS'
  | 'PENDIENTES_APROBAR'
  | 'SIN_FOTO'
  | 'DESAPROBADAS'
  | 'APROBADAS';

interface ResolvedTableMeta {
  tableName: string;
  pkCol: string;
  prefersRawBase64: boolean;
}

export type TemplateEnhanceMode = 'RESPETAR_ROPA_REAL' | 'HOMOLOGAR_UNIFORME_WIN';

export interface FotoPlantillaConfig {
  modelo_carnet: string | null;
  kit_logos: string | null;
  modo_uniforme: TemplateEnhanceMode;
  notas_extra: string;
  updated_at: string | null;
}

let plantillaTableReady = false;

async function ensureFotoPlantillaTable(): Promise<void> {
  if (plantillaTableReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS cuadrillas_foto_plantilla (
      id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
      modelo_carnet_b64 LONGTEXT NULL,
      kit_logos_b64 LONGTEXT NULL,
      modo_uniforme VARCHAR(32) NOT NULL DEFAULT 'RESPETAR_ROPA_REAL',
      notas_extra VARCHAR(500) NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
  plantillaTableReady = true;
}

export async function getFotoPlantillaConfig(): Promise<FotoPlantillaConfig> {
  await ensureFotoPlantillaTable();
  const [rows]: any = await pool.query(
    `SELECT modelo_carnet_b64, kit_logos_b64, modo_uniforme, notas_extra, updated_at
     FROM cuadrillas_foto_plantilla
     WHERE id = 1
     LIMIT 1`
  );
  const r = rows?.[0];
  return {
    modelo_carnet: normalizePhotoSrc(r?.modelo_carnet_b64),
    kit_logos: normalizePhotoSrc(r?.kit_logos_b64),
    modo_uniforme:
      r?.modo_uniforme === 'HOMOLOGAR_UNIFORME_WIN'
        ? 'HOMOLOGAR_UNIFORME_WIN'
        : 'RESPETAR_ROPA_REAL',
    notas_extra: String(r?.notas_extra || '').trim(),
    updated_at: r?.updated_at ? new Date(r.updated_at).toISOString() : null,
  };
}

export async function saveFotoPlantillaConfig(input: {
  modelo_carnet?: string | null;
  kit_logos?: string | null;
  modo_uniforme?: TemplateEnhanceMode;
  notas_extra?: string;
}): Promise<FotoPlantillaConfig> {
  await ensureFotoPlantillaTable();
  const current = await getFotoPlantillaConfig();

  const nextModelo =
    input.modelo_carnet === undefined ? current.modelo_carnet : normalizePhotoSrc(input.modelo_carnet);
  const nextKit =
    input.kit_logos === undefined ? current.kit_logos : normalizePhotoSrc(input.kit_logos);
  const nextModo: TemplateEnhanceMode =
    input.modo_uniforme === 'HOMOLOGAR_UNIFORME_WIN'
      ? 'HOMOLOGAR_UNIFORME_WIN'
      : input.modo_uniforme === 'RESPETAR_ROPA_REAL'
        ? 'RESPETAR_ROPA_REAL'
        : current.modo_uniforme;
  const nextNotas =
    input.notas_extra === undefined
      ? current.notas_extra
      : String(input.notas_extra || '').trim().slice(0, 500);

  await pool.query(
    `INSERT INTO cuadrillas_foto_plantilla (id, modelo_carnet_b64, kit_logos_b64, modo_uniforme, notas_extra)
     VALUES (1, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       modelo_carnet_b64 = VALUES(modelo_carnet_b64),
       kit_logos_b64 = VALUES(kit_logos_b64),
       modo_uniforme = VALUES(modo_uniforme),
       notas_extra = VALUES(notas_extra)`,
    [nextModelo, nextKit, nextModo, nextNotas || null]
  );

  return getFotoPlantillaConfig();
}

let cachedTableMeta: ResolvedTableMeta | null = null;
let cachedNanoBananaModels: { expiresAt: number; chain: string[] } | null = null;

// === SEGMENTO: AUTODESCUBRIMIENTO DEL MODELO NANO BANANA 3 EN LA API DE GEMINI ===
async function resolveNanoBanana3ModelChain(apiKey: string): Promise<string[]> {
  if (cachedNanoBananaModels && Date.now() < cachedNanoBananaModels.expiresAt) {
    return cachedNanoBananaModels.chain;
  }

  const configured = (env.GEMINI_IMAGE_MODEL || 'nano-banana-3')
    .trim()
    .replace(/^models\//i, '');

  const discoveredNano3: string[] = [];
  const discoveredOtherImage: string[] = [];

  try {
    const listUrl = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
      apiKey
    )}`;
    const resp = await fetch(listUrl, { signal: AbortSignal.timeout(8000) });
    if (resp.ok) {
      const data: any = await resp.json();
      const models: any[] = Array.isArray(data?.models) ? data.models : [];

      for (const m of models) {
        const rawName = String(m?.name || '').replace(/^models\//i, '').trim();
        const display = String(m?.displayName || '').toLowerCase();
        const desc = String(m?.description || '').toLowerCase();
        const methods: string[] = Array.isArray(m?.supportedGenerationMethods)
          ? m.supportedGenerationMethods
          : [];

        if (!rawName || !methods.includes('generateContent')) continue;

        const lowName = rawName.toLowerCase();
        const isNano3 =
          lowName.includes('nano-banana-3') ||
          display.includes('nano banana 3') ||
          desc.includes('nano banana 3') ||
          (lowName.includes('image') && (lowName.includes('3.1') || lowName.includes('4')));

        if (isNano3) {
          discoveredNano3.push(rawName);
        } else if (lowName.includes('image') || display.includes('nano banana')) {
          discoveredOtherImage.push(rawName);
        }
      }
    }
  } catch {
    // Si la consulta de catálogo demora o falla, se usa la cadena directa
  }

  const explicitCustom =
    configured && configured.toLowerCase() !== 'nano-banana-3' ? [configured] : [];

  const chain = Array.from(
    new Set([
      ...explicitCustom,
      ...discoveredNano3,
      'nano-banana-3',
      ...discoveredOtherImage,
      'gemini-3-pro-image-preview',
      'gemini-2.5-flash-image',
    ])
  );

  cachedNanoBananaModels = {
    expiresAt: Date.now() + 60 * 60 * 1000,
    chain,
  };

  return chain;
}

// === SEGMENTO: DESCUBRIMIENTO AUTOMÁTICO DE TABLA Y PK INVISIBLE MYSQL 8.4 ===
async function getCuadrillasTableMeta(): Promise<ResolvedTableMeta> {
  if (cachedTableMeta) return cachedTableMeta;

  let chosenTable = 'vw_info_cuadrillas';
  let cols: any[] = [];

  for (const candidate of ['vw_info_cuadrillas', 'info_cuadrillas']) {
    try {
      const [rows]: any = await pool.query(`SHOW COLUMNS FROM \`${candidate}\``);
      if (Array.isArray(rows) && rows.length > 0) {
        chosenTable = candidate;
        cols = rows;
        break;
      }
    } catch {
      // Probar siguiente candidato
    }
  }

  if (cols.length === 0) {
    throw new Error('No se encontró la tabla vw_info_cuadrillas ni info_cuadrillas en BD_Phoenix.');
  }

  const colNames = cols.map((c) => String(c.Field || ''));
  const pkRow = cols.find((c) => String(c.Key || '').toUpperCase() === 'PRI');
  const pkCol =
    (colNames.includes('my_row_id') ? 'my_row_id' : null) ||
    (pkRow ? String(pkRow.Field) : null) ||
    (colNames.includes('id') ? 'id' : 'Documento');

  let prefersRawBase64 = false;
  try {
    const [sampleRows]: any = await pool.query(
      `SELECT LEFT(Img_mejorada, 40) AS sample_mej, LEFT(Foto_Img, 40) AS sample_orig
       FROM \`${chosenTable}\`
       WHERE (Img_mejorada IS NOT NULL AND OCTET_LENGTH(Img_mejorada) > 120)
          OR (Foto_Img IS NOT NULL AND OCTET_LENGTH(Foto_Img) > 120)
       LIMIT 3`
    );
    for (const r of sampleRows || []) {
      const probe = String(r.sample_mej || r.sample_orig || '').trim();
      if (!probe) continue;
      if (!probe.startsWith('data:') && !/^https?:\/\//i.test(probe)) {
        prefersRawBase64 = true;
      }
      break;
    }
  } catch {
    prefersRawBase64 = false;
  }

  cachedTableMeta = { tableName: chosenTable, pkCol, prefersRawBase64 };
  return cachedTableMeta;
}

// === SEGMENTO: NORMALIZACIÓN DE IMÁGENES (DATA URI / BASE64 CRUDO / URL) ===
function detectMimeFromBase64(b64: string): string {
  if (b64.startsWith('iVBOR')) return 'image/png';
  if (b64.startsWith('UklGR')) return 'image/webp';
  if (b64.startsWith('/9j/')) return 'image/jpeg';
  return 'image/jpeg';
}

export function normalizePhotoSrc(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed || trimmed.length < 12 || trimmed.toUpperCase() === 'NULL' || trimmed === '-') {
    return null;
  }
  if (trimmed.startsWith('data:image/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  const cleanB64 = trimmed.replace(/\s+/g, '');
  const mime = detectMimeFromBase64(cleanB64);
  return `data:${mime};base64,${cleanB64}`;
}

async function extractInlineImageForGemini(
  raw: unknown
): Promise<{ mimeType: string; data: string }> {
  const src = normalizePhotoSrc(raw);
  if (!src) {
    throw new Error('El técnico no registra una Foto_Img válida para mejorar.');
  }

  if (src.startsWith('data:image/')) {
    const match = src.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/s);
    if (!match) {
      throw new Error('Formato data:image inválido en Foto_Img.');
    }
    return { mimeType: match[1], data: match[2].replace(/\s+/g, '') };
  }

  const resp = await fetch(src, { signal: AbortSignal.timeout(20000) });
  if (!resp.ok) {
    throw new Error(`No se pudo descargar la foto original (HTTP ${resp.status}).`);
  }
  const contentType = resp.headers.get('content-type')?.split(';')[0]?.trim() || 'image/jpeg';
  const buf = Buffer.from(await resp.arrayBuffer());
  return { mimeType: contentType, data: buf.toString('base64') };
}

function parseDisapprovalReason(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const clean = String(raw).trim();
  if (!clean) return null;
  if (['NULL', 'NO', '0', 'FALSE', 'NINGUNO', '-'].includes(clean.toUpperCase())) {
    return null;
  }
  return clean;
}

function computeRevisionState(
  tieneOriginal: boolean,
  tieneMejorada: boolean,
  rawAprobada: unknown,
  rawDesaprueba: unknown
) {
  const hasPhoto = tieneOriginal || tieneMejorada;
  const isApproved = hasPhoto && Number(rawAprobada) === 1;
  const disReason = !isApproved ? parseDisapprovalReason(rawDesaprueba) : null;
  const estadoRevision: 'APROBADA' | 'DESAPROBADA' | 'PENDIENTE' | 'SIN_FOTO' = !hasPhoto
    ? 'SIN_FOTO'
    : isApproved
      ? 'APROBADA'
      : disReason
        ? 'DESAPROBADA'
        : 'PENDIENTE';

  return {
    estadoRevision,
    foto_aprobada: isApproved ? true : disReason ? false : null,
    desaprueba_img: disReason,
  };
}

function mapTecnicoRow(r: any, pkCol: string) {
  const fotoOrig = normalizePhotoSrc(r.Foto_Img);
  const fotoMej = normalizePhotoSrc(r.Img_mejorada);
  const tieneOriginal =
    r.has_orig !== undefined ? Boolean(Number(r.has_orig)) : Boolean(fotoOrig);
  const tieneMejorada =
    r.has_mej !== undefined ? Boolean(Number(r.has_mej)) : Boolean(fotoMej);
  const rev = computeRevisionState(
    tieneOriginal,
    tieneMejorada,
    r.foto_aprobada,
    r.Desaprueba_img
  );

  return {
    row_id: String(r[pkCol] ?? r.row_pk ?? r.my_row_id ?? ''),
    empresa: String(r.Empresa || '').trim(),
    cuadrilla: String(r.Cuadrilla || '').trim(),
    nombre_tecnico: String(r.Nombre_Tecnico_Limpio || r.Cuadrilla || 'Sin nombre').trim(),
    partner: cleanPartnerName(r.Partner || r.Empresa || 'SIN PARTNER'),
    partner_raw: String(r.Partner || '').trim(),
    telefono: String(r.Telefono || '').trim(),
    documento: String(r.Documento || '').trim(),
    foto_original: fotoOrig,
    img_mejorada: fotoMej,
    tiene_original: tieneOriginal,
    tiene_mejorada: tieneMejorada,
    estado_revision: rev.estadoRevision,
    foto_aprobada: rev.foto_aprobada,
    desaprueba_img: rev.desaprueba_img,
    estado: String(r.Estado || 'SIN ESTADO').trim(),
  };
}

// === SEGMENTO: ÍNDICE LIVIANO EN MEMORIA (CERO LECTURA DE LONGTEXT EN FILTROS Y KPIS) ===
interface CuadrillaMetaEntry {
  row_id: string;
  empresa: string;
  cuadrilla: string;
  nombre_tecnico: string;
  partner: string;
  partner_raw: string;
  telefono: string;
  documento: string;
  tiene_original: boolean;
  tiene_mejorada: boolean;
  estado_revision: 'APROBADA' | 'DESAPROBADA' | 'PENDIENTE' | 'SIN_FOTO';
  foto_aprobada: boolean | null;
  desaprueba_img: string | null;
  estado: string;
  estado_upper: string;
  search_blob: string;
}

interface CachedCuadrillasIndex {
  expiresAt: number;
  tableName: string;
  pkCol: string;
  partners: string[];
  estados: string[];
  entries: CuadrillaMetaEntry[];
}

const INDEX_TTL_MS = 5 * 60 * 1000;
let cachedIndex: CachedCuadrillasIndex | null = null;
let inFlightIndexPromise: Promise<CachedCuadrillasIndex> | null = null;

function fastHasBlobSql(col: string): string {
  return `CASE
    WHEN ${col} IS NULL OR OCTET_LENGTH(${col}) < 12 THEN 0
    WHEN OCTET_LENGTH(${col}) > 120 THEN 1
    WHEN UPPER(TRIM(${col})) IN ('NULL', 'SIN FOTO', 'PENDIENTE', 'NONE', '-') THEN 0
    ELSE 1
  END`;
}

async function getCuadrillasLightIndex(forceRefresh = false): Promise<CachedCuadrillasIndex> {
  if (!forceRefresh && cachedIndex && Date.now() < cachedIndex.expiresAt) {
    return cachedIndex;
  }
  if (!forceRefresh && inFlightIndexPromise) {
    return inFlightIndexPromise;
  }

  inFlightIndexPromise = (async () => {
    const meta = await getCuadrillasTableMeta();
    const tbl = `\`${meta.tableName}\``;
    const pk = `\`${meta.pkCol}\``;

    const [rows]: any = await pool.query(`
      SELECT
        ${pk} AS row_pk,
        Empresa,
        Cuadrilla,
        Nombre_Tecnico_Limpio,
        Partner,
        Telefono,
        Documento,
        foto_aprobada,
        Desaprueba_img,
        Estado,
        ${fastHasBlobSql('Foto_Img')} AS has_orig,
        ${fastHasBlobSql('Img_mejorada')} AS has_mej
      FROM ${tbl}
      WHERE UPPER(COALESCE(Cuadrilla, '')) NOT LIKE '%BACKUP%'
      ORDER BY ${pk} DESC
    `);

    const partnersSet = new Set<string>();
    const estadosSet = new Set<string>();
    const entries: CuadrillaMetaEntry[] = [];

    for (const r of rows || []) {
      const empresa = String(r.Empresa || '').trim();
      const cuadrilla = String(r.Cuadrilla || '').trim();
      const nombre = String(r.Nombre_Tecnico_Limpio || r.Cuadrilla || 'Sin nombre').trim();
      const partnerRaw = String(r.Partner || '').trim();
      const partner = cleanPartnerName(partnerRaw || empresa || 'SIN PARTNER');
      const telefono = String(r.Telefono || '').trim();
      const documento = String(r.Documento || '').trim();
      const estado = String(r.Estado || 'SIN ESTADO').trim();
      const estadoUpper = estado.toUpperCase() || 'SIN ESTADO';
      const tieneOrig = Number(r.has_orig) === 1;
      const tieneMej = Number(r.has_mej) === 1;
      const rev = computeRevisionState(tieneOrig, tieneMej, r.foto_aprobada, r.Desaprueba_img);

      partnersSet.add(partner);
      estadosSet.add(estadoUpper);

      entries.push({
        row_id: String(r.row_pk ?? ''),
        empresa,
        cuadrilla,
        nombre_tecnico: nombre,
        partner,
        partner_raw: partnerRaw,
        telefono,
        documento,
        tiene_original: tieneOrig,
        tiene_mejorada: tieneMej,
        estado_revision: rev.estadoRevision,
        foto_aprobada: rev.foto_aprobada,
        desaprueba_img: rev.desaprueba_img,
        estado,
        estado_upper: estadoUpper,
        search_blob: `${nombre} ${cuadrilla} ${documento} ${telefono} ${partner} ${partnerRaw} ${empresa}`.toLowerCase(),
      });
    }

    const built: CachedCuadrillasIndex = {
      expiresAt: Date.now() + INDEX_TTL_MS,
      tableName: meta.tableName,
      pkCol: meta.pkCol,
      partners: Array.from(partnersSet).sort((a, b) => a.localeCompare(b, 'es')),
      estados: Array.from(estadosSet).sort((a, b) => a.localeCompare(b, 'es')),
      entries,
    };

    cachedIndex = built;
    return built;
  })();

  try {
    return await inFlightIndexPromise;
  } finally {
    inFlightIndexPromise = null;
  }
}

function syncUpdatedRowIntoIndex(updatedRow: ReturnType<typeof mapTecnicoRow>) {
  if (!cachedIndex) return;
  const idx = cachedIndex.entries.findIndex((e) => e.row_id === updatedRow.row_id);
  if (idx === -1) return;
  const prev = cachedIndex.entries[idx];
  cachedIndex.entries[idx] = {
    ...prev,
    tiene_original: updatedRow.tiene_original,
    tiene_mejorada: updatedRow.tiene_mejorada,
    estado_revision: updatedRow.estado_revision,
    foto_aprobada: updatedRow.foto_aprobada,
    desaprueba_img: updatedRow.desaprueba_img,
  };
}

// === SEGMENTO: CONSULTA ULTRA-RÁPIDA DE GALERÍA (1 FOTO POR TARJETA VÍA PK) ===
export async function listCuadrillasFotos(params: {
  q?: string;
  partner?: string;
  estado?: string;
  photoStatus?: PhotoFilterStatus;
  page?: number;
  pageSize?: number;
  forceRefresh?: boolean;
}) {
  const index = await getCuadrillasLightIndex(Boolean(params.forceRefresh));
  const tbl = `\`${index.tableName}\``;
  const pk = `\`${index.pkCol}\``;

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(24, Math.max(6, Number(params.pageSize) || 12));
  const qLower = String(params.q || '').trim().toLowerCase();
  const partnerClean = String(params.partner || 'TODOS').trim().toUpperCase();
  const estadoClean = String(params.estado || 'TODOS').trim().toUpperCase();
  const st = params.photoStatus || 'TODOS';

  const baseMatched: CuadrillaMetaEntry[] = [];
  let pendientesAprobar = 0;
  let sinFoto = 0;
  let desaprobadas = 0;
  let aprobadas = 0;

  for (const item of index.entries) {
    if (estadoClean && estadoClean !== 'TODOS' && item.estado_upper !== estadoClean) continue;
    if (partnerClean && partnerClean !== 'TODOS') {
      const pMatch =
        item.partner.toUpperCase() === partnerClean ||
        item.partner.toUpperCase().includes(partnerClean) ||
        item.partner_raw.toUpperCase().includes(partnerClean);
      if (!pMatch) continue;
    }
    if (qLower && !item.search_blob.includes(qLower)) continue;

    baseMatched.push(item);
    if (item.estado_revision === 'PENDIENTE') pendientesAprobar++;
    else if (item.estado_revision === 'SIN_FOTO') sinFoto++;
    else if (item.estado_revision === 'DESAPROBADA') desaprobadas++;
    else if (item.estado_revision === 'APROBADA') aprobadas++;
  }

  const statusFiltered = baseMatched.filter((item) => {
    if (st === 'PENDIENTES_APROBAR') return item.estado_revision === 'PENDIENTE';
    if (st === 'SIN_FOTO') return item.estado_revision === 'SIN_FOTO';
    if (st === 'DESAPROBADAS') return item.estado_revision === 'DESAPROBADA';
    if (st === 'APROBADAS') return item.estado_revision === 'APROBADA';
    return true;
  });

  statusFiltered.sort((a, b) => {
    const prio = (x: CuadrillaMetaEntry) =>
      x.estado_revision === 'PENDIENTE' ? 3 : x.estado_revision !== 'SIN_FOTO' ? 2 : 1;
    return prio(b) - prio(a);
  });

  const totalFiltered = statusFiltered.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));
  const safePage = Math.min(page, totalPages);
  const offset = (safePage - 1) * pageSize;
  const pageSlice = statusFiltered.slice(offset, offset + pageSize);

  const idsWithPhoto = pageSlice
    .filter((item) => item.tiene_original || item.tiene_mejorada)
    .map((item) => item.row_id);

  const activePhotoById = new Map<string, { src: string | null; isMejorada: boolean }>();

  if (idsWithPhoto.length > 0) {
    const placeholders = idsWithPhoto.map(() => '?').join(', ');
    const hasMejExpr = fastHasBlobSql('Img_mejorada');
    const [photoRows]: any = await pool.query(
      `
      SELECT
        ${pk} AS row_pk,
        (${hasMejExpr}) AS use_mej,
        CASE WHEN (${hasMejExpr}) = 1 THEN Img_mejorada ELSE Foto_Img END AS active_img
      FROM ${tbl}
      WHERE ${pk} IN (${placeholders})
      `,
      idsWithPhoto
    );

    for (const pr of photoRows || []) {
      activePhotoById.set(String(pr.row_pk), {
        src: normalizePhotoSrc(pr.active_img),
        isMejorada: Number(pr.use_mej) === 1,
      });
    }
  }

  const rows = pageSlice.map((metaItem) => {
    const photoEntry = activePhotoById.get(metaItem.row_id);
    const activeSrc = photoEntry?.src || null;
    const isMej = Boolean(photoEntry?.isMejorada);

    return {
      row_id: metaItem.row_id,
      empresa: metaItem.empresa,
      cuadrilla: metaItem.cuadrilla,
      nombre_tecnico: metaItem.nombre_tecnico,
      partner: metaItem.partner,
      partner_raw: metaItem.partner_raw,
      telefono: metaItem.telefono,
      documento: metaItem.documento,
      foto_original: !isMej ? activeSrc : null,
      img_mejorada: isMej ? activeSrc : null,
      tiene_original: metaItem.tiene_original,
      tiene_mejorada: metaItem.tiene_mejorada,
      estado_revision: metaItem.estado_revision,
      foto_aprobada: metaItem.foto_aprobada,
      desaprueba_img: metaItem.desaprueba_img,
      estado: metaItem.estado,
    };
  });

  return {
    ok: true,
    tableName: index.tableName,
    kpis: {
      total_tecnicos: baseMatched.length,
      pendientes_aprobar: pendientesAprobar,
      sin_foto: sinFoto,
      desaprobadas,
      aprobadas,
    },
    catalogs: {
      partners: index.partners,
      estados: index.estados,
    },
    page: safePage,
    pageSize,
    total: totalFiltered,
    totalPages,
    rows,
  };
}

// === SEGMENTO: DETALLE INDIVIDUAL POR PK (CARGA AMBAS FOTOS EN ~25 MS AL REVISAR) ===
export async function getCuadrillaFotoDetail(rowId: string) {
  const meta = await getCuadrillasTableMeta();
  const tbl = `\`${meta.tableName}\``;
  const pk = `\`${meta.pkCol}\``;

  const [rows]: any = await pool.query(
    `SELECT ${pk}, Empresa, Cuadrilla, Nombre_Tecnico_Limpio, Partner, Telefono, Documento, Foto_Img, Img_mejorada, foto_aprobada, Desaprueba_img, Estado
     FROM ${tbl}
     WHERE ${pk} = ?
     LIMIT 1`,
    [rowId]
  );

  if (!rows?.[0]) {
    throw new Error(`No se encontró el técnico con ID ${rowId}.`);
  }

  return {
    ok: true,
    row: mapTecnicoRow(rows[0], meta.pkCol),
  };
}

// === SEGMENTO: PROMPT ANCLADO AL SUJETO REAL (IMAGEN 1 SIEMPRE ES EL TÉCNICO) ===
function buildMultimodalPrompt(opts: {
  hasKitLogos: boolean;
  mode: TemplateEnhanceMode;
  notasExtra: string;
}): string {
  const extraBlock = opts.notasExtra ? `\nEXTRA STUDIO GUIDANCE:\n- ${opts.notasExtra}` : '';

  if (opts.mode !== 'HOMOLOGAR_UNIFORME_WIN') {
    return `${TECHNICIAN_ID_PHOTO_PROMPT}${extraBlock}`;
  }

  const coreFramingRules = TECHNICIAN_ID_PHOTO_PROMPT.split('5. ABSOLUTE ZERO CLOTHING')[0].trim();
  const kitRefNote = opts.hasKitLogos
    ? `- Use IMAGE 2 strictly as a garment/logo texture reference for the orange safety helmet, orange vest, dark grey long-sleeve shirt, and rounded lowercase white "win" logo. DO NOT output a flat-lay, collage, or infographic, and DO NOT copy any face or mannequin from IMAGE 2.`
    : `- Dress the person in the official WIN technical uniform: bright orange safety helmet (#FF5500) with centered white lowercase rounded "win" logo, orange multi-pocket vest with white lowercase "win" logo on chest, and dark grey long-sleeve crew-neck shirt underneath.`;

  return `PRIMARY SUBJECT LOCK:
- IMAGE 1 (the first image) is the REAL technician you MUST edit.
- Output a single portrait of the EXACT same human being from IMAGE 1, preserving their real face, head shape, skin tone, eyes, nose, mouth, facial hair, age, and natural expression.

${coreFramingRules}

5. UNIFORM STANDARDIZATION ON IMAGE 1 PERSON:
${kitRefNote}
- Fit the uniform naturally onto the technician's shoulders and head from IMAGE 1 while keeping their real face and neck untouched.${extraBlock}`;
}

export async function enhanceCuadrillaPhotoWithAi(
  rowId: string,
  overrideMode?: TemplateEnhanceMode
) {
  const apiKey = (env.GEMINI_API_KEY || process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('Falta configurar GEMINI_API_KEY en el servidor.');
  }

  const [meta, plantilla] = await Promise.all([
    getCuadrillasTableMeta(),
    getFotoPlantillaConfig(),
  ]);
  const tbl = `\`${meta.tableName}\``;
  const pk = `\`${meta.pkCol}\``;

  const [rows]: any = await pool.query(
    `SELECT ${pk}, Empresa, Cuadrilla, Nombre_Tecnico_Limpio, Partner, Telefono, Documento, Foto_Img, Img_mejorada, foto_aprobada, Desaprueba_img, Estado
     FROM ${tbl}
     WHERE ${pk} = ?
     LIMIT 1`,
    [rowId]
  );

  const record = rows?.[0];
  if (!record) {
    throw new Error(`No se encontró el técnico con ID ${rowId}.`);
  }

  const sourceImage = await extractInlineImageForGemini(record.Foto_Img);
  const activeMode = overrideMode || plantilla.modo_uniforme;

  // IMAGEN 1 SIEMPRE ES LA FOTO REAL DEL TÉCNICO (LIENZO BASE A EDITAR)
  const requestParts: any[] = [
    {
      inlineData: {
        mimeType: sourceImage.mimeType,
        data: sourceImage.data,
      },
    },
  ];

  // SOLO EN MODO HOMOLOGAR UNIFORME ADJUNTAMOS EL KIT DE PRENDAS SIN ROSTRO COMO IMAGEN 2
  let hasKitLogos = false;
  if (activeMode === 'HOMOLOGAR_UNIFORME_WIN' && plantilla.kit_logos) {
    try {
      const refKit = await extractInlineImageForGemini(plantilla.kit_logos);
      requestParts.push({
        text: 'IMAGE 1 (above) is the ONLY person to edit. IMAGE 2 (below) is a faceless uniform/logo reference asset ONLY:',
      });
      requestParts.push({
        inlineData: { mimeType: refKit.mimeType, data: refKit.data },
      });
      hasKitLogos = true;
    } catch {
      // Si falla la lectura del kit, continúa con edición de 1 sola imagen
    }
  }

  requestParts.push({
    text: buildMultimodalPrompt({
      hasKitLogos,
      mode: activeMode,
      notasExtra: plantilla.notas_extra,
    }),
  });

  const modelChain = await resolveNanoBanana3ModelChain(apiKey);

  let generatedBase64 = '';
  let generatedMime = 'image/png';
  let modelUsed = '';
  let lastError = '';

  for (const modelName of modelChain) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(70000),
        body: JSON.stringify({
          contents: [{ role: 'user', parts: requestParts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
          },
        }),
      });

      if (!resp.ok) {
        const errBody = await resp.text();
        lastError = `${modelName} HTTP ${resp.status}: ${errBody.slice(0, 180)}`;
        continue;
      }

      const json: any = await resp.json();
      const parts: any[] = json?.candidates?.[0]?.content?.parts || [];
      const imgPart = parts.find((p) => Boolean(p?.inlineData?.data || p?.inline_data?.data));
      const inlineObj = imgPart?.inlineData || imgPart?.inline_data;

      if (inlineObj?.data) {
        generatedBase64 = String(inlineObj.data).replace(/\s+/g, '');
        generatedMime = String(inlineObj.mimeType || inlineObj.mime_type || 'image/png');
        modelUsed = modelName;
        break;
      }

      lastError = `${modelName} no devolvió imagen en la respuesta.`;
    } catch (err: any) {
      lastError = `${modelName}: ${err?.message || 'Error de red'}`;
    }
  }

  if (!generatedBase64) {
    throw new Error(`No se pudo generar la mejora con IA (${lastError}).`);
  }

  const rawOrigStr = String(record.Foto_Img || '').trim();
  const rowIsRawBase64 =
    Boolean(rawOrigStr) &&
    !rawOrigStr.startsWith('data:') &&
    !/^https?:\/\//i.test(rawOrigStr) &&
    meta.prefersRawBase64;

  const valueToStore = rowIsRawBase64
    ? generatedBase64
    : `data:${generatedMime};base64,${generatedBase64}`;

  await pool.query(`UPDATE ${tbl} SET Img_mejorada = ? WHERE ${pk} = ?`, [valueToStore, rowId]);

  record.Img_mejorada = valueToStore;
  const mappedRow = mapTecnicoRow(record, meta.pkCol);
  syncUpdatedRowIntoIndex(mappedRow);
  return {
    ok: true,
    modelUsed,
    usedTemplate: hasKitLogos,
    modeUsed: activeMode,
    row: mappedRow,
  };
}

// === SEGMENTO: APROBACIÓN, OBSERVACIÓN O DESCARTE DE Img_mejorada ===
export async function updateCuadrillaPhotoReview(
  rowId: string,
  payload: {
    action: 'APROBAR' | 'DESAPROBAR' | 'DESCARTAR_MEJORA';
    motivo?: string;
  }
) {
  const meta = await getCuadrillasTableMeta();
  const tbl = `\`${meta.tableName}\``;
  const pk = `\`${meta.pkCol}\``;

  if (payload.action === 'APROBAR') {
    await pool.query(
      `UPDATE ${tbl} SET foto_aprobada = 1, Desaprueba_img = NULL WHERE ${pk} = ?`,
      [rowId]
    );
  } else if (payload.action === 'DESAPROBAR') {
    const motivoClean = String(payload.motivo || 'RECHAZADA').trim().slice(0, 50) || 'RECHAZADA';
    await pool.query(
      `UPDATE ${tbl} SET foto_aprobada = 0, Desaprueba_img = ? WHERE ${pk} = ?`,
      [motivoClean, rowId]
    );
  } else if (payload.action === 'DESCARTAR_MEJORA') {
    await pool.query(`UPDATE ${tbl} SET Img_mejorada = NULL WHERE ${pk} = ?`, [rowId]);
  }

  const [rows]: any = await pool.query(
    `SELECT ${pk}, Empresa, Cuadrilla, Nombre_Tecnico_Limpio, Partner, Telefono, Documento, Foto_Img, Img_mejorada, foto_aprobada, Desaprueba_img, Estado
     FROM ${tbl}
     WHERE ${pk} = ?
     LIMIT 1`,
    [rowId]
  );

  if (!rows?.[0]) {
    throw new Error(`Registro ${rowId} no encontrado.`);
  }

  const mappedRow = mapTecnicoRow(rows[0], meta.pkCol);
  syncUpdatedRowIntoIndex(mappedRow);
  return {
    ok: true,
    row: mappedRow,
  };
}

// === SEGMENTO: REPORTE DE REGULARIZACIÓN INSTANTÁNEO DESDE ÍNDICE EN MEMORIA ===
export interface RegularizacionFotoRow {
  partner: string;
  empresa: string;
  cuadrilla: string;
  nombre_tecnico: string;
  documento: string;
  telefono: string;
  estado: string;
  situacion_foto: 'DESAPROBADO' | 'SIN FOTO';
  observacion: string;
  accion_requerida: string;
}

export async function listRegularizacionFotosReport(params: {
  q?: string;
  partner?: string;
  estado?: string;
}) {
  const index = await getCuadrillasLightIndex(false);
  const qLower = String(params.q || '').trim().toLowerCase();
  const partnerClean = String(params.partner || 'TODOS').trim().toUpperCase();
  const estadoClean = String(params.estado || 'TODOS').trim().toUpperCase();

  const filtered = index.entries
    .filter((item) => {
      if (item.estado_revision !== 'DESAPROBADA' && item.estado_revision !== 'SIN_FOTO') {
        return false;
      }
      if (estadoClean && estadoClean !== 'TODOS' && item.estado_upper !== estadoClean) return false;
      if (partnerClean && partnerClean !== 'TODOS') {
        const pMatch =
          item.partner.toUpperCase() === partnerClean ||
          item.partner.toUpperCase().includes(partnerClean) ||
          item.partner_raw.toUpperCase().includes(partnerClean);
        if (!pMatch) return false;
      }
      if (qLower && !item.search_blob.includes(qLower)) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.estado_revision !== b.estado_revision) {
        return a.estado_revision === 'DESAPROBADA' ? -1 : 1;
      }
      return (
        a.partner.localeCompare(b.partner, 'es') ||
        a.nombre_tecnico.localeCompare(b.nombre_tecnico, 'es')
      );
    });

  const items: RegularizacionFotoRow[] = [];
  const summaryByPartner = new Map<
    string,
    { partner: string; desaprobados: number; sin_foto: number; total: number }
  >();

  for (const r of filtered) {
    const situacion: 'DESAPROBADO' | 'SIN FOTO' =
      r.estado_revision === 'DESAPROBADA' ? 'DESAPROBADO' : 'SIN FOTO';

    items.push({
      partner: r.partner,
      empresa: r.empresa || '-',
      cuadrilla: r.cuadrilla || '-',
      nombre_tecnico: r.nombre_tecnico,
      documento: r.documento || '-',
      telefono: r.telefono || '-',
      estado: r.estado,
      situacion_foto: situacion,
      observacion:
        situacion === 'DESAPROBADO'
          ? r.desaprueba_img || 'Foto observada'
          : 'Sin fotografía registrada en Phoenix',
      accion_requerida:
        situacion === 'DESAPROBADO'
          ? 'Tomar nueva foto (pecho arriba, uniforme WIN y fondo blanco)'
          : 'Cargar foto carnet del técnico en Phoenix',
    });

    const pStat = summaryByPartner.get(r.partner) || {
      partner: r.partner,
      desaprobados: 0,
      sin_foto: 0,
      total: 0,
    };
    if (situacion === 'DESAPROBADO') pStat.desaprobados += 1;
    else pStat.sin_foto += 1;
    pStat.total += 1;
    summaryByPartner.set(r.partner, pStat);
  }

  const byPartner = Array.from(summaryByPartner.values()).sort(
    (a, b) => b.total - a.total || a.partner.localeCompare(b.partner, 'es')
  );

  return { items, byPartner };
}