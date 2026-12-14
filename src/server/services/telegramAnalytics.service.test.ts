import { beforeAll, describe, expect, it } from 'vitest';
import type {
  CachedSchemaBundle,
  TableSchemaMap,
  TelegramServiceIndexItem,
} from './telegramUnified.service';

let resolveActiveTablesForFilters: typeof import('./telegramUnified.service').resolveActiveTablesForFilters;
let parseCanonicalServicesFilter: typeof import('./telegramUnified.service').parseCanonicalServicesFilter;
let classifyWinLiveOrderRow: typeof import('./telegramUnified.service').classifyWinLiveOrderRow;
let extractOrdenIdFromContextText: typeof import('./telegramUnified.service').extractOrdenIdFromContextText;
let inferServiceFromContextObj: typeof import('./telegramUnified.service').inferServiceFromContextObj;
let matchesIndexItemFilters: typeof import('./telegramUnified.service').matchesIndexItemFilters;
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
  parseCanonicalServicesFilter = unifiedMod.parseCanonicalServicesFilter;
  classifyWinLiveOrderRow = unifiedMod.classifyWinLiveOrderRow;
  extractOrdenIdFromContextText = unifiedMod.extractOrdenIdFromContextText;
  inferServiceFromContextObj = unifiedMod.inferServiceFromContextObj;
  matchesIndexItemFilters = unifiedMod.matchesIndexItemFilters;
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
    expect(shiftUtcSlot15m(135, -5)).toBe(1275);
    expect(shiftUtcSlot15m(900, -5)).toBe(600);
    expect(shiftUtcSlot15m(null, -5)).toBeNull();
  });

  it('generates NOLOCK SQL with native DATETIME cast and LOB short-circuit guards without OPENJSON filter pushdown', () => {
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
    expect(sqlText).not.toContain('allowedOrderIdsJson');
  });

  it('classifies live vw_winordetraba rows accurately across Lima and Provincia services', () => {
    const srvMap = new Map<string, string>([
      ['INTERNET FIBRA OPTICA SGI', 'INSTA - LIMA'],
      ['INTERNET FIBRA OPTICA SGI PROV', 'INSTA - PROV'],
      ['AVERIAS', 'GARANTIA'],
      ['POSTVENTA', 'POSTVENTA'],
    ]);

    expect(
      classifyWinLiveOrderRow(
        {
          producto: 'INTERNET FIBRA OPTICA SGI PROV',
          tipo_trabajo: 'INSTALACION',
          provincia: 'PIURA',
          region: 'REGION CENTRO 1 PIURA',
          sector_operativo: 'PIURA - CENTRO 1',
        },
        srvMap
      )
    ).toBe('INSTA - PROV');

    expect(
      classifyWinLiveOrderRow(
        {
          producto: 'INTERNET FIBRA OPTICA SGI',
          tipo_trabajo: 'INSTALACION',
          provincia: 'CALLAO',
          region: 'REGION OESTE 1 LIMA',
          sector_operativo: 'LIMA - OESTE 1',
        },
        srvMap
      )
    ).toBe('INSTA - LIMA');

    expect(
      classifyWinLiveOrderRow(
        {
          producto: 'AVERIAS',
          tipo_trabajo: 'LOS ROJO',
          provincia: 'LIMA',
          sector_operativo: 'LIMA - ESTE 2',
        },
        srvMap
      )
    ).toBe('AVER - LIMA');

    expect(
      classifyWinLiveOrderRow(
        {
          producto: 'AVERIAS PROVINCIA',
          tipo_trabajo: 'LOS ROJO',
          provincia: 'LA LIBERTAD',
          sector_operativo: 'TRUJILLO - CENTRO 2',
        },
        srvMap
      )
    ).toBe('AVER - PROV');

    expect(
      classifyWinLiveOrderRow(
        {
          producto: 'GARANTIA',
          tipo_trabajo: 'GARANTIA',
          provincia: 'LAMBAYEQUE',
        },
        srvMap
      )
    ).toBe('GARANTIA');
  });

  it('extracts orden_id, infers JSON fallback service, and filters index items in memory', () => {
    expect(extractOrdenIdFromContextText('{"orden_id":"3686836","trabajo":"INSTALACION"}')).toBe(
      3686836
    );
    expect(
      inferServiceFromContextObj({ trabajo: 'INSTALACION', provincia: 'AREQUIPA' })
    ).toBe('INSTA - PROV');
    expect(
      inferServiceFromContextObj({ trabajo: 'INSTALACION', distrito: 'San Juan de Lurigancho' })
    ).toBe('INSTA - LIMA');

    const targetProv = parseCanonicalServicesFilter('INSTA - PROV');
    expect(targetProv ? Array.from(targetProv) : null).toEqual(['INSTA - PROV']);
    expect(parseCanonicalServicesFilter('Todos los servicios')).toBeNull();

    const sampleProvItem: TelegramServiceIndexItem = {
      table: 'solicitudes3',
      rowId: 101,
      dateMs: Date.now(),
      slot15mUtc: 900,
      ordenId: 3686836,
      servicioWin: 'INSTA - PROV',
      asesorRaw: 'Paola (@PaolaOlorteguiCarlos)',
      estadoClean: 'aprobado',
      tipoClean: 'finalizar',
      autoFlag: 0,
      alerta15Flag: 0,
      respSec: 120,
      pinToken: '1234',
      tokenCl: '1234',
      cuadrilla: 'CUAD-1',
      partner: 'PARTNER-A',
    };

    expect(
      matchesIndexItemFilters(sampleProvItem, {
        targetServices: targetProv,
        estadoTarget: null,
        tipoTarget: null,
        asesor: 'TODOS',
        asesorTargetLower: null,
        asesorRawLowerSet: new Set(),
        cargoTarget: null,
        hora: null,
        intervalMinutes: 30,
        onlyAuto: false,
        tzOffset: -5,
      })
    ).toBe(true);

    expect(
      matchesIndexItemFilters(sampleProvItem, {
        targetServices: parseCanonicalServicesFilter('INSTA - LIMA'),
        estadoTarget: null,
        tipoTarget: null,
        asesor: 'TODOS',
        asesorTargetLower: null,
        asesorRawLowerSet: new Set(),
        cargoTarget: null,
        hora: null,
        intervalMinutes: 30,
        onlyAuto: false,
        tzOffset: -5,
      })
    ).toBe(false);
  });
});
