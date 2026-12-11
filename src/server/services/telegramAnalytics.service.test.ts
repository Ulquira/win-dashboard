import { beforeAll, describe, expect, it } from 'vitest';
import type { CachedSchemaBundle, TableSchemaMap } from './telegramUnified.service';

let resolveActiveTablesForFilters: typeof import('./telegramUnified.service').resolveActiveTablesForFilters;
let buildBaseCubeUnionSql: typeof import('./telegramAnalytics.service').buildBaseCubeUnionSql;
let shiftUtcSlot15m: typeof import('./telegramAnalytics.service').shiftUtcSlot15m;

beforeAll(async () => {
  process.env.DB_HOST = process.env.DB_HOST || 'localhost';
  process.env.DB_USER = process.env.DB_USER || 'test';
  process.env.DB_PASSWORD = process.env.DB_PASSWORD || 'test';
  process.env.DB_NAME = process.env.DB_NAME || 'test';
  process.env.JWT_SECRET =
    process.env.JWT_SECRET || 'test-secret-with-at-least-32-characters';

  const unifiedMod = await import('./telegramUnified.service');
  const analyticsMod = await import('./telegramAnalytics.service');
  resolveActiveTablesForFilters = unifiedMod.resolveActiveTablesForFilters;
  buildBaseCubeUnionSql = analyticsMod.buildBaseCubeUnionSql;
  shiftUtcSlot15m = analyticsMod.shiftUtcSlot15m;
});

function createMockSchemaBundle(): CachedSchemaBundle {
  const makeCols = () =>
    new Map([
      ['id', { actualName: 'id', dataType: 'bigint', maxLen: null }],
      ['fecha_creacion', { actualName: 'fecha_creacion', dataType: 'datetime', maxLen: null }],
      ['fecha_respuesta', { actualName: 'fecha_respuesta', dataType: 'datetime', maxLen: null }],
      ['asesor_nombre', { actualName: 'asesor_nombre', dataType: 'nvarchar', maxLen: 200 }],
      ['estado', { actualName: 'estado', dataType: 'nvarchar', maxLen: 60 }],
      ['tipo_solicitud', { actualName: 'tipo_solicitud', dataType: 'nvarchar', maxLen: 80 }],
      ['contexto', { actualName: 'contexto', dataType: 'nvarchar', maxLen: -1 }],
    ]);

  const schemasByTable = new Map<TableSchemaMap['table'], TableSchemaMap>([
    [
      'solicitudes3',
      {
        table: 'solicitudes3',
        actualColByLower: makeCols(),
        dateColActual: 'fecha_creacion',
        dateColDataType: 'datetime',
        idColActual: 'id',
        minDateMs: Date.parse('2026-11-15T00:00:00.000Z'),
        maxDateMs: Date.parse('2026-12-11T21:00:00.000Z'),
      },
    ],
    [
      'solicitudes2',
      {
        table: 'solicitudes2',
        actualColByLower: makeCols(),
        dateColActual: 'fecha_creacion',
        dateColDataType: 'datetime',
        idColActual: 'id',
        minDateMs: Date.parse('2026-09-01T00:00:00.000Z'),
        maxDateMs: Date.parse('2026-11-14T23:59:59.000Z'),
      },
    ],
    [
      'solicitudes',
      {
        table: 'solicitudes',
        actualColByLower: makeCols(),
        dateColActual: 'fecha_creacion',
        dateColDataType: 'datetime',
        idColActual: 'id',
        minDateMs: Date.parse('2026-05-01T00:00:00.000Z'),
        maxDateMs: Date.parse('2026-08-31T23:59:59.000Z'),
      },
    ],
  ]);

  return {
    expiresAt: Date.now() + 60_000,
    unifiedColumns: [],
    schemasByTable,
    primaryDateCol: 'fecha_creacion',
    primaryIdCol: 'id',
  };
}

describe('Telegram analytics SQL and date-pruning optimizations', () => {
  it('prunes historical tables whose buffered maxDate precedes the requested date range', () => {
    const schema = createMockSchemaBundle();

    expect(
      resolveActiveTablesForFilters(schema, {
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        ignoreDates: false,
      })
    ).toEqual(['solicitudes3']);

    expect(
      resolveActiveTablesForFilters(schema, {
        startDate: '2026-12-10',
        endDate: '2026-12-11',
        ignoreDates: true,
      })
    ).toEqual(['solicitudes3', 'solicitudes2', 'solicitudes']);
  });

  it('shifts 15-minute UTC slots across midnight boundaries accurately', () => {
    // 02:15 UTC (135) shifted by UTC-5 -> 21:15 previous day (1275)
    expect(shiftUtcSlot15m(135, -5)).toBe(1275);
    expect(shiftUtcSlot15m(900, -5)).toBe(600);
    expect(shiftUtcSlot15m(null, -5)).toBeNull();
  });

  it('generates NOLOCK SQL with native DATETIME cast and LOB short-circuit guards', () => {
    const schema = createMockSchemaBundle();
    const sqlText = buildBaseCubeUnionSql(['solicitudes3'], schema, {
      q: '',
      estado: 'TODOS',
      tipoSolicitud: 'TODOS',
      startDate: '2026-12-10',
      endDate: '2026-12-11',
      ignoreDates: false,
    });

    expect(sqlText).toContain('FROM dbo.[solicitudes3] WITH (NOLOCK)');
    expect(sqlText).toContain('CAST(@startYmd AS DATETIME)');
    expect(sqlText).toContain("NOT ([estado] LIKE 'aprobad%' OR [estado] LIKE 'finaliz%') THEN 0");
    expect(sqlText).toContain("CHARINDEX('@', [asesor_nombre]) > 0 THEN 0");
  });
});
