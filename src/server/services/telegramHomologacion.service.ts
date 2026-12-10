import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { INITIAL_TELEGRAM_HOMOLOGACIONES } from './telegramHomologacion.seeds';
import {
  TELEGRAM_TABLES,
  escBracket,
  getUnifiedTelegramSchema,
} from './telegramUnified.service';

// === SEGMENTO: TIPOS Y CACHÉ EN MEMORIA DE HOMOLOGACIÓN ===
export interface HomologacionRuleRecord {
  id: number;
  nombreRespondedor: string;
  nombreClave: string;
  nombreCorto: string;
  updatedAt: string;
}

export interface HomologacionEnrichedRule extends HomologacionRuleRecord {
  totalCasosBd: number;
}

export interface HomologacionResolution {
  nombreCorto: string;
  isHomologado: boolean;
  matchedBy: 'exact' | 'handle_base' | 'unmapped';
}

interface RulesCacheEntry {
  expiresAt: number;
  rows: HomologacionRuleRecord[];
}

interface RawDbCountsCacheEntry {
  expiresAt: number;
  countsByKey: Record<string, number>;
  rawNames: string[];
}

let tableInitialized = false;
let homologacionVersion = 1;
let rulesCache: RulesCacheEntry | null = null;
let rawDbCountsCache: RawDbCountsCacheEntry | null = null;

export function getHomologacionCacheVersion(): number {
  return homologacionVersion;
}

export function normalizeHomologacionKey(raw: string): string {
  return String(raw || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function collapseQuestionMarks(key: string): string {
  return key.replace(/\?+/g, '?').replace(/\s+/g, ' ').trim();
}

function invalidateHomologacionMemory(): void {
  homologacionVersion += 1;
  rulesCache = null;
}

// === SEGMENTO: INICIALIZACIÓN AUTOMÁTICA Y CARGA SEMILLA DE TB_NOMBRES ===
async function ensureHomologacionTableAndSeed(): Promise<void> {
  if (tableInitialized) return;
  const pool = await getTelegramSqlPool();

  await pool.request().query(`
    IF OBJECT_ID('dbo.telegram_homologacion_asesores', 'U') IS NULL
    BEGIN
      CREATE TABLE dbo.telegram_homologacion_asesores (
        id INT IDENTITY(1,1) PRIMARY KEY,
        nombre_respondedor NVARCHAR(200) NOT NULL,
        nombre_clave NVARCHAR(200) COLLATE Latin1_General_100_BIN2 NOT NULL,
        nombre_corto NVARCHAR(160) NOT NULL,
        updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
        CONSTRAINT UQ_tg_homolog_clave UNIQUE (nombre_clave)
      );
    END
  `);

  const countRes = await pool
    .request()
    .query(`SELECT COUNT(*) AS cnt FROM dbo.telegram_homologacion_asesores`);
  const currentCount = Number(countRes.recordset?.[0]?.cnt || 0);

  if (currentCount === 0) {
    const deduped = new Map<string, { resp: string; corto: string }>();
    for (const [rawResp, rawCorto] of INITIAL_TELEGRAM_HOMOLOGACIONES) {
      const resp = String(rawResp || '').trim();
      const corto = String(rawCorto || '').trim();
      const clave = normalizeHomologacionKey(resp);
      if (clave && corto) {
        deduped.set(clave, { resp, corto });
      }
    }

    const entries = Array.from(deduped.values());
    const chunkSize = 25;

    for (let i = 0; i < entries.length; i += chunkSize) {
      const chunk = entries.slice(i, i + chunkSize);
      const req = pool.request();
      const valuesSql: string[] = [];

      chunk.forEach((item: { resp: string; corto: string }, idx: number) => {
        const clave = normalizeHomologacionKey(item.resp);
        req.input(`r_${idx}`, sql.NVarChar(200), item.resp);
        req.input(`k_${idx}`, sql.NVarChar(200), clave);
        req.input(`c_${idx}`, sql.NVarChar(160), item.corto);
        valuesSql.push(`(@r_${idx}, @k_${idx}, @c_${idx})`);
      });

      await req.query(`
        INSERT INTO dbo.telegram_homologacion_asesores (nombre_respondedor, nombre_clave, nombre_corto)
        VALUES ${valuesSql.join(', ')}
      `);
    }
  }

  tableInitialized = true;
}

// === SEGMENTO: LECTURA DE REGLAS Y MOTOR DE RESOLUCIÓN ===
export async function listHomologacionRules(
  forceRefresh: boolean = false
): Promise<HomologacionRuleRecord[]> {
  await ensureHomologacionTableAndSeed();

  if (!forceRefresh && rulesCache && Date.now() < rulesCache.expiresAt) {
    return rulesCache.rows;
  }

  const pool = await getTelegramSqlPool();
  const res = await pool.request().query(`
    SELECT
      id,
      nombre_respondedor AS nombreRespondedor,
      nombre_clave AS nombreClave,
      nombre_corto AS nombreCorto,
      updated_at AS updatedAt
    FROM dbo.telegram_homologacion_asesores
    ORDER BY nombre_corto ASC, nombre_respondedor ASC
  `);

  const rawRecords: any[] = res.recordset || [];
  const rows: HomologacionRuleRecord[] = rawRecords.map((r: any) => ({
    id: Number(r.id),
    nombreRespondedor: String(r.nombreRespondedor || ''),
    nombreClave: String(r.nombreClave || ''),
    nombreCorto: String(r.nombreCorto || ''),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt || ''),
  }));

  rulesCache = {
    expiresAt: Date.now() + 3 * 60 * 1000,
    rows,
  };

  return rows;
}

export async function getHomologacionResolver(
  forceRefresh: boolean = false
): Promise<(rawAsesor: string) => HomologacionResolution> {
  const rules = await listHomologacionRules(forceRefresh);
  const exactMap = new Map<string, string>();
  const qCollapseMap = new Map<string, string>();

  for (const r of rules) {
    exactMap.set(r.nombreClave, r.nombreCorto);
    qCollapseMap.set(collapseQuestionMarks(r.nombreClave), r.nombreCorto);
  }

  return (rawAsesor: string): HomologacionResolution => {
    const trimmed = String(rawAsesor || '').trim();
    if (!trimmed || trimmed === '-') {
      return { nombreCorto: '-', isHomologado: false, matchedBy: 'unmapped' };
    }

    const key = normalizeHomologacionKey(trimmed);
    const exactHit = exactMap.get(key) || qCollapseMap.get(collapseQuestionMarks(key));
    if (exactHit) {
      return { nombreCorto: exactHit, isHomologado: true, matchedBy: 'exact' };
    }

    const handleMatch = trimmed.match(/^(.+?)\s*\(@[^)]+\)$/);
    if (handleMatch) {
      const baseKey = normalizeHomologacionKey(handleMatch[1]);
      const baseHit = exactMap.get(baseKey) || qCollapseMap.get(collapseQuestionMarks(baseKey));
      if (baseHit) {
        return { nombreCorto: baseHit, isHomologado: true, matchedBy: 'handle_base' };
      }
    }

    return { nombreCorto: trimmed, isHomologado: false, matchedBy: 'unmapped' };
  };
}

