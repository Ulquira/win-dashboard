import jwt from 'jsonwebtoken';
import { env } from '../config/env';

const BCRYPT_ROUNDS = 10;

export { BCRYPT_ROUNDS };

/**
 * JWT Estándar con HMAC HS256.
 * JWT_SECRET es obligatorio (validado por env.ts). Sin fallbacks hardcodeados.
 */
export function signAuthToken(payload: Record<string, any>): string {
  const { exp: _exp, iat: _iat, ...cleanPayload } = payload;
  return jwt.sign(cleanPayload, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '12h',
  });
}

export function verifyAuthToken(token?: string): Record<string, any> | null {
  if (!token) return null;
  try {
    return jwt.verify(token, env.JWT_SECRET) as Record<string, any>;
  } catch {
    return null;
  }
}
