import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { INITIAL_TELEGRAM_HOMOLOGACIONES } from './telegramHomologacion.seeds';
import { queryCache } from '../config/cache';
import {
  TELEGRAM_TABLES,
  bindFilterInputs,
  buildTableWhereSql,
  cleanSearchToken,
  escBracket,
  fetchTelegramServiceIndex,
  getUnifiedTelegramSchema,
  matchesIndexItemFilters,
  parseCanonicalServicesFilter,
  resolveActiveTablesForFilters,
  type CargoFilterSqlSpec,
  type FilterOptions,
  type TelegramServiceIndexItem,
} from './telegramUnified.service';

// === SEGMENTO: TIPOS Y CACHÉ EN MEMORIA DE HOMOLOGACIÓN CON CARGO ===
export type HomologacionCargo = 'Asesor' | 'Supervisor';

export interface HomologacionRuleRecord {
  id: number;
  nombreRespondedor: string;
  nombreClave: string;
  nombreCorto: string;
  cargo: HomologacionCargo;
  updatedAt: string;
}

export interface HomologacionRuleInput {
  id: number;
  nombreRespondedor: string;
  nombreClave: string;
  nombreCorto: string;
  cargo?: HomologacionCargo;
  updatedAt: string;
}

export interface HomologacionEnrichedRule extends HomologacionRuleRecord {
  totalCasosBd: number;
}

export interface HomologacionResolution {
  nombreCorto: string;
  cargo: HomologacionCargo;
  isHomologado: boolean;
  matchedBy: 'exact' | 'handle_base' | 'unmapped';
}

export interface RawResponderStatItem {
  nombreRespondedor: string;
  nombreClave: string;
  totalCasos: number;
}

interface RulesCacheEntry {
  expiresAt: number;
  rows: HomologacionRuleRecord[];
}

interface RawDbCountsCacheEntry {
  expiresAt: number;
  windowDays: number;
  countsByKey: Record<string, number>;
  rawItems: RawResponderStatItem[];
}

const STATS_WINDOW_DAYS = 90;

let tableInitPromise: Promise<void> | null = null;
let homologacionVersion = 1;
let rulesCache: RulesCacheEntry | null = null;
let rawDbCountsCache: RawDbCountsCacheEntry | null = null;
let inFlightCountsPromise: Promise<RawDbCountsCacheEntry> | null = null;

export function getHomologacionCacheVersion(): number {
  return homologacionVersion;
}