// === SEGMENTO: CONTEO DE NOMBRES EN LAS 3 TABLAS TELEGRAM ===
async function getRawDbAsesorCounts(
  forceRefresh: boolean = false
): Promise<RawDbCountsCacheEntry> {
  if (!forceRefresh && rawDbCountsCache && Date.now() < rawDbCountsCache.expiresAt) {
    return rawDbCountsCache;
  }

  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(false);
  const branches: string[] = [];

  for (const tbl of TELEGRAM_TABLES) {
    const tblSchema = schema.schemasByTable.get(tbl);
    const asesorCol = tblSchema?.actualColByLower.get('asesor_nombre');
    if (!tblSchema || !asesorCol) continue;

    const aBr = escBracket(asesorCol.actualName);
    branches.push(`
      SELECT
        LTRIM(RTRIM(CAST(${aBr} AS NVARCHAR(180)))) AS raw_name,
        COUNT_BIG(*) AS cnt
      FROM dbo.${escBracket(tbl)}
      WHERE ${aBr} IS NOT NULL
        AND LTRIM(RTRIM(CAST(${aBr} AS NVARCHAR(180)))) NOT IN ('', '-')
      GROUP BY LTRIM(RTRIM(CAST(${aBr} AS NVARCHAR(180))))
    `);
  }

  const countsByKey: Record<string, number> = {};
  const rawNames: string[] = [];

  if (branches.length > 0) {
    const res = await pool.request().query(`
      SELECT raw_name, SUM(cnt) AS total_casos
      FROM (${branches.join('\nUNION ALL\n')}) AS u_raw
      GROUP BY raw_name
    `);
    const recs: any[] = res.recordset || [];
    for (const r of recs) {
      const name = String(r.raw_name || '').trim();
      if (!name) continue;
      const cnt = Number(r.total_casos || 0);
      rawNames.push(name);
      const key = normalizeHomologacionKey(name);
      countsByKey[key] = (countsByKey[key] || 0) + cnt;
    }
  }

  rawDbCountsCache = {
    expiresAt: Date.now() + 2 * 60 * 1000,
    countsByKey,
    rawNames,
  };

  return rawDbCountsCache;
}

