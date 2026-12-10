import { beforeAll, describe, expect, it } from 'vitest';

let signAuthToken: typeof import('./jwt').signAuthToken;
let verifyAuthToken: typeof import('./jwt').verifyAuthToken;

beforeAll(async () => {
  process.env.DB_HOST = 'localhost';
  process.env.DB_USER = 'test';
  process.env.DB_PASSWORD = 'test';
  process.env.DB_NAME = 'test';
  process.env.JWT_SECRET = 'test-secret-with-at-least-32-characters';

  const jwtModule = await import('./jwt');
  signAuthToken = jwtModule.signAuthToken;
  verifyAuthToken = jwtModule.verifyAuthToken;
});

describe('JWT authentication', () => {
  it('accepts a signed HS256 token', () => {
    const token = signAuthToken({ id: 1, documento: '12345678' });

    expect(verifyAuthToken(token)).toMatchObject({
      id: 1,
      documento: '12345678',
    });
  });

  it('rejects legacy two-segment tokens', () => {
    const payload = Buffer.from(
      JSON.stringify({ id: 1, documento: '12345678', exp: Date.now() + 60_000 })
    ).toString('base64url');

    expect(verifyAuthToken(`${payload}.legacy-signature`)).toBeNull();
  });
});
