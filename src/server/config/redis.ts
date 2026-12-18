import { Redis } from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

// === SEGMENTO: CLIENTE AZURE CACHE FOR REDIS (L2 NO BLOQUEANTE) ===
let redisClient: Redis | null = null;
let lastWarnAt = 0;

export function getRedisClient(): Redis | null {
  if (process.env.VITEST || process.env.NODE_ENV === 'test') {
    return null;
  }

  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisClient && redisUrl) {
    redisClient = new Redis(redisUrl, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      enableOfflineQueue: false,
      connectTimeout: 4000,
      tls: redisUrl.startsWith('rediss://') ? { rejectUnauthorized: false } : undefined,
      retryStrategy(times) {
        return Math.min(times * 1000, 15000);
      },
    });

    redisClient.on('connect', () => console.log('🚀 Conectado a Azure Cache for Redis'));
    redisClient.on('error', (err) => {
      const now = Date.now();
      if (now - lastWarnAt > 60000) {
        lastWarnAt = now;
        console.warn('⚠️ Aviso Redis (usando fallback L1 RAM):', err.message);
      }
    });
  }
  return redisClient;
}

export function isRedisReady(): boolean {
  return redisClient?.status === 'ready';
}

export async function quitRedis(): Promise<void> {
  if (redisClient) {
    try {
      await redisClient.quit();
    } catch {
      // Ignorar errores al cerrar
    }
    redisClient = null;
  }
}