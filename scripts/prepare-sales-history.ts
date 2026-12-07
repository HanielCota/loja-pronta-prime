import { createHash } from 'node:crypto';
import { chmod, mkdir, open, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareSalesHistory } from '../src/features/hotmart/sales-history';
import { readBoundedFile } from './read-bounded-file';

const args = process.argv.slice(2);
const allowed = ['--input=', '--output=', '--as-of=', '--utc-offset=', '--python='];
if (args.some((arg) => !allowed.some((prefix) => arg.startsWith(prefix)))) {
  throw new Error('Unsupported option. This command prepares files only and never applies access.');
}

for (const prefix of allowed) {
  if (args.filter((arg) => arg.startsWith(prefix)).length > 1) {
    throw new Error('Duplicate command option.');
  }
}

const option = (prefix: string) => args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length);
const input = option('--input=');
const output = option('--output=');
const asOf = option('--as-of=');
const utcOffset = option('--utc-offset=');
if (!input || !output || !asOf || !utcOffset || !/(Z|[+-]\d{2}:\d{2})$/.test(asOf)) {
  throw new Error(
    'Usage: bun scripts/prepare-sales-history.ts --input=/path/report.xls --output=/private/new-directory --as-of=ISO_TIMESTAMP --utc-offset=-03:00 [--python=/path/python3]',
  );
}

const source = await readBoundedFile(input, 32 * 1024 * 1024);
const extractor = fileURLToPath(new URL('./extract-sales-history.py', import.meta.url));
const extracted = Bun.spawnSync([option('--python=') ?? 'python3', extractor], {
  stdin: source,
  stdout: 'pipe',
  stderr: 'pipe',
  timeout: 120_000,
  maxBuffer: 128 * 1024 * 1024,
});
if (extracted.exitCode !== 0 || !extracted.stdout.length) {
  throw new Error('Source extraction failed. No import files written.');
}

let prepared: ReturnType<typeof prepareSalesHistory>;
try {
  prepared = prepareSalesHistory(
    JSON.parse(extracted.stdout.toString()),
    new Date(asOf),
    utcOffset,
  );
} catch {
  // Os erros de leitura e de validação podem conter valores do relatório.
  throw new Error('Could not validate the extracted report or reference date.');
}

const purchasesContent = JSON.stringify(prepared.purchases, null, 2) + '\n';
const manifest = {
  formatVersion: 2,
  sourceSha256: createHash('sha256').update(source).digest('hex'),
  preparedSha256: createHash('sha256').update(purchasesContent).digest('hex'),
  ...prepared.summary,
  accessTerm: 'One calendar year from the original purchase, at the report UTC offset.',
  databaseApplied: false,
  applicationPrerequisites: [
    'Resolve each numeric source product ID to its canonical Hotmart ucode and expert. Never use a numeric ID as a ucode.',
    'Recalculate eligibility at application time. Expired purchases must not grant access.',
    'Reconcile existing transactions, refunds, account ownership, bans, roles and administrative revocations against the destination.',
    'Preserve existing passwords, purchases and manual grants. Never grant Loja Pronta from this report.',
    'Review quarantined rows separately. Never repair buyer emails by guessing.',
    'Record the source fingerprint and import audit trail, and verify idempotent reruns.',
  ],
};
// A new private directory prevents accidental replacement of a previous preparation.
await mkdir(path.dirname(path.resolve(output)), { recursive: true, mode: 0o700 });
await mkdir(output, { mode: 0o700 });
const written: string[] = [];
try {
  await chmod(output, 0o700);
  // O manifesto sai por último: uma preparação interrompida não pode ser aplicada.
  for (const [filename, content] of [
    ['purchases.json', purchasesContent],
    ['review.json', JSON.stringify(prepared.review, null, 2) + '\n'],
    ['manifest.json', JSON.stringify(manifest, null, 2) + '\n'],
  ] as const) {
    const target = path.join(output, filename);
    const file = await open(target, 'wx', 0o600);
    written.push(target);
    try {
      await file.writeFile(content);
    } finally {
      await file.close();
    }
  }
} catch {
  await Promise.allSettled(written.map((file) => unlink(file)));
  await rmdir(output).catch(() => {});
  throw new Error('Could not finish writing the prepared sales package.');
}
// Os rótulos do relatório vêm de fora e podem conter dados de clientes.
console.info(
  JSON.stringify(
    {
      sourceSha256: manifest.sourceSha256,
      preparedSha256: manifest.preparedSha256,
      sourceRows: manifest.sourceRows,
      preparedPurchases: manifest.preparedPurchases,
      reviewRows: manifest.reviewRows,
    },
    null,
    2,
  ),
);
