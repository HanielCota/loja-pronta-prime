import { runSupportMaintenance } from '../src/features/support/server/maintenance';
import { pruneExpiredAuthRows } from '../src/features/auth/server/maintenance';
import { processHotmartFirstAccessEmail } from '../src/features/hotmart/server/first-access-email';
import { setTimeout as delay } from 'node:timers/promises';
import { db } from '../src/server/db';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { runtimeHeartbeats } from '../src/server/db/schema';
import { queueAutomaticBrands } from '../src/features/brand/server/publication';
import { syncSupplierFeeds } from '../src/features/assistant/server/supplier-sync';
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
 * Falhas seguidas toleradas antes de encerrar. Sair do worker reinicia o site inteiro (ver
 * scripts/start-production.mjs): uma queda rápida do banco não pode derrubar as alunas, mas uma
 * falha que persiste precisa reiniciar o conjunto.
 */
const MAX_CONSECUTIVE_FAILURES = 5;

/** Só o tipo e o código: a mensagem crua pode trazer SQL, tokens ou dados da aluna. */
function describeError(error: unknown) {
  const kind = error instanceof Error ? error.name : typeof error;
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  return code ? `${kind} ${code}` : kind;
}

async function run() {
  const id = randomUUID();
  const heartbeat = async () => {
    await db
      .insert(runtimeHeartbeats)
      .values({ id, service: 'assistant', seenAt: new Date() })
      .onConflictDoUpdate({ target: runtimeHeartbeats.id, set: { seenAt: new Date() } });
  };
  let timer: ReturnType<typeof setInterval> | undefined;
  let firstAccessTimer: ReturnType<typeof setInterval> | undefined;
  let nextBrandScan = 0;
  let feedSync: Promise<void> | null = null;
  let firstAccessEmail: Promise<void> | null = null;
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
  try {
    await heartbeat();
    let heartbeatFailures = 0;
    timer = setInterval(() => {
      void heartbeat()
        .then(() => {
          heartbeatFailures = 0;
        })
        .catch((error: unknown) => {
          heartbeatFailures += 1;
          console.error(`[assistant] Sinal de vida falhou: ${describeError(error)}`);
          if (heartbeatFailures < MAX_CONSECUTIVE_FAILURES) return;
          stopping = true;
          process.exitCode = 1;
        });
    }, 15_000);
    pollFirstAccessEmails();
    if (!once) {
      firstAccessTimer = setInterval(pollFirstAccessEmails, 5000);
    }

    let nextSupportRun = 0;
    let nextAuthCleanup = 0;
    let nextShopeeRenewal = 0;
    let failures = 0;
    for (;;) {
      if (stopping) break;
      if (!feedSync)
        feedSync = syncSupplierFeeds()
          .catch(() => {
            console.error('[supplier] Atualização indisponível.');
          })
          .finally(() => {
            feedSync = null;
          });
      // Preserve retention for historical records without running the retired inbox.
      if (Date.now() >= nextSupportRun) {
        nextSupportRun = Date.now() + 60_000;
        await runSupportMaintenance().catch(() =>
          console.error('[support] Retention unavailable.'),
        );
      }
      // Sessões vencidas não servem pra nada; uma limpeza por hora basta.
      if (Date.now() >= nextAuthCleanup) {
        nextAuthCleanup = Date.now() + 60 * 60_000;
        await pruneExpiredAuthRows().catch(() =>
          console.error('[auth] Expired session cleanup unavailable.'),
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
      if (Date.now() >= nextBrandScan) {
        nextBrandScan = Date.now() + 60_000;
        await queueAutomaticBrands().catch(() =>
          console.error('[brand] Automatic preparation unavailable.'),
        );
      }
      try {
        const recovered = await processRecoveredPublication();
        if (once && recovered) break;
        const changed = await processStoreChange();
        if (once && changed) break;
        const job = await claimAssistantJob();
        failures = 0;
        if (job) {
          const status = await processAssistantJob(job);
          console.log(`[assistant] ${job.kind} ${job.id}: ${status}`);
        }
        if (!job && !recovered && !once) await delay(5000);
      } catch (error) {
        failures += 1;
        console.error(
          `[assistant] Ciclo falhou (${failures}/${MAX_CONSECUTIVE_FAILURES}): ${describeError(error)}`,
        );
        if (once || failures >= MAX_CONSECUTIVE_FAILURES) throw error;
        await delay(5000);
      }
      if (once || stopping) break;
    }
  } finally {
    clearInterval(timer);
    clearInterval(firstAccessTimer);
    try {
      await Promise.all([feedSync, firstAccessEmail]);
      await db.delete(runtimeHeartbeats).where(eq(runtimeHeartbeats.id, id));
    } finally {
      await db.$client.end();
    }
  }
}
void run().catch((error: unknown) => {
  console.error(
    `[assistant] Rotina interrompida (${describeError(error)}). Confira a conexão e a configuração do servidor.`,
  );
  process.exitCode = 1;
});
