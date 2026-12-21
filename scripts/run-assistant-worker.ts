import { runSupportMaintenance } from '../src/features/support/server/maintenance';
import {
  pruneExpiredAuthRows,
  pruneExpiredRateLimits,
} from '../src/features/auth/server/maintenance';
import { processHotmartFirstAccessEmail } from '../src/features/hotmart/server/first-access-email';
import {
  processPendingSellBridgeAccounts,
  retryStalledSetups,
} from '../src/features/automatic-store/server/flow';
import { processAccountEmail } from '../src/server/auth/account-email-queue';
import { setTimeout as delay } from 'node:timers/promises';
import { db } from '../src/server/db';
import { databaseErrorMetadata } from '../src/server/db/error';
import { randomUUID } from 'node:crypto';
import { errorMetadata } from '../src/lib/error-metadata';
import {
  ASSISTANT_HEARTBEAT_INTERVAL_MS,
  pruneStaleAssistantHeartbeats,
  removeAssistantHeartbeat,
  writeAssistantHeartbeat,
} from '../src/server/runtime-health';
import { queueAutomaticBrands } from '../src/features/brand/server/publication';
import { processAutomaticBrands } from '../src/features/brand/server/automatic-brand';
import { syncSupplierFeeds } from '../src/features/assistant/server/supplier-sync';
import { discardAbandonedCollections } from '../src/features/assistant/server/collection-maintenance';
import { processRecoveredPublication } from '../src/features/legacy-stores/server/publication-runtime';
import { processStoreChange } from '../src/features/assistant/server/store-changes';
import { getShopeeConfiguration } from '../src/features/shopee/server/client';
import { renewExpiringShopeeConnections } from '../src/features/shopee/server/connection';
import {
  reconcileMissingVisitExits,
  type VisitReconciliationCursor,
} from '../src/features/staff/server/visit-reconciliation';
import {
  claimAssistantJob,
  processAssistantJob,
} from '../src/features/assistant/server/operations';

/**
 * The production supervisor restarts the site if the worker exits. Tolerate short database
 * outages before signaling a persistent failure.
 */
const MAX_CONSECUTIVE_FAILURES = 5;
/** Menor que os 30 s que o supervisor (start-production.mjs) espera antes do SIGKILL. */
const SHUTDOWN_WAIT_MS = 20_000;

/** Report the error type and code because raw messages can contain SQL, tokens or student data. */
function describeError(error: unknown) {
  const { kind, code } = errorMetadata(error);
  const database = databaseErrorMetadata(error);
  const diagnosticCode = database ? database.sqlState : code;
  return diagnosticCode ? `${kind} ${diagnosticCode}` : kind;
}

async function waitForNextCycle(signal: AbortSignal) {
  try {
    await delay(5_000, undefined, { signal });
  } catch (error) {
    if (!signal.aborted) {
      throw error;
    }
  }
}