export async function resolveRawNamesForFilter(selectedAsesor: string): Promise<string[]> {
  const clean = String(selectedAsesor || '').trim();
  if (!clean || clean === 'TODOS' || clean === 'SIN_ASESOR') return [];

  const targetLower = clean.toLowerCase();
  const [rules, resolver, dbInfo] = await Promise.all([
    listHomologacionRules(false),
    getHomologacionResolver(false),
    getRawDbAsesorCounts(false),
  ]);

  const rawSet = new Set<string>();
  for (const r of rules) {
    if (r.nombreCorto.trim().toLowerCase() === targetLower) {
      rawSet.add(r.nombreRespondedor);
    }
  }
  for (const rawName of dbInfo.rawNames) {
    if (resolver(rawName).nombreCorto.trim().toLowerCase() === targetLower) {
      rawSet.add(rawName);
    }
  }

  if (rawSet.size === 0) {
    rawSet.add(clean);
  }
  return Array.from(rawSet);
}

// === SEGMENTO: PANEL COMPLETO Y CRUD DE ACTUALIZACIÓN / MODIFICACIÓN ===
export async function getHomologacionControlData(forceRefresh: boolean = false) {
  const [rules, resolver, dbInfo] = await Promise.all([
    listHomologacionRules(forceRefresh),
    getHomologacionResolver(forceRefresh),
    getRawDbAsesorCounts(forceRefresh),
  ]);

  const unmapped: { nombreRespondedor: string; totalCasos: number }[] = [];

  for (const rawName of dbInfo.rawNames) {
    const res = resolver(rawName);
    if (!res.isHomologado) {
      const cnt = dbInfo.countsByKey[normalizeHomologacionKey(rawName)] || 0;
      unmapped.push({ nombreRespondedor: rawName, totalCasos: cnt });
    }
  }

  unmapped.sort((a, b) => b.totalCasos - a.totalCasos);

  const enrichedRules: HomologacionEnrichedRule[] = rules.map((r: HomologacionRuleRecord) => ({
    ...r,
    totalCasosBd: dbInfo.countsByKey[r.nombreClave] || 0,
  }));

  const distinctNombresCortos = Array.from(
    new Set(rules.map((r: HomologacionRuleRecord) => r.nombreCorto.trim()).filter(Boolean))
  ).sort((a: string, b: string) => a.localeCompare(b, 'es'));

  return {
    ok: true,
    totalRules: enrichedRules.length,
    totalNombresCortos: distinctNombresCortos.length,
    nombresCortosCatalog: distinctNombresCortos,
    unmapped,
    rules: enrichedRules,
  };
}

export async function upsertTelegramHomologacion(params: {
  id?: number;
  nombreRespondedor: string;
  nombreCorto: string;
}) {
  await ensureHomologacionTableAndSeed();

  const resp = String(params.nombreRespondedor || '').trim();
  const corto = String(params.nombreCorto || '').trim();
  const clave = normalizeHomologacionKey(resp);

  if (!clave || !corto) {
    throw new Error('Debes indicar el Nombre Respondedor y el Nombre Corto');
  }

  const pool = await getTelegramSqlPool();
  const req = pool.request();
  req.input('resp', sql.NVarChar(200), resp);
  req.input('clave', sql.NVarChar(200), clave);
  req.input('corto', sql.NVarChar(160), corto);

  if (params.id && Number.isInteger(params.id) && params.id > 0) {
    req.input('id', sql.Int, params.id);
    await req.query(`
      UPDATE dbo.telegram_homologacion_asesores
      SET
        nombre_respondedor = @resp,
        nombre_clave = @clave,
        nombre_corto = @corto,
        updated_at = SYSUTCDATETIME()
      WHERE id = @id
    `);
  } else {
    await req.query(`
      MERGE dbo.telegram_homologacion_asesores AS target
      USING (SELECT @clave AS nombre_clave) AS src
      ON target.nombre_clave = src.nombre_clave
      WHEN MATCHED THEN
        UPDATE SET
          nombre_respondedor = @resp,
          nombre_corto = @corto,
          updated_at = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN
        INSERT (nombre_respondedor, nombre_clave, nombre_corto)
        VALUES (@resp, @clave, @corto);
    `);
  }

  invalidateHomologacionMemory();
  return getHomologacionControlData(true);
}

export async function deleteTelegramHomologacion(id: number) {
  await ensureHomologacionTableAndSeed();

  const pool = await getTelegramSqlPool();
  const req = pool.request();
  req.input('id', sql.Int, id);
  await req.query(`DELETE FROM dbo.telegram_homologacion_asesores WHERE id = @id`);

  invalidateHomologacionMemory();
  return getHomologacionControlData(true);
}