import { describe, expect, it } from 'vitest';
import { getAllowedOrigins } from './cors';

describe('getAllowedOrigins', () => {
  it('uses configured origins in production', () => {
    expect(
      getAllowedOrigins(
        'https://app.example.com, https://app.example.com, https://admin.example.com',
        'production'
      )
    ).toEqual(['https://app.example.com', 'https://admin.example.com']);
  });

  it('defaults to the deployed Static Web App in production', () => {
    expect(getAllowedOrigins(undefined, 'production')).toEqual([
      'https://polite-island-018b43b0f.5.azurestaticapps.net',
    ]);
  });

  it('allows only local Vite origins outside production', () => {
    expect(getAllowedOrigins(undefined, 'development')).toEqual([
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ]);
  });
});
