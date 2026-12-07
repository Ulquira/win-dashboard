import { Router, Request, Response } from 'express';
import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { requireAuth } from '../auth/middleware';

const router = Router();

// === SEGMENTO: LISTA BLANCA DE TABLAS PERMITIDAS (PREVENCIÓN SQL INJECTION) ===
const ALLOWED_TABLES = ['solicitudes3', 'solicitudes2', 'solicitudes'] as const;
type AllowedTable = (typeof ALLOWED_TABLES)[number];

function isAllowedTable(raw: string): raw is AllowedTable {
  return (ALLOWED_TABLES as readonly string[]).includes(raw);
}

// === SEGMENTO: RESUMEN DE CONEXIÓN, ESQUEMA Y CONTEO DE LAS 3 TABLAS ===
router.get('/telegram-solicitudes/summary', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  try {
    const pool = await getTelegramSqlPool();

    const tablesMeta = await Promise.all(
      ALLOWED_TABLES.map(async (tableName) => {
        try {
          const [countRes, colsRes] = await Promise.all([
            pool.request().query(`SELECT COUNT(*) AS total FROM dbo.[${tableName}]`),
            pool
              .request()
              .input('tbl', sql.VarChar(64), tableName)
              .query(`
                SELECT
                  COLUMN_NAME AS name,
                  DATA_TYPE AS dataType,
                  IS_NULLABLE AS nullable
                FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_NAME = @tbl
                ORDER BY ORDINAL_POSITION ASC
              `),
          ]);

          return {
            table: tableName,
            exists: true,
            total: Number(countRes.recordset?.[0]?.total || 0),
            columns: colsRes.recordset || [],
            error: null,
          };
        } catch (tblErr: any) {
          return {
            table: tableName,
            exists: false,
            total: 0,
            columns: [],
            error: tblErr.message,
          };
        }
      })
    );

    return res.json({
      ok: true,
      server: process.env.TELEGRAM_SQL_SERVER,
      database: process.env.TELEGRAM_SQL_DATABASE,
      tables: tablesMeta,
    });
  } catch (err: any) {
    console.error('❌ Error conectando a Azure SQL Server Telegram:', err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

// === SEGMENTO: LECTURA PAGINADA Y BÚSQUEDA DINÁMICA POR TABLA ===
router.get('/telegram-solicitudes/:table', async (req: Request, res: Response) => {
  const user = requireAuth(req, res);
  if (!user) return;

  const tableParam = String(req.params.table || '').trim().toLowerCase();
  if (!isAllowedTable(tableParam)) {
    return res.status(400).json({
      ok: false,
      error: `Tabla no permitida. Usa: ${ALLOWED_TABLES.join(', ')}`,
    });
  }

  try {
    const pool = await getTelegramSqlPool();
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(req.query.pageSize) || 50));
    const offset = (page - 1) * pageSize;
    const q = String(req.query.q || '').trim();

    const colsRes = await pool
      .request()
      .input('tbl', sql.VarChar(64), tableParam)
      .query(`
        SELECT COLUMN_NAME AS name, DATA_TYPE AS dataType
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = @tbl
        ORDER BY ORDINAL_POSITION ASC
      `);

    const columns: { name: string; dataType: string }[] = colsRes.recordset || [];
    if (columns.length === 0) {
      return res.status(404).json({
        ok: false,
        error: `La tabla dbo.${tableParam} no existe o no tiene columnas visibles.`,
      });
    }

    const orderCol = columns[0].name.replace(/\]/g, ']]');
    const requestCount = pool.request();
    const requestRows = pool.request();

    let whereSql = '';
    if (q) {
      const searchableCols = columns.slice(0, 12).map((c) => {
        const safeCol = c.name.replace(/\]/g, ']]');
        return `CAST([${safeCol}] AS NVARCHAR(MAX)) LIKE @search`;
      });
      whereSql = `WHERE (${searchableCols.join(' OR ')})`;
      requestCount.input('search', sql.NVarChar(255), `%${q}%`);
      requestRows.input('search', sql.NVarChar(255), `%${q}%`);
    }

    requestRows.input('offset', sql.Int, offset);
    requestRows.input('pageSize', sql.Int, pageSize);

    const [countRes, rowsRes] = await Promise.all([
      requestCount.query(`SELECT COUNT(*) AS total FROM dbo.[${tableParam}] ${whereSql}`),
      requestRows.query(`
        SELECT *
        FROM dbo.[${tableParam}]
        ${whereSql}
        ORDER BY [${orderCol}] DESC
        OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY
      `),
    ]);

    const total = Number(countRes.recordset?.[0]?.total || 0);

    return res.json({
      ok: true,
      table: tableParam,
      columns,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      rows: rowsRes.recordset || [],
    });
  } catch (err: any) {
    console.error(`❌ Error consultando dbo.${tableParam}:`, err.message);
    return res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;