import rateLimit, { ipKeyGenerator } from 'express-rate-limit';

/**
 * Normaliza request.ip detrás de Azure App Service / proxies que incluyen ":puerto"
 * en X-Forwarded-For (ej. "45.5.68.228:34605" o "[2001:db8::1]:34605").
 */
export function normalizeClientIp(rawIp?: string): string {
  const value = String(rawIp || '').trim();
  if (!value) return '127.0.0.1';

  const bracketMatch = value.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketMatch) {
    return bracketMatch[1];
  }

  const ipv4WithPort = value.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4WithPort) {
    return ipv4WithPort[1];
  }

  return value;
}

export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // Máx 10 intentos fallidos por IP cada 15 min
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(normalizeClientIp(req.ip)),
  message: {
    ok: false,
    error: 'Demasiados intentos de inicio de sesión. Intenta nuevamente en 15 minutos.',
  },
});

export const apiLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minuto
  max: 180, // 180 peticiones por minuto por IP
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(normalizeClientIp(req.ip)),
  message: {
    ok: false,
    error: 'Límite de peticiones excedido. Por favor espera unos segundos.',
  },
});
