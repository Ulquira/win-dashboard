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
      `SELECT LEFT(TRIM(Img_mejorada), 40) AS sample_mej, LEFT(TRIM(Foto_Img), 40) AS sample_orig
       FROM \`${chosenTable}\`
       WHERE (Img_mejorada IS NOT NULL AND LENGTH(TRIM(Img_mejorada)) > 30)
          OR (Foto_Img IS NOT NULL AND LENGTH(TRIM(Foto_Img)) > 30)
       LIMIT 5`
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

function mapTecnicoRow(r: any, pkCol: string) {
  const fotoOrig = normalizePhotoSrc(r.Foto_Img);
  const fotoMej = normalizePhotoSrc(r.Img_mejorada);
  const hasPhoto = Boolean(fotoOrig || fotoMej);
  const isApproved = hasPhoto && Number(r.foto_aprobada) === 1;
  const disReason = !isApproved ? parseDisapprovalReason(r.Desaprueba_img) : null;

  const estadoRevision: 'APROBADA' | 'DESAPROBADA' | 'PENDIENTE' | 'SIN_FOTO' = !hasPhoto
    ? 'SIN_FOTO'
    : isApproved
      ? 'APROBADA'
      : disReason
        ? 'DESAPROBADA'
        : 'PENDIENTE';

  return {
    row_id: String(r[pkCol] ?? r.my_row_id ?? ''),
    empresa: String(r.Empresa || '').trim(),
    cuadrilla: String(r.Cuadrilla || '').trim(),
    nombre_tecnico: String(r.Nombre_Tecnico_Limpio || r.Cuadrilla || 'Sin nombre').trim(),
    partner: cleanPartnerName(r.Partner || r.Empresa || 'SIN PARTNER'),
    partner_raw: String(r.Partner || '').trim(),
    telefono: String(r.Telefono || '').trim(),
    documento: String(r.Documento || '').trim(),
    foto_original: fotoOrig,
    img_mejorada: fotoMej,
    tiene_original: Boolean(fotoOrig),
    tiene_mejorada: Boolean(fotoMej),
    estado_revision: estadoRevision,
    foto_aprobada: isApproved ? true : disReason ? false : null,
    desaprueba_img: disReason,
    estado: String(r.Estado || 'SIN ESTADO').trim(),
  };
}

