import sql from 'mssql';

// === SEGMENTO: CONFIGURACIÓN Y POOL DE CONEXIÓN AZURE SQL SERVER (TELEGRAM) ===
const telegramSqlConfig: sql.config = {
  server: (process.env.TELEGRAM_SQL_SERVER || '').trim(),
  database: (process.env.TELEGRAM_SQL_DATABASE || '').trim(),
  user: (process.env.TELEGRAM_SQL_USER || '').trim(),
  password: (process.env.TELEGRAM_SQL_PASSWORD || '').trim(),
  port: Number(process.env.TELEGRAM_SQL_PORT || 1433),
  options: {
    encrypt: true,
    trustServerCertificate: false,
    enableArithAbort: true,
  },
  pool: {
    max: 10,
    min: 0,
    idleTimeoutMillis: 30000,
  },
  connectionTimeout: 15000,
  requestTimeout: 30000,
};

let telegramPoolPromise: Promise<sql.ConnectionPool> | null = null;

export async function getTelegramSqlPool(): Promise<sql.ConnectionPool> {
  if (!telegramSqlConfig.server || !telegramSqlConfig.database) {
    throw new Error('Faltan variables TELEGRAM_SQL_SERVER / TELEGRAM_SQL_DATABASE en .env');
  }

  if (!telegramPoolPromise) {
    const pool = new sql.ConnectionPool(telegramSqlConfig);
    telegramPoolPromise = pool.connect().catch((err) => {
      telegramPoolPromise = null;
      throw err;
    });
  }

  return telegramPoolPromise;
}

export async function closeTelegramSqlPool(): Promise<void> {
  if (telegramPoolPromise) {
    try {
      const pool = await telegramPoolPromise;
      await pool.close();
    } catch {
      // Ignorar errores al cerrar pool secundario
    } finally {
      telegramPoolPromise = null;
    }
  }
}