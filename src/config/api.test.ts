import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from './api';

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('preserves the HTTP status and response message on API errors', async () => {
    vi.stubGlobal('localStorage', { getItem: vi.fn(() => null) });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        json: vi.fn().mockResolvedValue({ error: 'Rate limit exceeded.' }),
      })
    );

    await expect(apiFetch('/api/atc-llamadas/import')).rejects.toMatchObject({
      name: 'Error',
      status: 429,
      message: 'Rate limit exceeded.',
    });
  });
});
