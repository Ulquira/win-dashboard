export {
  getServicioToTipoMap,
  getTiposUnicosList,
  loadTipoServicioCache,
  syncMatFunnelIncremental,
  withSingleFlightSwr,
  resolveProductosFromServiceFilter,
  servicioToTipoMap,
  tiposUnicosList,
  isSyncingMatFunnel,
} from './matFunnel.sync';

import { runTelegramHomologacionSeed } from '../scripts/seedTelegramHomologacion';

// === SEGMENTO: EJECUCIÓN AUTOMÁTICA DE SEED DE HOMOLOGACIÓN TELEGRAM AL INICIAR ===
runTelegramHomologacionSeed()
  .then((res) => {
    console.log(
      `✅ Homologación Telegram lista (${res.totalInTable} registros en SQL Server)`
    );
  })
  .catch((err) => {
    console.warn('⚠️ Aviso seed homologación Telegram al inicio:', err?.message || err);
  });