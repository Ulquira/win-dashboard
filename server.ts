import express from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'path';
import { fileURLToPath } from 'url';

import { env } from './src/server/config/env';
import { getAllowedOrigins } from './src/server/config/cors';
import { endPool } from './src/server/config/db';
import { quitRedis } from './src/server/config/redis';
import { errorHandler } from './src/server/middleware/errorHandler';
import { apiLimiter } from './src/server/middleware/rateLimit';
import { ensureRbacTables } from './src/server/routes/auth';
import { loadTipoServicioCacheIfNeeded } from './src/server/services/matFunnel.sync';

import authRoutes from './src/server/routes/auth';
import dashboardRoutes from './src/server/routes/dashboard';
import ordersRoutes from './src/server/routes/orders';
import trackingRoutes from './src/server/routes/tracking';
import operationsRoutes from './src/server/routes/operations';
import csatRoutes from './src/server/routes/csat';
import efficiencyRoutes from './src/server/routes/efficiency';
import filtersRoutes from './src/server/routes/filters';
import liveChatRoutes from './src/server/routes/liveChat';
import mobileFieldRoutes from './src/server/routes/mobileField';
import telegramSolicitudesRoutes from './src/server/routes/telegramSolicitudes';
import cohortsRoutes from './src/server/routes/cohorts';
import atcLlamadasRoutes from './src/server/routes/atcLlamadas';
import {
  runTelegramHomologacionSeed,
  type TelegramHomologacionSeedResult,
} from './src/server/scripts/seedTelegramHomologacion';

// === SEGMENTO: EJECUCIÓN AUTOMÁTICA DE SEED DE HOMOLOGACIÓN TELEGRAM AL ARRANCAR ===
// === ARRANQUE SEGURO DE SEED DE HOMOLOGACIÓN TELEGRAM (NO BLOQUEANTE) ===
void (async () => {
  try {
    const res: TelegramHomologacionSeedResult = await runTelegramHomologacionSeed();
    console.log(
      `✅ Homologación Telegram lista (${res.totalInTable} registros en SQL Server)`
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('⚠️ Aviso seed homologación Telegram al inicio (no crítico):', msg);
  }
})();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);

// Middlewares globales
const allowedOrigins = getAllowedOrigins(env.CORS_ORIGINS, env.NODE_ENV);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
  })
);
app.use(compression());
app.use(express.json({ limit: '25mb' }));
app.use('/api', mobileFieldRoutes);

// Rate limiters
app.use('/api', apiLimiter);

// Healthcheck público para Azure App Service Load Balancer
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'UP', timestamp: new Date().toISOString() });
});

// Montar rutas en ambos prefijos (/api/auth y /api) para evitar 404 por doble prefijo
app.use('/api/auth', authRoutes);
app.use('/api', authRoutes);
app.use('/api', dashboardRoutes);
app.use('/api', ordersRoutes);
app.use('/api', trackingRoutes);
app.use('/api', operationsRoutes);
app.use('/api', csatRoutes);
app.use('/api', efficiencyRoutes);
app.use('/api', filtersRoutes);
app.use('/api', liveChatRoutes);
app.use('/api', cohortsRoutes);
app.use('/api', ordersRoutes);
app.use('/api', mobileFieldRoutes);
app.use('/api', atcLlamadasRoutes);
app.use('/api', telegramSolicitudesRoutes);

// Middleware global de manejo de errores
app.use(errorHandler);

// Servir archivos estáticos del Frontend compilado (dist) en producción
const distPath = path.join(__dirname, 'dist');
app.use(
  '/assets',
  express.static(path.join(distPath, 'assets'), {
    maxAge: '1y',
    immutable: true,
  })
);
app.use(express.static(distPath, { maxAge: 0 }));

app.get(/(.*)/, (req, res, next) => {
  if (req.path.startsWith('/api/')) return next();
  res.sendFile(path.join(distPath, 'index.html'), (err) => {
    if (err) next();
  });
});

const PORT = Number(process.env.PORT || process.env.WEBSITES_PORT || 8080);
const serverInstance = app.listen(PORT, async () => {
  console.log(`✅ Servidor WIN en RUTA activo en puerto ${PORT}`);
  try {
    await ensureRbacTables();
    await loadTipoServicioCacheIfNeeded();
    console.log('✅ Tablas RBAC y catálogo de servicios verificados');
  } catch (err: any) {
    console.warn('⚠️ Aviso verificando tablas RBAC:', err.message);
  }
});

async function gracefulShutdown(signal: string) {
  console.log(`🛑 Recibida señal ${signal}. Cerrando conexiones de forma segura...`);
  serverInstance.close();
  try {
    await quitRedis();
    await endPool();
  } catch {
    // Ignorar errores al cerrar
  }
  process.exit(0);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));