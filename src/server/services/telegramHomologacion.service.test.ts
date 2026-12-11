import { beforeAll, describe, expect, it } from 'vitest';

let buildResolverFromRules: typeof import('./telegramHomologacion.service').buildResolverFromRules;
let normalizeHomologacionKey: typeof import('./telegramHomologacion.service').normalizeHomologacionKey;

beforeAll(async () => {
  process.env.DB_HOST = process.env.DB_HOST || 'localhost';
  process.env.DB_USER = process.env.DB_USER || 'test';
  process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test';
  process.env.DB_NAME = process.env.DB_NAME || 'test';
  process.env.JWT_SECRET =
    process.env.JWT_SECRET || 'test-secret-with-at-least-32-characters';

  const mod = await import('./telegramHomologacion.service');
  buildResolverFromRules = mod.buildResolverFromRules;
  normalizeHomologacionKey = mod.normalizeHomologacionKey;
});

// === SEGMENTO: PRUEBAS UNITARIAS DE RESOLUCIÓN DE NOMBRE CORTO Y CARGO ===
describe('telegramHomologacion resolver', () => {
  it('resolves exact matches, handle-based variants and cargo', () => {
    const resolver = buildResolverFromRules([
      {
        id: 1,
        nombreRespondedor: 'Paola',
        nombreClave: normalizeHomologacionKey('Paola'),
        nombreCorto: 'Paola Olortegui',
        cargo: 'Asesor',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
      {
        id: 2,
        nombreRespondedor: 'Leydy Sup SGA',
        nombreClave: normalizeHomologacionKey('Leydy Sup SGA'),
        nombreCorto: 'Leydy Berpillot',
        cargo: 'Supervisor',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ]);

    expect(resolver('  paola  ')).toEqual({
      nombreCorto: 'Paola Olortegui',
      cargo: 'Asesor',
      isHomologado: true,
      matchedBy: 'exact',
    });

    expect(resolver('Paola (@PaolaOlorteguiCarlos)')).toEqual({
      nombreCorto: 'Paola Olortegui',
      cargo: 'Asesor',
      isHomologado: true,
      matchedBy: 'handle_base',
    });

    expect(resolver('Leydy Sup SGA (@leydy_sup)')).toEqual({
      nombreCorto: 'Leydy Berpillot',
      cargo: 'Supervisor',
      isHomologado: true,
      matchedBy: 'handle_base',
    });

    expect(resolver('Nuevo Asesor (@nuevo)')).toEqual({
      nombreCorto: 'Nuevo Asesor (@nuevo)',
      cargo: 'Asesor',
      isHomologado: false,
      matchedBy: 'unmapped',
    });
  });
});