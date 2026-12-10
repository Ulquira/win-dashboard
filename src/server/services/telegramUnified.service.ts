import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';

// === SEGMENTO: CONSTANTES Y TIPOS DEL MOTOR UNIFICADO SQL SERVER ===
export const TELEGRAM_TABLES = ['solicitudes3', 'solicitudes2', 'solicitudes'] as const;
export type TelegramTableName = (typeof TELEGRAM_TABLES)[number];
export type TelegramOriginFilter = 'ALL' | TelegramTableName;

export interface UnifiedColumnMeta {
  name: string;
  sqlCastType: string;
  displayType: string;
}

interface TableSchemaMap {
  table: TelegramTableName;
  actualColByLower: Map<string, { actualName: string; dataType: string }>;
}

interface CachedSchemaBundle {
  expiresAt: number;
  unifiedColumns: UnifiedColumnMeta[];
  schemasByTable: Map<TelegramTableName, TableSchemaMap>;
  primaryDateCol: string | null;
  primaryIdCol: string;
}

let schemaCache: CachedSchemaBundle | null = null;
let summaryCache: { expiresAt: number; data: any } | null = null;

export function isAllowedTelegramTable(raw: string): raw is TelegramTableName {
  return (TELEGRAM_TABLES as readonly string[]).includes(raw);
}

function escBracket(identifier: string): string {
  return `[${identifier.replace(/\]/g, ']]')}]`;
}

function mapToUnifiedSqlCast(rawDataType: string): { sqlCastType: string; displayType: string } {
  const dt = String(rawDataType || '').toLowerCase();
  if (dt === 'bigint') return { sqlCastType: 'BIGINT', displayType: 'bigint' };
  if (dt === 'int' || dt === 'smallint' || dt === 'tinyint') {
    return { sqlCastType: 'BIGINT', displayType: dt };
  }
  if (dt === 'bit') return { sqlCastType: 'BIT', displayType: 'bit' };
  if (dt === 'decimal' || dt === 'numeric' || dt === 'float' || dt === 'real' || dt === 'money') {
    return { sqlCastType: 'FLOAT', displayType: dt };
  }
  if (dt.includes('date') || dt.includes('time')) {
    return { sqlCastType: 'DATETIME2', displayType: dt };
  }
  return { sqlCastType: 'NVARCHAR(MAX)', displayType: dt || 'nvarchar' };
}

// === SEGMENTO: DESCUBRIMIENTO Y HOMOLOGACIÓN DINÁMICA DE LAS 3 TABLAS ===
export async function getUnifiedTelegramSchema(forceRefresh = false): Promise<CachedSchemaBundle> {
  if (!forceRefresh && schemaCache && Date.now() < schemaCache.expiresAt) {
    return schemaCache;
  }

  const pool = await getTelegramSqlPool();
  const colsRes = await pool.request().query(`
    SELECT
      TABLE_NAME AS tableName,
      COLUMN_NAME AS columnName,
      DATA_TYPE AS dataType,
      ORDINAL_POSITION AS ordinalPos
    FROM INFORMATION_SCHEMA.COLUMNS
    WHERE TABLE_SCHEMA = 'dbo'
      AND TABLE_NAME IN ('solicitudes3', 'solicitudes2', 'solicitudes')
    ORDER BY
      CASE TABLE_NAME
        WHEN 'solicitudes3' THEN 1
        WHEN 'solicitudes2' THEN 2
        ELSE 3
      END,
      ORDINAL_POSITION ASC
  `);

  const schemasByTable = new Map<TelegramTableName, TableSchemaMap>();
  for (const t of TELEGRAM_TABLES) {
    schemasByTable.set(t, { table: t, actualColByLower: new Map() });
  }

  const canonicalMap = new Map<string, UnifiedColumnMeta>();

  for (const r of colsRes.recordset || []) {
    const tName = String(r.tableName || '').toLowerCase() as TelegramTableName;
    if (!schemasByTable.has(tName)) continue;

    const colName = String(r.columnName || '').trim();
    const lower = colName.toLowerCase();
    const dataType = String(r.dataType || 'nvarchar').toLowerCase();

    schemasByTable.get(tName)!.actualColByLower.set(lower, {
      actualName: colName,
      dataType,
    });

    const mapped = mapToUnifiedSqlCast(dataType);
    const existing = canonicalMap.get(lower);
    if (!existing) {
      canonicalMap.set(lower, {
        name: colName,
        sqlCastType: mapped.sqlCastType,
        displayType: mapped.displayType,
      });
    } else if (existing.sqlCastType !== mapped.sqlCastType) {
      // Si difiere el tipo entre tablas (ej. int vs nvarchar), promover a NVARCHAR(MAX)
      existing.sqlCastType = 'NVARCHAR(MAX)';
      existing.displayType = 'nvarchar';
    }
  }

  const unifiedColumns = Array.from(canonicalMap.values());
  const dateCandidates = ['fecha_creacion', 'ultima_actividad', 'created_at', 'fecha'];
  let primaryDateCol: string | null = null;
  for (const cand of dateCandidates) {
    const hit = canonicalMap.get(cand);
    if (hit) {
      primaryDateCol = hit.name;
      break;
    }
  }

  const primaryIdCol = canonicalMap.get('id')?.name || unifiedColumns[0]?.name || 'ID';

  schemaCache = {
    expiresAt: Date.now() + 5 * 60 * 1000,
    unifiedColumns,
    schemasByTable,
    primaryDateCol,
    primaryIdCol,
  };

  return schemaCache;
}