// === SEGMENTO: CONSULTA PAGINADA Y 5 KPIS PRINCIPALES DE CONTROL ===
export async function listCuadrillasFotos(params: {
  q?: string;
  partner?: string;
  estado?: string;
  photoStatus?: PhotoFilterStatus;
  page?: number;
  pageSize?: number;
}) {
  const meta = await getCuadrillasTableMeta();
  const tbl = `\`${meta.tableName}\``;
  const pk = `\`${meta.pkCol}\``;

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(48, Math.max(12, Number(params.pageSize) || 24));
  const offset = (page - 1) * pageSize;

  const hasOrigSql = `(Foto_Img IS NOT NULL AND LENGTH(TRIM(Foto_Img)) > 20 AND UPPER(TRIM(Foto_Img)) != 'NULL')`;
  const hasMejSql = `(Img_mejorada IS NOT NULL AND LENGTH(TRIM(Img_mejorada)) > 20 AND UPPER(TRIM(Img_mejorada)) != 'NULL')`;
  const hasPhotoSql = `(${hasOrigSql} OR ${hasMejSql})`;
  const noPhotoSql = `(NOT ${hasOrigSql} AND NOT ${hasMejSql})`;
  const hasDisReasonSql = `(Desaprueba_img IS NOT NULL AND TRIM(Desaprueba_img) != '' AND UPPER(TRIM(Desaprueba_img)) NOT IN ('NULL', 'NO', '0', 'FALSE', 'NINGUNO', '-'))`;

  const isApprovedSql = `(${hasPhotoSql} AND foto_aprobada = 1)`;
  const isDisapprovedSql = `(${hasPhotoSql} AND COALESCE(foto_aprobada, 0) != 1 AND ${hasDisReasonSql})`;
  const isPendingApproveSql = `(${hasPhotoSql} AND COALESCE(foto_aprobada, 0) != 1 AND NOT ${hasDisReasonSql})`;

  // === SEGMENTO: OMITIR CUADRILLAS DE BACKUP EN KPIS Y LISTADO ===
  const noBackupSql = `UPPER(COALESCE(Cuadrilla, '')) NOT LIKE '%BACKUP%'`;
  const baseClauses: string[] = [noBackupSql];
  const baseParams: any[] = [];

  const qClean = String(params.q || '').trim();
  if (qClean) {
    const likeQ = `%${qClean}%`;
    baseClauses.push(`(
      Nombre_Tecnico_Limpio LIKE ? OR
      Cuadrilla LIKE ? OR
      Documento LIKE ? OR
      Telefono LIKE ? OR
      Partner LIKE ? OR
      Empresa LIKE ?
    )`);
    baseParams.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
  }

  const estadoClean = String(params.estado || 'TODOS').trim();
  if (estadoClean && estadoClean !== 'TODOS') {
    baseClauses.push(`UPPER(TRIM(COALESCE(Estado, ''))) = ?`);
    baseParams.push(estadoClean.toUpperCase());
  }

  const partnerClean = String(params.partner || 'TODOS').trim();
  if (partnerClean && partnerClean !== 'TODOS') {
    const likeP = `%${partnerClean}%`;
    baseClauses.push(`(Partner LIKE ? OR Empresa LIKE ?)`);
    baseParams.push(likeP, likeP);
  }

  const kpiWhereSql = baseClauses.length > 0 ? `WHERE ${baseClauses.join(' AND ')}` : '';

  const listClauses = [...baseClauses];
  const st = params.photoStatus || 'TODOS';
  if (st === 'PENDIENTES_APROBAR') listClauses.push(isPendingApproveSql);
  else if (st === 'SIN_FOTO') listClauses.push(noPhotoSql);
  else if (st === 'DESAPROBADAS') listClauses.push(isDisapprovedSql);
  else if (st === 'APROBADAS') listClauses.push(isApprovedSql);

  const listWhereSql = listClauses.length > 0 ? `WHERE ${listClauses.join(' AND ')}` : '';

  const [kpiRes, countRes, catalogRes, rowsRes]: any = await Promise.all([
    pool.query(
      `
      SELECT
        COUNT(*) AS total_tecnicos,
        COALESCE(SUM(${isPendingApproveSql}), 0) AS pendientes_aprobar,
        COALESCE(SUM(${noPhotoSql}), 0) AS sin_foto,
        COALESCE(SUM(${isDisapprovedSql}), 0) AS desaprobadas,
        COALESCE(SUM(${isApprovedSql}), 0) AS aprobadas
      FROM ${tbl}
      ${kpiWhereSql}
      `,
      baseParams
    ),
    pool.query(`SELECT COUNT(*) AS cnt FROM ${tbl} ${listWhereSql}`, baseParams),
    pool.query(
      `
      SELECT
        COALESCE(NULLIF(TRIM(Partner), ''), NULLIF(TRIM(Empresa), ''), 'SIN PARTNER') AS partner_raw,
        UPPER(COALESCE(NULLIF(TRIM(Estado), ''), 'SIN ESTADO')) AS estado_clean,
        COUNT(*) AS cnt
      FROM ${tbl}
      WHERE ${noBackupSql}
      GROUP BY partner_raw, estado_clean
      `
    ),
    pool.query(
      `
      SELECT
        ${pk},
        Empresa,
        Cuadrilla,
        Nombre_Tecnico_Limpio,
        Partner,
        Telefono,
        Documento,
        Foto_Img,
        Img_mejorada,
        foto_aprobada,
        Desaprueba_img,
        Estado
      FROM ${tbl}
      ${listWhereSql}
      ORDER BY (${isPendingApproveSql}) DESC, (${hasPhotoSql}) DESC, ${pk} DESC
      LIMIT ? OFFSET ?
      `,
      [...baseParams, pageSize, offset]
    ),
  ]);

  const partnersSet = new Set<string>();
  const estadosSet = new Set<string>();
  for (const c of catalogRes?.[0] || []) {
    partnersSet.add(cleanPartnerName(c.partner_raw));
    if (c.estado_clean) estadosSet.add(String(c.estado_clean));
  }

  const totalFiltered = Number(countRes?.[0]?.[0]?.cnt || 0);
  const kpiRow = kpiRes?.[0]?.[0] || {};

  return {
    ok: true,
    tableName: meta.tableName,
    kpis: {
      total_tecnicos: Number(kpiRow.total_tecnicos || 0),
      pendientes_aprobar: Number(kpiRow.pendientes_aprobar || 0),
      sin_foto: Number(kpiRow.sin_foto || 0),
      desaprobadas: Number(kpiRow.desaprobadas || 0),
      aprobadas: Number(kpiRow.aprobadas || 0),
    },
    catalogs: {
      partners: Array.from(partnersSet).sort((a, b) => a.localeCompare(b, 'es')),
      estados: Array.from(estadosSet).sort((a, b) => a.localeCompare(b, 'es')),
    },
    page,
    pageSize,
    total: totalFiltered,
    totalPages: Math.max(1, Math.ceil(totalFiltered / pageSize)),
    rows: (rowsRes?.[0] || []).map((r: any) => mapTecnicoRow(r, meta.pkCol)),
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
  return {
    ok: true,
    modelUsed,
    usedTemplate: hasKitLogos,
    modeUsed: activeMode,
    row: mapTecnicoRow(record, meta.pkCol),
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

  return {
    ok: true,
    row: mapTecnicoRow(rows[0], meta.pkCol),
  };
}

// === SEGMENTO: REPORTE DE REGULARIZACIÓN (DESAPROBADOS + SIN FOTOS) ===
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
  const meta = await getCuadrillasTableMeta();
  const tbl = `\`${meta.tableName}\``;

  const noBackupSql = `UPPER(COALESCE(Cuadrilla, '')) NOT LIKE '%BACKUP%'`;
  const hasOrigSql = `(Foto_Img IS NOT NULL AND LENGTH(TRIM(Foto_Img)) > 20 AND UPPER(TRIM(Foto_Img)) != 'NULL')`;
  const hasMejSql = `(Img_mejorada IS NOT NULL AND LENGTH(TRIM(Img_mejorada)) > 20 AND UPPER(TRIM(Img_mejorada)) != 'NULL')`;
  const hasPhotoSql = `(${hasOrigSql} OR ${hasMejSql})`;
  const noPhotoSql = `(NOT ${hasOrigSql} AND NOT ${hasMejSql})`;
  const hasDisReasonSql = `(Desaprueba_img IS NOT NULL AND TRIM(Desaprueba_img) != '' AND UPPER(TRIM(Desaprueba_img)) NOT IN ('NULL', 'NO', '0', 'FALSE', 'NINGUNO', '-'))`;
  const isDisapprovedSql = `(${hasPhotoSql} AND COALESCE(foto_aprobada, 0) != 1 AND ${hasDisReasonSql})`;

  const clauses: string[] = [noBackupSql, `(${noPhotoSql} OR ${isDisapprovedSql})`];
  const sqlParams: any[] = [];

  const qClean = String(params.q || '').trim();
  if (qClean) {
    const likeQ = `%${qClean}%`;
    clauses.push(`(
      Nombre_Tecnico_Limpio LIKE ? OR
      Cuadrilla LIKE ? OR
      Documento LIKE ? OR
      Telefono LIKE ? OR
      Partner LIKE ? OR
      Empresa LIKE ?
    )`);
    sqlParams.push(likeQ, likeQ, likeQ, likeQ, likeQ, likeQ);
  }

  const estadoClean = String(params.estado || 'TODOS').trim();
  if (estadoClean && estadoClean !== 'TODOS') {
    clauses.push(`UPPER(TRIM(COALESCE(Estado, ''))) = ?`);
    sqlParams.push(estadoClean.toUpperCase());
  }

  const partnerClean = String(params.partner || 'TODOS').trim();
  if (partnerClean && partnerClean !== 'TODOS') {
    const likeP = `%${partnerClean}%`;
    clauses.push(`(Partner LIKE ? OR Empresa LIKE ?)`);
    sqlParams.push(likeP, likeP);
  }

  const whereSql = `WHERE ${clauses.join(' AND ')}`;

  const [rawRows]: any = await pool.query(
    `
    SELECT
      Empresa,
      Cuadrilla,
      Nombre_Tecnico_Limpio,
      Partner,
      Telefono,
      Documento,
      Desaprueba_img,
      Estado,
      CASE WHEN ${isDisapprovedSql} THEN 'DESAPROBADO' ELSE 'SIN FOTO' END AS situacion_foto
    FROM ${tbl}
    ${whereSql}
    ORDER BY
      (${isDisapprovedSql}) DESC,
      COALESCE(Partner, Empresa, '') ASC,
      COALESCE(Nombre_Tecnico_Limpio, Cuadrilla, '') ASC
    `,
    sqlParams
  );

  const items: RegularizacionFotoRow[] = [];
  const summaryByPartner = new Map<
    string,
    { partner: string; desaprobados: number; sin_foto: number; total: number }
  >();

  for (const r of rawRows || []) {
    const partner = cleanPartnerName(r.Partner || r.Empresa || 'SIN PARTNER');
    const situacion: 'DESAPROBADO' | 'SIN FOTO' =
      r.situacion_foto === 'DESAPROBADO' ? 'DESAPROBADO' : 'SIN FOTO';
    const obs = parseDisapprovalReason(r.Desaprueba_img);

    items.push({
      partner,
      empresa: String(r.Empresa || '').trim() || '-',
      cuadrilla: String(r.Cuadrilla || '').trim() || '-',
      nombre_tecnico: String(r.Nombre_Tecnico_Limpio || r.Cuadrilla || 'Sin nombre').trim(),
      documento: String(r.Documento || '').trim() || '-',
      telefono: String(r.Telefono || '').trim() || '-',
      estado: String(r.Estado || 'SIN ESTADO').trim(),
      situacion_foto: situacion,
      observacion:
        situacion === 'DESAPROBADO'
          ? obs || 'Foto observada'
          : 'Sin fotografía registrada en Phoenix',
      accion_requerida:
        situacion === 'DESAPROBADO'
          ? 'Tomar nueva foto (pecho arriba, uniforme WIN y fondo blanco)'
          : 'Cargar foto carnet del técnico en Phoenix',
    });

    const pStat = summaryByPartner.get(partner) || {
      partner,
      desaprobados: 0,
      sin_foto: 0,
      total: 0,
    };
    if (situacion === 'DESAPROBADO') pStat.desaprobados += 1;
    else pStat.sin_foto += 1;
    pStat.total += 1;
    summaryByPartner.set(partner, pStat);
  }

  const byPartner = Array.from(summaryByPartner.values()).sort(
    (a, b) => b.total - a.total || a.partner.localeCompare(b.partner, 'es')
  );

  return { items, byPartner };
}