export function normalizeHomologacionKey(raw: string): string {
  return String(raw || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeHomologacionCargo(raw?: unknown): HomologacionCargo {
  return String(raw || '').trim().toLowerCase() === 'supervisor' ? 'Supervisor' : 'Asesor';
}

function collapseQuestionMarks(key: string): string {
  return key.replace(/\?+/g, '?').replace(/\s+/g, ' ').trim();
}

function escapeSqlServerLikeLiteral(str: string): string {
  return str.replace(/\[/g, '[[]').replace(/%/g, '[%]').replace(/_/g, '[_]');
}

function invalidateHomologacionMemory(): void {
  homologacionVersion += 1;
  rulesCache = null;
}

export function buildResolverFromRules(
  rules: HomologacionRuleInput[]
): (rawAsesor: string) => HomologacionResolution {
  const exactMap = new Map<string, { nombreCorto: string; cargo: HomologacionCargo }>();
  const qCollapseMap = new Map<string, { nombreCorto: string; cargo: HomologacionCargo }>();

  for (const r of rules) {
    const entry = {
      nombreCorto: r.nombreCorto,
      cargo: normalizeHomologacionCargo(r.cargo),
    };
    exactMap.set(r.nombreClave, entry);
    qCollapseMap.set(collapseQuestionMarks(r.nombreClave), entry);
  }

  return (rawAsesor: string): HomologacionResolution => {
    const trimmed = String(rawAsesor || '').trim();
    if (!trimmed || trimmed === '-') {
      return { nombreCorto: '-', cargo: 'Asesor', isHomologado: false, matchedBy: 'unmapped' };
    }

    const key = normalizeHomologacionKey(trimmed);
    const exactHit = exactMap.get(key) || qCollapseMap.get(collapseQuestionMarks(key));
    if (exactHit) {
      return {
        nombreCorto: exactHit.nombreCorto,
        cargo: exactHit.cargo,
        isHomologado: true,
        matchedBy: 'exact',
      };
    }

    const handleMatch = trimmed.match(/^(.+?)\s*\(@[^)]+\)$/);
    if (handleMatch) {
      const baseKey = normalizeHomologacionKey(handleMatch[1]);
      const baseHit = exactMap.get(baseKey) || qCollapseMap.get(collapseQuestionMarks(baseKey));
      if (baseHit) {
        return {
          nombreCorto: baseHit.nombreCorto,
          cargo: baseHit.cargo,
          isHomologado: true,
          matchedBy: 'handle_base',
        };
      }
    }

    return { nombreCorto: trimmed, cargo: 'Asesor', isHomologado: false, matchedBy: 'unmapped' };
  };
}

// === SEGMENTO: INICIALIZACIÓN Y AUTO-MIGRACIÓN DE COLUMNA CARGO EN SQL SERVER ===
async function ensureHomologacionTableAndSeed(): Promise<void> {
  if (!tableInitPromise) {
    tableInitPromise = (async () => {
      const pool = await getTelegramSqlPool();

      // Batch 1 aislado: garantiza que la tabla y la columna [cargo] existan antes de compilar SELECT/MERGE
      await pool.request().query(`
        IF OBJECT_ID('dbo.telegram_homologacion_asesores', 'U') IS NULL
        BEGIN
          CREATE TABLE dbo.telegram_homologacion_asesores (
            id INT IDENTITY(1,1) PRIMARY KEY,
            nombre_respondedor NVARCHAR(200) NOT NULL,
            nombre_clave NVARCHAR(200) COLLATE Latin1_General_100_BIN2 NOT NULL,
            nombre_corto NVARCHAR(160) NOT NULL,
            cargo NVARCHAR(30) NOT NULL CONSTRAINT DF_tg_homolog_cargo DEFAULT 'Asesor',
            updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(),
            CONSTRAINT UQ_tg_homolog_clave UNIQUE (nombre_clave)
          );
        END
        ELSE IF COL_LENGTH('dbo.telegram_homologacion_asesores', 'cargo') IS NULL
        BEGIN
          ALTER TABLE dbo.telegram_homologacion_asesores
          ADD cargo NVARCHAR(30) NOT NULL CONSTRAINT DF_tg_homolog_cargo DEFAULT 'Asesor';
        END
      `);

      const countRes = await pool
        .request()
        .query(`SELECT COUNT(*) AS cnt FROM dbo.telegram_homologacion_asesores WITH (NOLOCK)`);
      const currentCount = Number(countRes.recordset?.[0]?.cnt || 0);

      if (currentCount === 0) {
        const deduped = new Map<string, { resp: string; corto: string; cargo: HomologacionCargo }>();
        for (const [rawResp, rawCorto] of INITIAL_TELEGRAM_HOMOLOGACIONES) {
          const resp = String(rawResp || '').trim();
          const corto = String(rawCorto || '').trim();
          const clave = normalizeHomologacionKey(resp);
          const inferredCargo: HomologacionCargo = /\bsup\.?\b/i.test(resp)
            ? 'Supervisor'
            : 'Asesor';
          if (clave && corto) {
            deduped.set(clave, { resp, corto, cargo: inferredCargo });
          }
        }

        const entries = Array.from(deduped.values());
        const chunkSize = 25;

        for (let i = 0; i < entries.length; i += chunkSize) {
          const chunk = entries.slice(i, i + chunkSize);
          const req = pool.request();
          const valuesSql: string[] = [];

          chunk.forEach((item, idx) => {
            const clave = normalizeHomologacionKey(item.resp);
            req.input(`r_${idx}`, sql.NVarChar(200), item.resp);
            req.input(`k_${idx}`, sql.NVarChar(200), clave);
            req.input(`c_${idx}`, sql.NVarChar(160), item.corto);
            req.input(`g_${idx}`, sql.NVarChar(30), item.cargo);
            valuesSql.push(`(@r_${idx}, @k_${idx}, @c_${idx}, @g_${idx})`);
          });

          await req.query(`
            MERGE dbo.telegram_homologacion_asesores AS target
            USING (VALUES ${valuesSql.join(', ')}) AS src (nombre_respondedor, nombre_clave, nombre_corto, cargo)
              ON target.nombre_clave = src.nombre_clave
            WHEN NOT MATCHED BY TARGET THEN
              INSERT (nombre_respondedor, nombre_clave, nombre_corto, cargo)
              VALUES (src.nombre_respondedor, src.nombre_clave, src.nombre_corto, src.cargo);
          `);
        }
      }
    })().catch((err) => {
      tableInitPromise = null;
      throw err;
    });
  }

  return tableInitPromise;
}

// === SEGMENTO: LECTURA DE REGLAS MAESTRAS (<80ms) Y MOTOR DE RESOLUCIÓN ===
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
      cargo,
      updated_at AS updatedAt
    FROM dbo.telegram_homologacion_asesores WITH (NOLOCK)
    ORDER BY nombre_corto ASC, nombre_respondedor ASC
  `);

  const rawRecords: any[] = res.recordset || [];
  const rows: HomologacionRuleRecord[] = rawRecords.map((r: any) => ({
    id: Number(r.id),
    nombreRespondedor: String(r.nombreRespondedor || ''),
    nombreClave: String(r.nombreClave || ''),
    nombreCorto: String(r.nombreCorto || ''),
    cargo: normalizeHomologacionCargo(r.cargo),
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
  return buildResolverFromRules(rules);
}

// === SEGMENTO: AGREGACIÓN NO BLOQUEANTE DE CASOS EN TABLAS TELEGRAM ===
async function getRawDbAsesorCounts(
  forceRefresh: boolean = false
): Promise<RawDbCountsCacheEntry> {
  if (!forceRefresh && rawDbCountsCache && Date.now() < rawDbCountsCache.expiresAt) {
    return rawDbCountsCache;
  }

  if (!forceRefresh && inFlightCountsPromise) {
    return inFlightCountsPromise;
  }

  const runPromise = (async (): Promise<RawDbCountsCacheEntry> => {
    const pool = await getTelegramSqlPool();
    const schema = await getUnifiedTelegramSchema(false);

    const perTableQueries = TELEGRAM_TABLES.map(async (tbl) => {
      const tblSchema = schema.schemasByTable.get(tbl);
      const asesorCol = tblSchema?.actualColByLower.get('asesor_nombre');
      if (!tblSchema || !asesorCol) return [];

      const aBr = escBracket(asesorCol.actualName);
      const isLegacyLob =
        asesorCol.maxLen === -1 ||
        asesorCol.dataType === 'text' ||
        asesorCol.dataType === 'ntext';
      const groupExpr = isLegacyLob ? `CAST(${aBr} AS NVARCHAR(180))` : aBr;

      const whereClauses: string[] = [`${aBr} IS NOT NULL`];
      if (!isLegacyLob) {
        whereClauses.push(`${aBr} <> ''`, `${aBr} <> '-'`);
      }

      if (tblSchema.dateColActual) {
        const dBr = escBracket(tblSchema.dateColActual);
        whereClauses.push(`${dBr} >= DATEADD(DAY, -@windowDays, SYSUTCDATETIME())`);
      }

      const req = pool.request();
      req.input('windowDays', sql.Int, STATS_WINDOW_DAYS);

      const res = await req.query(`
        SELECT
          ${groupExpr} AS raw_name,
          COUNT_BIG(*) AS cnt
        FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
        WHERE ${whereClauses.join(' AND ')}
        GROUP BY ${groupExpr}
      `);

      return res.recordset || [];
    });

    const settled = await Promise.allSettled(perTableQueries);
    const countsByKey: Record<string, number> = {};
    const displayByKey = new Map<string, { nombreRespondedor: string; totalCasos: number }>();

    for (const outcome of settled) {
      if (outcome.status !== 'fulfilled') continue;
      for (const r of outcome.value) {
        const trimmed = String(r.raw_name || '').trim();
        if (!trimmed || trimmed === '-') continue;
        const cnt = Number(r.cnt || 0);
        if (cnt <= 0) continue;

        const key = normalizeHomologacionKey(trimmed);
        countsByKey[key] = (countsByKey[key] || 0) + cnt;

        const prev = displayByKey.get(key);
        if (prev) {
          prev.totalCasos += cnt;
        } else {
          displayByKey.set(key, { nombreRespondedor: trimmed, totalCasos: cnt });
        }
      }
    }

    const rawItems: RawResponderStatItem[] = Array.from(displayByKey.entries())
      .map(([nombreClave, info]) => ({
        nombreRespondedor: info.nombreRespondedor,
        nombreClave,
        totalCasos: info.totalCasos,
      }))
      .sort((a, b) => b.totalCasos - a.totalCasos);

    const entry: RawDbCountsCacheEntry = {
      expiresAt: Date.now() + 3 * 60 * 1000,
      windowDays: STATS_WINDOW_DAYS,
      countsByKey,
      rawItems,
    };

    rawDbCountsCache = entry;
    return entry;
  })();

  inFlightCountsPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    if (inFlightCountsPromise === runPromise) {
      inFlightCountsPromise = null;
    }
  }
}

export async function resolveRawNamesForFilter(selectedAsesor: string): Promise<string[]> {
  const clean = String(selectedAsesor || '').trim();
  if (!clean || clean === 'TODOS' || clean === 'SIN_ASESOR') return [];

  const targetLower = clean.toLowerCase();
  const rules = await listHomologacionRules(false);
  const resolver = buildResolverFromRules(rules);

  const rawSet = new Set<string>();
  for (const r of rules) {
    if (r.nombreCorto.trim().toLowerCase() === targetLower) {
      rawSet.add(r.nombreRespondedor);
    }
  }

  if (rawDbCountsCache && Date.now() < rawDbCountsCache.expiresAt) {
    for (const item of rawDbCountsCache.rawItems) {
      if (resolver(item.nombreRespondedor).nombreCorto.trim().toLowerCase() === targetLower) {
        rawSet.add(item.nombreRespondedor);
      }
    }
  } else {
    void getRawDbAsesorCounts(false).catch(() => {});
  }

  if (rawSet.size === 0) {
    rawSet.add(clean);
  }
  return Array.from(rawSet);
}

// === SEGMENTO: ESPECIFICACIÓN SQL DE FILTRO POR CARGO (PARIDAD 100% CON ANALYTICS) ===
export async function resolveCargoFilterSpec(rawCargo?: string): Promise<CargoFilterSqlSpec> {
  const clean = String(rawCargo || '').trim().toLowerCase();
  if (clean !== 'asesor' && clean !== 'supervisor') {
    return { mode: 'ALL', exactNames: [], handlePatterns: [] };
  }

  const rules = await listHomologacionRules(false);
  const supExactSet = new Set<string>();
  const supHandleSet = new Set<string>();

  for (const r of rules) {
    if (r.cargo === 'Supervisor') {
      const trimmedResp = r.nombreRespondedor.trim();
      if (!trimmedResp) continue;
      supExactSet.add(trimmedResp);
      if (!trimmedResp.includes('(@')) {
        supHandleSet.add(`${escapeSqlServerLikeLiteral(trimmedResp)} (@%)`);
      }
    }
  }

  const exactNames = Array.from(supExactSet);
  const handlePatterns = Array.from(supHandleSet);

  if (clean === 'supervisor') {
    if (exactNames.length === 0 && handlePatterns.length === 0) {
      return { mode: 'EMPTY', exactNames: [], handlePatterns: [] };
    }
    return { mode: 'IN', exactNames, handlePatterns };
  }

  // Para 'Asesor': incluye asesores homologados como Asesor + no homologados con asesor_nombre válido, excluyendo Supervisores
  return { mode: 'NOT_IN', exactNames, handlePatterns };
}

// === SEGMENTO: CATÁLOGO MAESTRO CRUD INSTANTÁNEO CON CONTEO POR CARGO ===
export async function getHomologacionControlData(forceRefresh: boolean = false) {
  const rules = await listHomologacionRules(forceRefresh);
  const resolver = buildResolverFromRules(rules);
  const warmStats =
    rawDbCountsCache && Date.now() < rawDbCountsCache.expiresAt ? rawDbCountsCache : null;

  const unmapped: { nombreRespondedor: string; totalCasos: number }[] = [];
  if (warmStats) {
    for (const item of warmStats.rawItems) {
      if (!resolver(item.nombreRespondedor).isHomologado) {
        unmapped.push({
          nombreRespondedor: item.nombreRespondedor,
          totalCasos: item.totalCasos,
        });
      }
    }
  }

  const enrichedRules: HomologacionEnrichedRule[] = rules.map((r) => ({
    ...r,
    totalCasosBd: warmStats ? warmStats.countsByKey[r.nombreClave] || 0 : 0,
  }));

  const cargoByPerson = new Map<string, HomologacionCargo>();
  for (const r of rules) {
    const shortName = r.nombreCorto.trim();
    if (!shortName) continue;
    const prev = cargoByPerson.get(shortName);
    if (!prev || r.cargo === 'Supervisor') {
      cargoByPerson.set(shortName, r.cargo);
    }
  }

  const distinctNombresCortos = Array.from(cargoByPerson.keys()).sort((a, b) =>
    a.localeCompare(b, 'es')
  );

  let totalSupervisores = 0;
  let totalAsesores = 0;
  for (const cargo of cargoByPerson.values()) {
    if (cargo === 'Supervisor') totalSupervisores += 1;
    else totalAsesores += 1;
  }

  return {
    ok: true,
    statsReady: Boolean(warmStats),
    totalRules: enrichedRules.length,
    totalNombresCortos: distinctNombresCortos.length,
    totalAsesores,
    totalSupervisores,
    nombresCortosCatalog: distinctNombresCortos,
    unmapped,
    rules: enrichedRules,
  };
}

// === SEGMENTO: ESTADÍSTICAS DE HOMOLOGACIÓN SEGMENTADAS POR FILTROS ACTIVOS ===
export interface HomologacionFilterParams {
  startDate?: string;
  endDate?: string;
  ignoreDates?: boolean;
  q?: string;
  service?: string;
  estado?: string;
  tipoSolicitud?: string;
  hora?: number | null;
  intervalMinutes?: number;
  onlyAuto?: boolean;
  tzOffset?: number;
}

export async function getHomologacionStats(
  forceRefresh: boolean = false,
  filters?: HomologacionFilterParams
) {
  const hasScopedFilters =
    filters !== undefined &&
    (Boolean(filters.startDate && filters.endDate && !filters.ignoreDates) ||
      Boolean(filters.ignoreDates) ||
      Boolean(filters.q) ||
      Boolean(filters.service && filters.service !== 'Todos los servicios'));

  if (!hasScopedFilters) {
    const [rules, dbInfo] = await Promise.all([
      listHomologacionRules(false),
      getRawDbAsesorCounts(forceRefresh),
    ]);
    const resolver = buildResolverFromRules(rules);
    const unmapped = dbInfo.rawItems
      .filter((item) => !resolver(item.nombreRespondedor).isHomologado)
      .map((item) => ({ nombreRespondedor: item.nombreRespondedor, totalCasos: item.totalCasos }));

    return {
      ok: true,
      windowDays: dbInfo.windowDays,
      countsByKey: dbInfo.countsByKey,
      rawItems: dbInfo.rawItems,
      unmapped,
    };
  }

  const filterOpts: FilterOptions = {
    q: cleanSearchToken(filters?.q || ''),
    service: (filters?.service || 'Todos los servicios').trim(),
    estado: (filters?.estado || 'TODOS').trim(),
    tipoSolicitud: (filters?.tipoSolicitud || 'TODOS').trim(),
    hora: filters?.hora ?? null,
    intervalMinutes: filters?.intervalMinutes ?? 60,
    onlyAuto: Boolean(filters?.onlyAuto),
    tzOffset: Number.isInteger(filters?.tzOffset) ? Number(filters!.tzOffset) : -5,
    startDate: filters?.startDate || '',
    endDate: filters?.endDate || '',
    ignoreDates: Boolean(filters?.ignoreDates),
  };

  const cacheKey = `tg_hom_stats_v4_${filterOpts.ignoreDates ? 'ALL' : `${filterOpts.startDate}_${filterOpts.endDate}`}_${filterOpts.service}_${filterOpts.q}_${filterOpts.estado}_${filterOpts.tipoSolicitud}_${filterOpts.hora}_${filterOpts.intervalMinutes}_${filterOpts.onlyAuto}_${filterOpts.tzOffset}`;

  if (!forceRefresh) {
    const cached = queryCache.get<any>(cacheKey);
    if (cached) return cached;
  }

  const [rules, pool, schema] = await Promise.all([
    listHomologacionRules(false),
    getTelegramSqlPool(),
    getUnifiedTelegramSchema(false),
  ]);

  const targetServices = parseCanonicalServicesFilter(filterOpts.service);
  const tzVal = filterOpts.tzOffset ?? -5;
  const scopeTag = filterOpts.ignoreDates
    ? 'ALL'
    : `${filterOpts.startDate}_${filterOpts.endDate}_tz${tzVal}`;
  const warmIdx = !forceRefresh
    ? queryCache.get<TelegramServiceIndexItem[]>(`tg_srv_idx_v2_ALL_${scopeTag}_${filterOpts.q}`)
    : undefined;

  const countsByKey: Record<string, number> = {};
  const displayByKey = new Map<string, { nombreRespondedor: string; totalCasos: number }>();

  if (targetServices || warmIdx) {
    const idxItems =
      warmIdx ||
      (await fetchTelegramServiceIndex({
        pool,
        schema,
        startDate: filterOpts.startDate,
        endDate: filterOpts.endDate,
        ignoreDates: filterOpts.ignoreDates,
        qClean: filterOpts.q,
        tzOffset: tzVal,
        origen: 'ALL',
        forceRefresh,
      }));

    const estadoTarget =
      filterOpts.estado && filterOpts.estado !== 'TODOS'
        ? filterOpts.estado.trim().toLowerCase()
        : null;
    const tipoTarget =
      filterOpts.tipoSolicitud && filterOpts.tipoSolicitud !== 'TODOS'
        ? filterOpts.tipoSolicitud.trim().toLowerCase()
        : null;
    const intervalMin =
      filterOpts.intervalMinutes === 15 || filterOpts.intervalMinutes === 30
        ? filterOpts.intervalMinutes
        : 60;

    for (const item of idxItems) {
      if (!item.asesorRaw) continue;
      if (
        !matchesIndexItemFilters(item, {
          targetServices,
          estadoTarget,
          tipoTarget,
          asesor: 'TODOS',
          asesorTargetLower: null,
          asesorRawLowerSet: new Set(),
          cargoTarget: null,
          hora: filterOpts.hora ?? null,
          intervalMinutes: intervalMin,
          onlyAuto: Boolean(filterOpts.onlyAuto),
          tzOffset: tzVal,
        })
      ) {
        continue;
      }

      const key = normalizeHomologacionKey(item.asesorRaw);
      countsByKey[key] = (countsByKey[key] || 0) + 1;
      const prev = displayByKey.get(key);
      if (prev) prev.totalCasos += 1;
      else displayByKey.set(key, { nombreRespondedor: item.asesorRaw, totalCasos: 1 });
    }
  } else {
    const activeTables = resolveActiveTablesForFilters(schema, filterOpts, 'ALL');
    const perTableQueries = activeTables.map(async (tbl) => {
      const tblSchema = schema.schemasByTable.get(tbl);
      const asesorCol = tblSchema?.actualColByLower.get('asesor_nombre');
      if (!tblSchema || !asesorCol) return [];

      const aBr = escBracket(asesorCol.actualName);
      const isLegacyLob =
        asesorCol.maxLen === -1 || asesorCol.dataType === 'text' || asesorCol.dataType === 'ntext';
      const groupExpr = isLegacyLob ? `CAST(${aBr} AS NVARCHAR(180))` : aBr;

      const baseWhere = buildTableWhereSql(tblSchema, filterOpts);
      const notNullCond = isLegacyLob
        ? `${aBr} IS NOT NULL`
        : `${aBr} IS NOT NULL AND ${aBr} <> '' AND ${aBr} <> '-'`;
      const whereSql = baseWhere ? `${baseWhere} AND ${notNullCond}` : `WHERE ${notNullCond}`;

      const req = pool.request();
      bindFilterInputs(req, filterOpts);

      const res = await req.query(`
        SELECT ${groupExpr} AS raw_name, COUNT_BIG(*) AS cnt
        FROM dbo.${escBracket(tbl)} WITH (NOLOCK)
        ${whereSql}
        GROUP BY ${groupExpr}
      `);
      return res.recordset || [];
    });

    const settled = await Promise.allSettled(perTableQueries);
    for (const outcome of settled) {
      if (outcome.status !== 'fulfilled') continue;
      for (const r of outcome.value) {
        const trimmed = String(r.raw_name || '').trim();
        if (!trimmed || trimmed === '-') continue;
        const cnt = Number(r.cnt || 0);
        if (cnt <= 0) continue;

        const key = normalizeHomologacionKey(trimmed);
        countsByKey[key] = (countsByKey[key] || 0) + cnt;
        const prev = displayByKey.get(key);
        if (prev) prev.totalCasos += cnt;
        else displayByKey.set(key, { nombreRespondedor: trimmed, totalCasos: cnt });
      }
    }
  }

  const rawItems: RawResponderStatItem[] = Array.from(displayByKey.entries())
    .map(([nombreClave, info]) => ({
      nombreRespondedor: info.nombreRespondedor,
      nombreClave,
      totalCasos: info.totalCasos,
    }))
    .sort((a, b) => b.totalCasos - a.totalCasos);

  const resolver = buildResolverFromRules(rules);
  const unmapped = rawItems
    .filter((item) => !resolver(item.nombreRespondedor).isHomologado)
    .map((item) => ({ nombreRespondedor: item.nombreRespondedor, totalCasos: item.totalCasos }));

  const payload = {
    ok: true,
    windowDays: 0,
    countsByKey,
    rawItems,
    unmapped,
  };

  queryCache.set(cacheKey, payload, 60);
  return payload;
}

export async function upsertTelegramHomologacion(params: {
  id?: number;
  nombreRespondedor: string;
  nombreCorto: string;
  cargo?: string;
}) {
  await ensureHomologacionTableAndSeed();

  const resp = String(params.nombreRespondedor || '').trim();
  const corto = String(params.nombreCorto || '').trim();
  const clave = normalizeHomologacionKey(resp);
  const cargo = normalizeHomologacionCargo(params.cargo);

  if (!clave || !corto) {
    throw new Error('Debes indicar el Nombre Respondedor y el Nombre Corto');
  }

  const pool = await getTelegramSqlPool();
  const req = pool.request();
  req.input('resp', sql.NVarChar(200), resp);
  req.input('clave', sql.NVarChar(200), clave);
  req.input('corto', sql.NVarChar(160), corto);
  req.input('cargo', sql.NVarChar(30), cargo);

  if (params.id && Number.isInteger(params.id) && params.id > 0) {
    req.input('id', sql.Int, params.id);
    await req.query(`
      UPDATE dbo.telegram_homologacion_asesores
      SET
        nombre_respondedor = @resp,
        nombre_clave = @clave,
        nombre_corto = @corto,
        cargo = @cargo,
        updated_at = SYSUTCDATETIME()
      WHERE id = @id;

      UPDATE dbo.telegram_homologacion_asesores
      SET
        cargo = @cargo,
        updated_at = SYSUTCDATETIME()
      WHERE LOWER(LTRIM(RTRIM(nombre_corto))) = LOWER(LTRIM(RTRIM(@corto)));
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
          cargo = @cargo,
          updated_at = SYSUTCDATETIME()
      WHEN NOT MATCHED THEN
        INSERT (nombre_respondedor, nombre_clave, nombre_corto, cargo)
        VALUES (@resp, @clave, @corto, @cargo);

      UPDATE dbo.telegram_homologacion_asesores
      SET
        cargo = @cargo,
        updated_at = SYSUTCDATETIME()
      WHERE LOWER(LTRIM(RTRIM(nombre_corto))) = LOWER(LTRIM(RTRIM(@corto)));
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