// === SEGMENTO: CONSTRUCCIÓN DE SUBCONSULTAS ALINEADAS PARA UNION ALL ===
function buildTableBranchSql(params: {
  table: TelegramTableName;
  schema: CachedSchemaBundle;
  topLimit: number | null;
  q: string;
  estado: string;
  tipoSolicitud: string;
  startDate: string;
  endDate: string;
}): string {
  const { table, schema, topLimit, q, estado, tipoSolicitud, startDate, endDate } = params;
  const tblSchema = schema.schemasByTable.get(table)!;
  const whereParts: string[] = [];

  if (estado && estado !== 'TODOS') {
    const estCol = tblSchema.actualColByLower.get('estado');
    if (estCol) {
      whereParts.push(`LOWER(LTRIM(RTRIM(CAST(${escBracket(estCol.actualName)} AS NVARCHAR(100))))) = @estado`);
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (tipoSolicitud && tipoSolicitud !== 'TODOS') {
    const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');
    if (tipoCol) {
      whereParts.push(
        `LOWER(LTRIM(RTRIM(COALESCE(CAST(${escBracket(tipoCol.actualName)} AS NVARCHAR(100)), '-')))) = @tipoSolicitud`
      );
    } else {
      whereParts.push('1 = 0');
    }
  }

  if (startDate && endDate) {
    const dateCol = schema.primaryDateCol
      ? tblSchema.actualColByLower.get(schema.primaryDateCol.toLowerCase())
      : null;
    if (dateCol) {
      whereParts.push(
        `${escBracket(dateCol.actualName)} >= @startDt AND ${escBracket(dateCol.actualName)} < DATEADD(DAY, 1, @endDt)`
      );
    }
  }

  if (q) {
    const prioritySearchCols = [
      'id',
      'usuario_id',
      'contexto',
      'asesor_nombre',
      'estado',
      'tipo_solicitud',
      'grupo_id',
      'message_id',
    ];
    const searchExprs: string[] = [];
    for (const colKey of prioritySearchCols) {
      const actual = tblSchema.actualColByLower.get(colKey);
      if (actual) {
        searchExprs.push(`CAST(${escBracket(actual.actualName)} AS NVARCHAR(MAX)) LIKE @search`);
      }
    }
    if (searchExprs.length === 0) {
      for (const actual of Array.from(tblSchema.actualColByLower.values()).slice(0, 6)) {
        searchExprs.push(`CAST(${escBracket(actual.actualName)} AS NVARCHAR(MAX)) LIKE @search`);
      }
    }
    if (searchExprs.length > 0) {
      whereParts.push(`(${searchExprs.join(' OR ')})`);
    }
  }

  const selectCols: string[] = [`CAST('${table}' AS NVARCHAR(30)) AS [ORIGEN_TABLA]`];

  for (const uCol of schema.unifiedColumns) {
    const actual = tblSchema.actualColByLower.get(uCol.name.toLowerCase());
    if (actual) {
      selectCols.push(
        `TRY_CAST(${escBracket(actual.actualName)} AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`
      );
    } else {
      selectCols.push(`CAST(NULL AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
    }
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';

  const branchDateActual = schema.primaryDateCol
    ? tblSchema.actualColByLower.get(schema.primaryDateCol.toLowerCase())
    : null;
  const branchIdActual = tblSchema.actualColByLower.get(schema.primaryIdCol.toLowerCase());

  if (topLimit && topLimit > 0 && (branchDateActual || branchIdActual)) {
    const orderCols: string[] = [];
    if (branchDateActual) orderCols.push(`${escBracket(branchDateActual.actualName)} DESC`);
    if (branchIdActual) orderCols.push(`${escBracket(branchIdActual.actualName)} DESC`);

    return `SELECT * FROM (
      SELECT TOP (${topLimit}) ${selectCols.join(', ')}
      FROM dbo.${escBracket(table)}
      ${whereSql}
      ORDER BY ${orderCols.join(', ')}
    ) AS sub_${table}`;
  }

  return `SELECT ${selectCols.join(', ')} FROM dbo.${escBracket(table)} ${whereSql}`;
}

// === SEGMENTO: RESUMEN EJECUTIVO UNIFICADO (CONTEOS RÁPIDOS + ESTADOS + TIPOS) ===
export async function getTelegramUnifiedSummary(forceRefresh = false) {
  if (!forceRefresh && summaryCache && Date.now() < summaryCache.expiresAt) {
    return summaryCache.data;
  }

  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(forceRefresh);

  const partitionCountsRes = await pool.request().query(`
    SELECT
      t.name AS tableName,
      SUM(p.row_count) AS totalRows
    FROM sys.tables t
    INNER JOIN sys.dm_db_partition_stats p ON t.object_id = p.object_id
    WHERE SCHEMA_NAME(t.schema_id) = 'dbo'
      AND t.name IN ('solicitudes3', 'solicitudes2', 'solicitudes')
      AND p.index_id IN (0, 1)
    GROUP BY t.name
  `);

  const countMap = new Map<string, number>();
  for (const r of partitionCountsRes.recordset || []) {
    countMap.set(String(r.tableName).toLowerCase(), Number(r.totalRows || 0));
  }

  const tablesMeta = TELEGRAM_TABLES.map((tbl) => {
    const tblSchema = schema.schemasByTable.get(tbl);
    const colCount = tblSchema ? tblSchema.actualColByLower.size : 0;
    return {
      table: tbl,
      exists: colCount > 0,
      total: countMap.get(tbl) ?? 0,
      columnsCount: colCount,
    };
  });

  const unifiedTotal = tablesMeta.reduce((acc, t) => acc + t.total, 0);

  // Agregación ligera de estados y tipos de solicitud sobre las tablas que posean esas columnas
  const estadoBranches: string[] = [];
  const tipoBranches: string[] = [];

  for (const tbl of TELEGRAM_TABLES) {
    const tblSchema = schema.schemasByTable.get(tbl)!;
    const estCol = tblSchema.actualColByLower.get('estado');
    if (estCol) {
      estadoBranches.push(
        `SELECT LOWER(LTRIM(RTRIM(COALESCE(CAST(${escBracket(estCol.actualName)} AS NVARCHAR(100)), 'sin_estado')))) AS label FROM dbo.${escBracket(tbl)}`
      );
    }
    const tipoCol = tblSchema.actualColByLower.get('tipo_solicitud');
    if (tipoCol) {
      tipoBranches.push(
        `SELECT LOWER(LTRIM(RTRIM(COALESCE(NULLIF(CAST(${escBracket(tipoCol.actualName)} AS NVARCHAR(100)), ''), '-')))) AS label FROM dbo.${escBracket(tbl)}`
      );
    }
  }

  const [estadosRes, tiposRes] = await Promise.all([
    estadoBranches.length > 0
      ? pool.request().query(`
          SELECT TOP 10 label, COUNT(*) AS total
          FROM (${estadoBranches.join(' UNION ALL ')}) AS e
          GROUP BY label
          ORDER BY total DESC
        `)
      : Promise.resolve({ recordset: [] }),
    tipoBranches.length > 0
      ? pool.request().query(`
          SELECT TOP 10 label, COUNT(*) AS total
          FROM (${tipoBranches.join(' UNION ALL ')}) AS tp
          GROUP BY label
          ORDER BY total DESC
        `)
      : Promise.resolve({ recordset: [] }),
  ]);

  const payload = {
    ok: true,
    server: process.env.TELEGRAM_SQL_SERVER || 'telegram-server-insta.database.windows.net',
    database: process.env.TELEGRAM_SQL_DATABASE || 'telegram-bot-db_Copiar',
    unifiedTotal,
    unifiedColumns: [
      { name: 'ORIGEN_TABLA', dataType: 'nvarchar' },
      ...schema.unifiedColumns.map((c) => ({ name: c.name, dataType: c.displayType })),
    ],
    tables: tablesMeta,
    byEstado: (estadosRes.recordset || []).map((r: any) => ({
      label: String(r.label || 'sin_estado'),
      total: Number(r.total || 0),
    })),
    byTipoSolicitud: (tiposRes.recordset || []).map((r: any) => ({
      label: String(r.label || '-'),
      total: Number(r.total || 0),
    })),
  };

  summaryCache = {
    expiresAt: Date.now() + 2 * 60 * 1000,
    data: payload,
  };

  return payload;
}

// === SEGMENTO: CONSULTA PAGINADA UNIFICADA CON PUSHDOWN TOP(N) ===
export async function queryTelegramUnifiedRows(params: {
  origen: TelegramOriginFilter;
  page: number;
  pageSize: number;
  q: string;
  estado: string;
  tipoSolicitud: string;
  startDate: string;
  endDate: string;
}) {
  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(false);

  const page = Math.max(1, params.page);
  const pageSize = Math.min(100, Math.max(10, params.pageSize));
  const offset = (page - 1) * pageSize;

  const activeTables: TelegramTableName[] =
    params.origen !== 'ALL' && isAllowedTelegramTable(params.origen)
      ? [params.origen]
      : [...TELEGRAM_TABLES].filter(
          (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
        );

  const allHavePrimaryDate =
    Boolean(schema.primaryDateCol) &&
    activeTables.every((t) =>
      schema.schemasByTable.get(t)?.actualColByLower.has(schema.primaryDateCol!.toLowerCase())
    );

  const canUseTopPushdown =
    offset + pageSize <= 5000 && (allHavePrimaryDate || activeTables.length === 1);
  const branchTopLimit = canUseTopPushdown ? offset + pageSize : null;

  const countBranches = activeTables.map((table) =>
    buildTableBranchSql({
      table,
      schema,
      topLimit: null,
      q: params.q,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
      startDate: params.startDate,
      endDate: params.endDate,
    })
  );

  const dataBranches = activeTables.map((table) =>
    buildTableBranchSql({
      table,
      schema,
      topLimit: branchTopLimit,
      q: params.q,
      estado: params.estado,
      tipoSolicitud: params.tipoSolicitud,
      startDate: params.startDate,
      endDate: params.endDate,
    })
  );

  const bindInputs = (req: sql.Request) => {
    if (params.q) req.input('search', sql.NVarChar(255), `%${params.q}%`);
    if (params.estado && params.estado !== 'TODOS') {
      req.input('estado', sql.NVarChar(100), params.estado.toLowerCase());
    }
    if (params.tipoSolicitud && params.tipoSolicitud !== 'TODOS') {
      req.input('tipoSolicitud', sql.NVarChar(100), params.tipoSolicitud.toLowerCase());
    }
    if (params.startDate && params.endDate) {
      req.input('startDt', sql.Date, params.startDate);
      req.input('endDt', sql.Date, params.endDate);
    }
    return req;
  };

  const hasAnyFilter =
    Boolean(params.q) ||
    (Boolean(params.estado) && params.estado !== 'TODOS') ||
    (Boolean(params.tipoSolicitud) && params.tipoSolicitud !== 'TODOS') ||
    Boolean(params.startDate && params.endDate);

  const outerOrderCols: string[] = [];
  if (schema.primaryDateCol) outerOrderCols.push(`${escBracket(schema.primaryDateCol)} DESC`);
  outerOrderCols.push(`${escBracket(schema.primaryIdCol)} DESC`);

  const rowsReq = bindInputs(pool.request());
  rowsReq.input('offset', sql.Int, offset);
  rowsReq.input('pageSize', sql.Int, pageSize);

  // Si no hay filtros, reutilizar el conteo instantáneo de particiones sin escanear 529k filas
  const totalPromise = !hasAnyFilter
    ? getTelegramUnifiedSummary(false).then((sum) => {
        if (params.origen === 'ALL') return Number(sum.unifiedTotal || 0);
        const found = (sum.tables || []).find((t: any) => t.table === params.origen);
        return Number(found?.total || 0);
      })
    : bindInputs(pool.request())
        .query(`SELECT COUNT(*) AS total FROM (${countBranches.join(' UNION ALL ')}) AS cnt_u`)
        .then((r) => Number(r.recordset?.[0]?.total || 0));

  const [total, rowsRes] = await Promise.all([
    totalPromise,
    rowsReq.query(`
      WITH unified AS (
        ${dataBranches.join('\nUNION ALL\n')}
      )
      SELECT *
      FROM unified
      ORDER BY ${outerOrderCols.join(', ')}
      OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
    `),
  ]);

  return {
    ok: true,
    origen: params.origen,
    columns: [
      { name: 'ORIGEN_TABLA', dataType: 'nvarchar' },
      ...schema.unifiedColumns.map((c) => ({ name: c.name, dataType: c.displayType })),
    ],
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    rows: rowsRes.recordset || [],
  };
}

// === SEGMENTO: HISTORIAL DE SOLICITUDES TELEGRAM ASOCIADAS A UN ORDEN_ID ===
export async function queryTelegramRequestsByOrderId(ordenId: number) {
  const pool = await getTelegramSqlPool();
  const schema = await getUnifiedTelegramSchema(false);
  const needle = String(ordenId);

  const activeTables = TELEGRAM_TABLES.filter(
    (t) => (schema.schemasByTable.get(t)?.actualColByLower.size || 0) > 0
  );

  const branches: string[] = [];

  for (const table of activeTables) {
    const tblSchema = schema.schemasByTable.get(table)!;
    const ctxCol = tblSchema.actualColByLower.get('contexto');
    if (!ctxCol) continue;

    const selectCols: string[] = [`CAST('${table}' AS NVARCHAR(30)) AS [ORIGEN_TABLA]`];
    for (const uCol of schema.unifiedColumns) {
      const actual = tblSchema.actualColByLower.get(uCol.name.toLowerCase());
      if (actual) {
        selectCols.push(
          `TRY_CAST(${escBracket(actual.actualName)} AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`
        );
      } else {
        selectCols.push(`CAST(NULL AS ${uCol.sqlCastType}) AS ${escBracket(uCol.name)}`);
      }
    }

    const branchDate = schema.primaryDateCol
      ? tblSchema.actualColByLower.get(schema.primaryDateCol.toLowerCase())
      : null;
    const branchId = tblSchema.actualColByLower.get(schema.primaryIdCol.toLowerCase());
    const orderCols: string[] = [];
    if (branchDate) orderCols.push(`${escBracket(branchDate.actualName)} DESC`);
    if (branchId) orderCols.push(`${escBracket(branchId.actualName)} DESC`);

    branches.push(`SELECT * FROM (
      SELECT TOP (25) ${selectCols.join(', ')}
      FROM dbo.${escBracket(table)}
      WHERE CHARINDEX(@needle, CAST(${escBracket(ctxCol.actualName)} AS NVARCHAR(MAX))) > 0
      ${orderCols.length > 0 ? `ORDER BY ${orderCols.join(', ')}` : ''}
    ) AS sub_ord_${table}`);
  }

  if (branches.length === 0) {
    return { ok: true, ordenId, rows: [] };
  }

  const outerOrder: string[] = [];
  if (schema.primaryDateCol) outerOrder.push(`${escBracket(schema.primaryDateCol)} DESC`);
  outerOrder.push(`${escBracket(schema.primaryIdCol)} DESC`);

  const req = pool.request();
  req.input('needle', sql.NVarChar(32), needle);

  const res = await req.query(`
    SELECT TOP (40) *
    FROM (${branches.join('\nUNION ALL\n')}) AS u_ord
    ORDER BY ${outerOrder.join(', ')}
  `);

  const exactRows = (res.recordset || []).filter((r: any) => {
    const rawCtx = String(r.CONTEXTO ?? r.contexto ?? '');
    if (!rawCtx.includes(needle)) return false;
    try {
      const parsed = JSON.parse(rawCtx);
      const idVal = String(
        parsed?.orden_id ?? parsed?.ordenId ?? parsed?.OrdenId ?? parsed?.orden ?? ''
      ).trim();
      return idVal === needle;
    } catch {
      return true;
    }
  });

  return {
    ok: true,
    ordenId,
    rows: exactRows,
  };
}