export async function runAssistantWorker(shutdown: AbortController, once: boolean) {
  const { signal } = shutdown;
  const id = randomUUID();
  let timer: ReturnType<typeof setInterval> | undefined;
  let heartbeat: Promise<void> | undefined;
  let firstAccessTimer: ReturnType<typeof setInterval> | undefined;
  let accountEmailTimer: ReturnType<typeof setInterval> | undefined;
  let nextBrandScan = 0;
  let brandScan: Promise<void> | null = null;
  let feedSync: Promise<void> | null = null;
  let supportRetention: Promise<void> | null = null;
  let firstAccessEmail: Promise<void> | null = null;
  let accountEmail: Promise<void> | null = null;
  let rateLimitCleanup: Promise<void> | null = null;
  let automaticStore: Promise<void> | null = null;
  let automaticBrand: Promise<void> | null = null;
  let heartbeatExhausted = false;
  const pollFirstAccessEmails = () => {
    if (signal.aborted || firstAccessEmail) {
      return;
    }

    firstAccessEmail = processHotmartFirstAccessEmail()
      .catch((error: unknown) => {
        console.error(`[hotmart] First-access email queue unavailable (${describeError(error)}).`);
      })
      .finally(() => {
        firstAccessEmail = null;
      });
  };
  const pollAccountEmails = () => {
    if (signal.aborted || accountEmail) {
      return;
    }

    accountEmail = processAccountEmail()
      .catch((error: unknown) => {
        console.error(`[auth] Account email queue unavailable (${describeError(error)}).`);
      })
      .finally(() => {
        accountEmail = null;
      });
  };
  try {
    let heartbeatFailures = 0;
    if (!once && !signal.aborted) {
      await writeAssistantHeartbeat(id);
      timer = setInterval(() => {
        if (signal.aborted || heartbeat) {
          return;
        }

        heartbeat = writeAssistantHeartbeat(id)
          .then(() => {
            heartbeatFailures = 0;
          })
          .catch((error: unknown) => {
            heartbeatFailures += 1;
            console.error(`[assistant] Heartbeat failed (${describeError(error)}).`);
            if (heartbeatFailures >= MAX_CONSECUTIVE_FAILURES) {
              heartbeatExhausted = true;
              shutdown.abort();
            }
          })
          .finally(() => {
            heartbeat = undefined;
          });
      }, ASSISTANT_HEARTBEAT_INTERVAL_MS);
    }

    pollFirstAccessEmails();
    pollAccountEmails();
    if (!once && !signal.aborted) {
      firstAccessTimer = setInterval(pollFirstAccessEmails, 5000);
      accountEmailTimer = setInterval(pollAccountEmails, 1000);
    }

    let nextSupportRun = 0;
    let nextAuthCleanup = 0;
    let nextShopeeRenewal = 0;
    let visitReconciliationCursor: VisitReconciliationCursor | null = null;
    let nextCollectionCleanup = 0;
    let nextRateLimitCleanup = 0;
    let nextAutomaticStoreRun = 0;
    let nextAutomaticBrandRun = 0;
    let failures = 0;
    while (!signal.aborted) {
      if (!feedSync) {
        feedSync = syncSupplierFeeds()
          .catch((error: unknown) => {
            console.error(`[supplier] Feed synchronization failed (${describeError(error)}).`);
          })
          .finally(() => {
            feedSync = null;
          });
      }

      // Slow storage deletion must not delay marketplace and assistant jobs.
      if (!supportRetention && Date.now() >= nextSupportRun) {
        nextSupportRun = Date.now() + 60_000;
        supportRetention = runSupportMaintenance()
          .catch((error: unknown) => {
            console.error(`[support] Retention unavailable (${describeError(error)}).`);
          })
          .finally(() => {
            supportRetention = null;
          });
      }

      // Automatic brand: confirm half-made brands and draw the missing logos (one AI call each).
      if (!automaticBrand && Date.now() >= nextAutomaticBrandRun) {
        nextAutomaticBrandRun = Date.now() + 15_000;
        automaticBrand = processAutomaticBrands(() => !signal.aborted)
          .then(() => {})
          .catch((error: unknown) => {
            console.error(`[brand] Automatic brand unavailable (${describeError(error)}).`);
          })
          .finally(() => {
            automaticBrand = null;
          });
        if (once) {
          await automaticBrand;
        }
      }

      // Loja Pronta automatic store: retry SellBridge accounts and setups that hit a network error.
      if (!automaticStore && Date.now() >= nextAutomaticStoreRun) {
        nextAutomaticStoreRun = Date.now() + 60_000;
        const shouldContinue = () => !signal.aborted;
        automaticStore = processPendingSellBridgeAccounts(shouldContinue)
          .then(() => (shouldContinue() ? retryStalledSetups(shouldContinue) : undefined))
          .catch((error: unknown) => {
            console.error(`[sellbridge] Automatic store retry failed (${describeError(error)}).`);
          })
          .finally(() => {
            automaticStore = null;
          });
        if (once) await automaticStore;
      }

      // Limpa os contadores vencidos em lotes, fora das requisições de login.
      if (!rateLimitCleanup && Date.now() >= nextRateLimitCleanup) {
        nextRateLimitCleanup = Date.now() + 60_000;
        rateLimitCleanup = pruneExpiredRateLimits()
          .catch((error: unknown) =>
            console.warn(`[rate-limit] Expired counter cleanup failed (${describeError(error)}).`),
          )
          .finally(() => {
            rateLimitCleanup = null;
          });
      }

      // Lotes pequenos a cada minuto: dá conta de um acúmulo sem um delete grande que trava a tabela.
      if (Date.now() >= nextAuthCleanup) {
        nextAuthCleanup = Date.now() + 60_000;
        await pruneExpiredAuthRows(signal).catch((error: unknown) =>
          console.error(
            `[auth] Expired authentication record cleanup failed (${describeError(error)}).`,
          ),
        );
        if (!signal.aborted) {
          try {
            visitReconciliationCursor = await reconcileMissingVisitExits(visitReconciliationCursor);
          } catch (error) {
            console.error(`[staff] Visit reconciliation failed (${describeError(error)}).`);
          }
        }
      }

      if (!signal.aborted && Date.now() >= nextCollectionCleanup) {
        nextCollectionCleanup = Date.now() + 60 * 60_000;
        await pruneStaleAssistantHeartbeats().catch((error: unknown) =>
          console.warn(`[assistant] Heartbeat cleanup failed (${describeError(error)}).`),
        );
        if (signal.aborted) {
          break;
        }

        await discardAbandonedCollections().catch((error: unknown) =>
          console.warn(`[assistant] Collection cleanup failed (${describeError(error)}).`),
        );
      }

      if (signal.aborted) {
        break;
      }

      // O refresh da Shopee vale 30 dias: renova antes quem ficou sem usar a loja aqui.
      if (Date.now() >= nextShopeeRenewal) {
        nextShopeeRenewal = Date.now() + 60 * 60_000;
        const shopee = getShopeeConfiguration();
        if (shopee?.SHOPEE_ENABLED === 'true')
          await renewExpiringShopeeConnections(shopee).catch(() =>
            console.error('[shopee] Renovação agendada indisponível.'),
          );
      }

      if (signal.aborted) {
        break;
      }

      if (!brandScan && Date.now() >= nextBrandScan) {
        nextBrandScan = Date.now() + 60_000;
        brandScan = queueAutomaticBrands(fetch, undefined, () => !signal.aborted)
          .then(() => {})
          .catch((error: unknown) =>
            console.error(`[brand] Automatic preparation unavailable (${describeError(error)}).`),
          )
          .finally(() => {
            brandScan = null;
          });
        if (once) {
          await brandScan;
        }
      }

      if (signal.aborted) {
        break;
      }

      try {
        const recovered = await processRecoveredPublication();
        if (signal.aborted || (once && recovered)) {
          break;
        }

        const changed = await processStoreChange();
        if (signal.aborted || (once && changed)) {
          break;
        }

        const job = await claimAssistantJob();
        // Finish a job if the claim committed while the worker was receiving the stop signal.
        if (job) {
          const status = await processAssistantJob(job);
          console.log(`[assistant] ${job.kind} ${job.id}: ${status}`);
        }

        failures = 0;
        // Ciclo que fez algum trabalho emenda no próximo: pode haver mais na fila.
        if (!job && !recovered && !changed && !once) {
          await waitForNextCycle(signal);
        }
      } catch (error) {
        failures += 1;
        console.error(
          `[assistant] Worker cycle failed (${failures}/${MAX_CONSECUTIVE_FAILURES}): ${describeError(error)}`,
        );
        if (once || failures >= MAX_CONSECUTIVE_FAILURES) {
          throw error;
        }

        await waitForNextCycle(signal);
      }

      if (once) {
        break;
      }
    }
  } finally {
    shutdown.abort();
    clearInterval(timer);
    clearInterval(firstAccessTimer);
    clearInterval(accountEmailTimer);
    try {
      // Let an in-flight upsert finish before removing this worker's row.
      await heartbeat;
      if (!once) {
        await removeAssistantHeartbeat(id).catch((error: unknown) =>
          console.warn(`[assistant] Could not remove its heartbeat (${describeError(error)}).`),
        );
      }

      // O supervisor mata o processo 30 s depois do SIGTERM. Algumas tarefas (download de
      // fornecedor, limpeza do bucket) não recebem o sinal de parada: espera no máximo 20 s para
      // ainda fechar o banco direito. O que ficar pela metade roda de novo no próximo ciclo.
      const background = Promise.all([
        feedSync,
        firstAccessEmail,
        accountEmail,
        supportRetention,
        brandScan,
        automaticBrand,
        automaticStore,
        rateLimitCleanup,
      ]);
      let deadline: ReturnType<typeof setTimeout> | undefined;
      const finished = await Promise.race([
        background.then(() => true),
        new Promise<false>((resolve) => {
          deadline = setTimeout(() => resolve(false), SHUTDOWN_WAIT_MS);
        }),
      ]);
      clearTimeout(deadline);
      if (!finished) {
        console.warn('[assistant] Background tasks still running at shutdown; closing anyway.');
      }
    } finally {
      await db.$client.end();
    }
  }

  if (heartbeatExhausted) {
    throw new Error('Worker heartbeat failed repeatedly.');
  }
}

if (import.meta.main) {
  const shutdown = new AbortController();
  const stop = () => shutdown.abort();
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  void runAssistantWorker(shutdown, process.argv.includes('--once'))
    .catch((error: unknown) => {
      console.error(
        `[assistant] Worker stopped (${describeError(error)}). Check the database connection and runtime configuration.`,
      );
      process.exitCode = 1;
    })
    .finally(() => {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    });
}
