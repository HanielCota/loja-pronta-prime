import { runSupportMaintenance } from '../src/features/support/server/maintenance';
import {
  pruneExpiredAuthRows,
  pruneExpiredRateLimits,
} from '../src/features/auth/server/maintenance';
import { processHotmartFirstAccessEmail } from '../src/features/hotmart/server/first-access-email';
import { processAccountEmail } from '../src/server/auth/account-email-queue';
import { setTimeout as delay } from 'node:timers/promises';
import { db } from '../src/server/db';
import { randomUUID } from 'node:crypto';
import {
  ASSISTANT_HEARTBEAT_INTERVAL_MS,
  pruneStaleAssistantHeartbeats,
  removeAssistantHeartbeat,
  writeAssistantHeartbeat,
} from '../src/server/runtime-health';
import { queueAutomaticBrands } from '../src/features/brand/server/publication';
import { syncSupplierFeeds } from '../src/features/assistant/server/supplier-sync';
import { discardAbandonedCollections } from '../src/features/assistant/server/collection-maintenance';
import { processRecoveredPublication } from '../src/features/legacy-stores/server/publication-runtime';
import { processStoreChange } from '../src/features/assistant/server/store-changes';
import { getShopeeConfiguration } from '../src/features/shopee/server/client';
import { renewExpiringShopeeConnections } from '../src/features/shopee/server/connection';
import {
  claimAssistantJob,
  processAssistantJob,
} from '../src/features/assistant/server/operations';

let stopping = false;
process.on('SIGINT', () => {
  stopping = true;
});
process.on('SIGTERM', () => {
  stopping = true;
});
const once = process.argv.includes('--once');
/**
 * The production supervisor restarts the site if the worker exits. Tolerate short database
 * outages before signaling a persistent failure.
 */
const MAX_CONSECUTIVE_FAILURES = 5;

/** Report the error type and code because raw messages can contain SQL, tokens or student data. */
function describeError(error: unknown) {
  const kind = error instanceof Error ? error.name : typeof error;
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return code ? `${kind} ${code}` : kind;
}

async function run() {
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
  const pollFirstAccessEmails = () => {
    if (stopping || firstAccessEmail) {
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
    if (stopping || accountEmail) {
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
    if (!once) {
      await writeAssistantHeartbeat(id);
      timer = setInterval(() => {
        if (stopping || heartbeat) {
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
              stopping = true;
              process.exitCode = 1;
            }
          })
          .finally(() => {
            heartbeat = undefined;
          });
      }, ASSISTANT_HEARTBEAT_INTERVAL_MS);
    }

    pollFirstAccessEmails();
    pollAccountEmails();
    if (!once) {
      firstAccessTimer = setInterval(pollFirstAccessEmails, 5000);
      accountEmailTimer = setInterval(pollAccountEmails, 1000);
    }

    let nextSupportRun = 0;
    let nextAuthCleanup = 0;
    let nextShopeeRenewal = 0;
    let nextRateLimitCleanup = 0;
    let failures = 0;
    for (;;) {
      if (stopping) {
        break;
      }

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

      // One hourly cleanup is sufficient for expired sessions.
      if (Date.now() >= nextAuthCleanup) {
        nextAuthCleanup = Date.now() + 60 * 60_000;
        await pruneExpiredAuthRows().catch(() =>
          console.error('[auth] Expired session cleanup unavailable.'),
        );
        await pruneStaleAssistantHeartbeats().catch((error: unknown) =>
          console.warn(`[assistant] Heartbeat cleanup failed (${describeError(error)}).`),
        );
        await discardAbandonedCollections().catch((error: unknown) =>
          console.warn(`[assistant] Collection cleanup failed (${describeError(error)}).`),
        );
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
      if (!brandScan && Date.now() >= nextBrandScan) {
        nextBrandScan = Date.now() + 60_000;
        brandScan = queueAutomaticBrands(fetch, undefined, () => !stopping)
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
      try {
        const recovered = await processRecoveredPublication();
        if (once && recovered) {
          break;
        }

        const changed = await processStoreChange();
        if (once && changed) {
          break;
        }

        const job = await claimAssistantJob();
        if (job) {
          const status = await processAssistantJob(job);
          console.log(`[assistant] ${job.kind} ${job.id}: ${status}`);
        }

        failures = 0;
        if (!job && !recovered && !once) {
          await delay(5000);
        }
      } catch (error) {
        failures += 1;
        console.error(
          `[assistant] Worker cycle failed (${failures}/${MAX_CONSECUTIVE_FAILURES}): ${describeError(error)}`,
        );
        if (once || failures >= MAX_CONSECUTIVE_FAILURES) {
          throw error;
        }

        await delay(5000);
      }

      if (once || stopping) {
        break;
      }
    }
  } finally {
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

      await Promise.all([
        feedSync,
        firstAccessEmail,
        accountEmail,
        supportRetention,
        brandScan,
        rateLimitCleanup,
      ]);
    } finally {
      await db.$client.end();
    }
  }
}
void run().catch((error: unknown) => {
  console.error(
    `[assistant] Worker stopped (${describeError(error)}). Check the database connection and runtime configuration.`,
  );
  process.exitCode = 1;
});
