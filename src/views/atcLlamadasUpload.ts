import { ApiError, apiFetch } from '../config/api';

const BATCH_SIZE = 1000;
const MAX_BATCH_BYTES = 24 * 1024 * 1024;
const INTER_BATCH_DELAY_MS = 400;
const MAX_RATE_LIMIT_RETRIES = 5;

interface AtcImportStats {
  matchedInWindow?: number;
  unmatched?: number;
}

interface AtcImportResponse {
  processed: number;
  syncStats?: AtcImportStats | null;
}

function serializedBatchSize(rows: unknown[]): number {
  return new TextEncoder().encode(JSON.stringify({ rows, isLastBatch: false })).byteLength;
}

function createBatch<T>(rows: readonly T[], offset: number): T[] {
  let chunk = rows.slice(offset, offset + BATCH_SIZE);

  while (chunk.length > 1 && serializedBatchSize(chunk) > MAX_BATCH_BYTES) {
    chunk = chunk.slice(0, Math.ceil(chunk.length / 2));
  }

  if (serializedBatchSize(chunk) > MAX_BATCH_BYTES) {
    throw new Error('Una fila excede el tamaño máximo permitido para la carga.');
  }

  return chunk;
}

async function postBatch(body: string): Promise<AtcImportResponse> {
  let retries = 0;

  while (true) {
    try {
      return await apiFetch<AtcImportResponse>('/api/atc-llamadas/import', {
        method: 'POST',
        body,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 429 || retries >= MAX_RATE_LIMIT_RETRIES) {
        throw error;
      }

      const delayMs = Math.min(2000 * 2 ** retries, 5000);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      retries += 1;
    }
  }
}

export async function uploadAtcLlamadasBatches<T>(
  rows: readonly T[],
  onProgress: (progress: number) => void
): Promise<{ totalInserted: number; finalStats: AtcImportStats | null }> {
  let offset = 0;
  let totalInserted = 0;
  let finalStats: AtcImportStats | null = null;

  while (offset < rows.length) {
    const chunk = createBatch(rows, offset);
    const isLastBatch = offset + chunk.length >= rows.length;
    const body = JSON.stringify({ rows: chunk, isLastBatch });
    const response = await postBatch(body);

    totalInserted += Number(response?.processed || 0);
    if (response?.syncStats) finalStats = response.syncStats;

    offset += chunk.length;
    onProgress(Math.min(100, Math.round((offset / rows.length) * 100)));

    if (!isLastBatch) {
      await new Promise((resolve) => setTimeout(resolve, INTER_BATCH_DELAY_MS));
    }
  }

  return { totalInserted, finalStats };
}
