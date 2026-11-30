import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiFetch } from '../config/api';
import { uploadAtcLlamadasBatches } from './atcLlamadasUpload';

vi.mock('../config/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../config/api')>();
  return { ...actual, apiFetch: vi.fn() };
});

const mockedApiFetch = vi.mocked(apiFetch);

describe('uploadAtcLlamadasBatches', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockedApiFetch.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('retries the same batch after 429 and marks only the final batch for materialization', async () => {
    const requestBodies: Array<{ rows: unknown[]; isLastBatch: boolean }> = [];
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    let attempts = 0;
    mockedApiFetch.mockImplementation(async (_endpoint, options) => {
      requestBodies.push(JSON.parse(String(options?.body)));
      if (attempts++ === 0) {
        throw new ApiError(429, 'Rate limit exceeded.');
      }
      const body = requestBodies[requestBodies.length - 1];
      return { processed: body.rows.length } as never;
    });

    const upload = uploadAtcLlamadasBatches(Array.from({ length: 1001 }, (_, id) => ({ id })), vi.fn());
    await vi.runAllTimersAsync();
    const result = await upload;

    expect(mockedApiFetch).toHaveBeenCalledTimes(3);
    expect(requestBodies[0]).toEqual(requestBodies[1]);
    expect(requestBodies[0].rows).toHaveLength(1000);
    expect(requestBodies[0].isLastBatch).toBe(false);
    expect(requestBodies[2].isLastBatch).toBe(true);
    expect(result.totalInserted).toBe(1001);
    expect(timeoutSpy).toHaveBeenCalledWith(expect.any(Function), 400);
  });

  it('does not retry errors other than 429', async () => {
    mockedApiFetch.mockRejectedValue(new ApiError(500, 'Server error.'));

    await expect(uploadAtcLlamadasBatches([{ id: 1 }], vi.fn())).rejects.toThrow('Server error.');
    expect(mockedApiFetch).toHaveBeenCalledTimes(1);
  });

  it('stops retrying after five 429 responses', async () => {
    mockedApiFetch.mockRejectedValue(new ApiError(429, 'Rate limit exceeded.'));

    const upload = uploadAtcLlamadasBatches([{ id: 1 }], vi.fn());
    const result = expect(upload).rejects.toThrow('Rate limit exceeded.');
    await vi.runAllTimersAsync();
    await result;

    expect(mockedApiFetch).toHaveBeenCalledTimes(6);
  });

  it('splits batches to stay below the payload size ceiling', async () => {
    const requestBodies: Array<{ rows: string[] }> = [];
    mockedApiFetch.mockImplementation(async (_endpoint, options) => {
      const body = JSON.parse(String(options?.body));
      requestBodies.push(body);
      return { processed: body.rows.length } as never;
    });

    const upload = uploadAtcLlamadasBatches(
      Array.from({ length: 500 }, () => 'x'.repeat(51_000)),
      vi.fn()
    );
    await vi.runAllTimersAsync();
    await upload;

    expect(requestBodies.length).toBeGreaterThan(1);
    expect(
      requestBodies.every(
        (body) =>
          new TextEncoder().encode(JSON.stringify(body)).byteLength <= 24 * 1024 * 1024
      )
    ).toBe(true);
  });
});
