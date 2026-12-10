import { describe, expect, it } from 'vitest';
import { normalizeClientIp } from './rateLimit';

describe('normalizeClientIp', () => {
  it('strips source port from Azure App Service IPv4 X-Forwarded-For values', () => {
    expect(normalizeClientIp('45.5.68.228:34605')).toBe('45.5.68.228');
  });

  it('preserves standard IPv4 and IPv6 addresses', () => {
    expect(normalizeClientIp('190.236.12.4')).toBe('190.236.12.4');
    expect(normalizeClientIp('2001:db8::1')).toBe('2001:db8::1');
  });

  it('unwraps bracketed IPv6 addresses with port', () => {
    expect(normalizeClientIp('[2001:db8::1]:47075')).toBe('2001:db8::1');
  });

  it('falls back safely when undefined or empty', () => {
    expect(normalizeClientIp('')).toBe('127.0.0.1');
    expect(normalizeClientIp(undefined)).toBe('127.0.0.1');
  });
});
