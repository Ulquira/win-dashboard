import NodeCache from 'node-cache';
import { getRedisClient, isRedisReady } from './redis';

// === SEGMENTO: CACHÉ L1 EN RAM SIN CLONACIÓN PROFUNDA (CERO BLOQUEO EVENT LOOP) ===
export const queryCache = new NodeCache({
  stdTTL: 300,
  checkperiod: 120,
  useClones: false,
});

export const swrMemoryCache = new NodeCache({
  stdTTL: 1800,
  checkperiod: 180,
  useClones: false,
});

export const inFlightRequests = new Map<string, Promise<any>>();

export interface SwrEntry<T = any> {
  data: T;
  freshUntil: number;
  staleUntil?: number;
}

const MAX_SWR_KEYS = 250;
const MAX_REDIS_PAYLOAD_CHARS = 1_800_000;
let cacheEpoch = 1;

// Inicializar conexión Redis en segundo plano si REDIS_URL está configurada
getRedisClient();

function buildRedisKey(key: string, epoch = cacheEpoch): string {
  return `win:swr:v${epoch}:${key}`;
}

function ensureSwrCapacity(incomingKey: string): void {
  if (swrMemoryCache.has(incomingKey)) return;
  const keys = swrMemoryCache.keys();
  if (keys.length < MAX_SWR_KEYS) return;
  const toEvict = keys.slice(0, Math.max(1, keys.length - MAX_SWR_KEYS + 15));
  if (toEvict.length > 0) {
    swrMemoryCache.del(toEvict);
  }
}

// === SEGMENTO: RESPALDO L2 ASÍNCRONO EN AZURE CACHE FOR REDIS ===
async function writeL2Redis(key: string, entry: SwrEntry, staleTtlSeconds: number): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisReady()) return;
  try {
    const serialized = JSON.stringify(entry);
    if (serialized.length > MAX_REDIS_PAYLOAD_CHARS) return;
    await client.set(buildRedisKey(key), serialized, 'EX', staleTtlSeconds);
  } catch {
    // Fallback silencioso a L1 RAM
  }
}

async function readL2Redis<T = any>(key: string): Promise<SwrEntry<T> | null> {
  const client = getRedisClient();
  if (!client || !isRedisReady()) return null;
  try {
    const raw = await client.get(buildRedisKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SwrEntry<T>;
    if (!parsed || typeof parsed !== 'object' || !('data' in parsed)) return null;

    const now = Date.now();
    const remainSec = parsed.staleUntil
      ? Math.max(30, Math.ceil((parsed.staleUntil - now) / 1000))
      : 900;

    ensureSwrCapacity(key);
    swrMemoryCache.set(key, parsed, remainSec);
    return parsed;
  } catch {
    return null;
  }
}

async function purgeEpochInRedis(oldEpoch: number): Promise<void> {
  const client = getRedisClient();
  if (!client || !isRedisReady()) return;
  try {
    let cursor = '0';
    const matchPattern = `win:swr:v${oldEpoch}:*`;
    do {
      const [nextCursor, foundKeys] = await client.scan(cursor, 'MATCH', matchPattern, 'COUNT', 200);
      cursor = nextCursor;
      if (foundKeys.length > 0) {
        await client.unlink(...foundKeys);
      }
    } while (cursor !== '0');
  } catch {
    // El cambio de epoch ya aísla lecturas inmediatamente
  }
}

// === SEGMENTO: API UNIFICADA L1 + L2 Y CONTROL SINGLE-FLIGHT ===
export async function cacheGet<T = any>(key: string): Promise<T | null> {
  const now = Date.now();
  const swrHit = swrMemoryCache.get<SwrEntry<T>>(key);
  if (swrHit && now < swrHit.freshUntil) {
    return swrHit.data;
  }

  const directHit = queryCache.get<T>(key);
  if (directHit !== undefined) {
    return directHit;
  }

  const l2Hit = await readL2Redis<T>(key);
  if (l2Hit && now < l2Hit.freshUntil) {
    return l2Hit.data;
  }

  return null;
}

export function cacheSet(key: string, val: any, ttlSeconds = 300): Promise<void> {
  const now = Date.now();
  const staleTtlSeconds = Math.max(ttlSeconds * 6, 900);
  const entry: SwrEntry = {
    data: val,
    freshUntil: now + ttlSeconds * 1000,
    staleUntil: now + staleTtlSeconds * 1000,
  };

  queryCache.del(key);
  ensureSwrCapacity(key);
  swrMemoryCache.set(key, entry, staleTtlSeconds);
  void writeL2Redis(key, entry, staleTtlSeconds);
  return Promise.resolve();
}

export function swrGet<T = any>(key: string): SwrEntry<T> | undefined {
  return swrMemoryCache.get<SwrEntry<T>>(key);
}

export async function swrGetWithL2<T = any>(key: string): Promise<SwrEntry<T> | null> {
  const l1 = swrMemoryCache.get<SwrEntry<T>>(key);
  if (l1) return l1;
  return readL2Redis<T>(key);
}

export function swrSet<T = any>(key: string, data: T, ttlSeconds: number): void {
  const now = Date.now();
  const staleTtlSeconds = Math.max(ttlSeconds * 6, 900);
  const entry: SwrEntry<T> = {
    data,
    freshUntil: now + ttlSeconds * 1000,
    staleUntil: now + staleTtlSeconds * 1000,
  };

  ensureSwrCapacity(key);
  swrMemoryCache.set(key, entry, staleTtlSeconds);
  void writeL2Redis(key, entry, staleTtlSeconds);
}

export function swrDelete(key: string): void {
  swrMemoryCache.del(key);
  queryCache.del(key);
  const client = getRedisClient();
  if (client && isRedisReady()) {
    void client.unlink(buildRedisKey(key)).catch(() => {});
  }
}

export function inFlightGet(key: string): Promise<any> | undefined {
  return inFlightRequests.get(key);
}

export function inFlightSet(key: string, promise: Promise<any>): void {
  inFlightRequests.set(key, promise);
}

export function inFlightDelete(key: string): void {
  inFlightRequests.delete(key);
}

export function cacheFlushAll(): void {
  queryCache.flushAll();
  swrMemoryCache.flushAll();
  const prevEpoch = cacheEpoch;
  cacheEpoch += 1;
  void purgeEpochInRedis(prevEpoch);
}