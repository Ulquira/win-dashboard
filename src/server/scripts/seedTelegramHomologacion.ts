import sql from 'mssql';
import { getTelegramSqlPool } from '../config/sqlServerTelegram';
import { INITIAL_TELEGRAM_HOMOLOGACIONES } from '../services/telegramHomologacion.seeds';
import { normalizeHomologacionKey } from '../services/telegramHomologacion.service';

export interface TelegramHomologacionSeedResult {
  totalSeeded: number;
  totalInTable: number;
}

// === SEGMENTO: SCRIPT AUTOMÁTICO DE CREACIÓN Y CARGA INICIAL EN SQL SERVER ===
export async function runTelegramHomologacionSeed(): Promise<TelegramHomologacionSeedResult> {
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

  await pool.request().query(`
    IF NOT EXISTS (
      SELECT 1
      FROM sys.indexes
      WHERE name = 'IX_tg_homolog_nombre_corto'
        AND object_id = OBJECT_ID('dbo.telegram_homologacion_asesores')
    )
    BEGIN
      CREATE NONCLUSTERED INDEX IX_tg_homolog_nombre_corto
        ON dbo.telegram_homologacion_asesores (nombre_corto)
        INCLUDE (nombre_respondedor, nombre_clave);
    END
  `);

  const deduped = new Map<string, { resp: string; corto: string }>();
  for (const [rawResp, rawCorto] of INITIAL_TELEGRAM_HOMOLOGACIONES) {
    const resp = String(rawResp || '').trim();
    const corto = String(rawCorto || '').trim();
    const clave = normalizeHomologacionKey(resp);
    if (clave && corto) {
      deduped.set(clave, { resp, corto });
    }
  }

  const entries = Array.from(deduped.entries());
  const chunkSize = 20;

  for (let i = 0; i < entries.length; i += chunkSize) {
    const chunk = entries.slice(i, i + chunkSize);
    const req = pool.request();
    const valuesSql: string[] = [];

    chunk.forEach(([clave, item], idx: number) => {
      req.input(`r_${idx}`, sql.NVarChar(200), item.resp);
      req.input(`k_${idx}`, sql.NVarChar(200), clave);
      req.input(`c_${idx}`, sql.NVarChar(160), item.corto);
      valuesSql.push(`(@r_${idx}, @k_${idx}, @c_${idx})`);
    });

    await req.query(`
      MERGE dbo.telegram_homologacion_asesores AS target
      USING (VALUES ${valuesSql.join(', ')}) AS src (nombre_respondedor, nombre_clave, nombre_corto)
        ON target.nombre_clave = src.nombre_clave
      WHEN MATCHED THEN
        UPDATE SET
          target.nombre_respondedor = src.nombre_respondedor,
          target.nombre_corto = src.nombre_corto,
          target.updated_at = SYSUTCDATETIME()
      WHEN NOT MATCHED BY TARGET THEN
        INSERT (nombre_respondedor, nombre_clave, nombre_corto)
        VALUES (src.nombre_respondedor, src.nombre_clave, src.nombre_corto);
    `);
  }

  const countRes = await pool
    .request()
    .query(`SELECT COUNT(*) AS total FROM dbo.telegram_homologacion_asesores`);
  const totalInTable = Number(countRes.recordset?.[0]?.total || 0);

  return {
    totalSeeded: entries.length,
    totalInTable,
  };
}

const entryScript = process.argv[1]?.toLowerCase() || '';
if (entryScript.includes('seedtelegramhomologacion')) {
  runTelegramHomologacionSeed()
    .then((res: TelegramHomologacionSeedResult) => {
      console.log(
        `✅ Seed completado: ${res.totalSeeded} reglas procesadas (${res.totalInTable} en tabla).`
      );
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error('❌ Error en seed:', err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}