const STATIC_WEB_APP_ORIGIN = 'https://polite-island-018b43b0f.5.azurestaticapps.net';
const LOCAL_ORIGINS = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export function getAllowedOrigins(
  configuredOrigins: string | undefined,
  nodeEnv: string
): string[] {
  const configured = (configuredOrigins || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (configured.length > 0) return [...new Set(configured)];
  if (nodeEnv === 'production') return [STATIC_WEB_APP_ORIGIN];
  return LOCAL_ORIGINS;
}
