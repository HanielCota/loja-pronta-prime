import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const extractor = fileURLToPath(new URL('../../scripts/extract-sales-history.py', import.meta.url));
const preparer = fileURLToPath(new URL('../../scripts/prepare-sales-history.ts', import.meta.url));
const namespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relationshipNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const fields = [
  ['A', 'Nome do Produto', 'MSL 2.0'],
  ['E', 'Transação', 'HPExample1'],
  ['Q', 'Data de Venda', '01/05/2026 10:00:00'],
  ['R', 'Data de Confirmação', '01/05/2026 10:00:01'],
  ['S', 'Status', 'Aprovado'],
  ['T', 'Nome', 'João de Teste'],
  ['V', 'Email', 'buyer@example.invalid'],
  ['AH', 'Código do Produto', '3454404'],
] as const;

function inlineCell(reference: string, value: string) {
  return `<c r="${reference}" t="inlineStr"><is><t>${value}</t></is></c>`;
}

async function workbook({ replacement = '', prefix = '', target = 'worksheets/sheet1.xml' } = {}) {
  const archive = new JSZip();
  archive.file(
    'xl/workbook.xml',
    `<workbook xmlns="${namespace}" xmlns:r="${relationshipNamespace}"><sheets><sheet name="Report" r:id="rId1"/></sheets></workbook>`,
  );
  archive.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships><Relationship Id="rId1" Target="${target}"/></Relationships>`,
  );
  archive.file(
    'xl/sharedStrings.xml',
    `<sst xmlns="${namespace}"><si><r><t>João</t></r><r><t> de Teste</t></r></si></sst>`,
  );
  const headers = fields.map(([column, name]) => inlineCell(`${column}1`, name)).join('');
  const row = fields
    .map(([column, , value]) =>
      column === 'T'
        ? replacement || '<c r="T2" t="s"><v>0</v></c>'
        : inlineCell(`${column}2`, value),
    )
    .join('');
  archive.file(
    'xl/worksheets/sheet1.xml',
    `${prefix}<worksheet xmlns="${namespace}"><sheetData><row r="1">${headers}</row><row r="2">${row}</row></sheetData></worksheet>`,
  );
  return archive.generateAsync({ type: 'uint8array' });
}

function extract(source: Uint8Array) {
  return Bun.spawnSync(['python3', extractor], { stdin: source, stdout: 'pipe', stderr: 'pipe' });
}

test('the preparer fingerprints the bytes it extracts and writes a matching package', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'sales-extraction-test-'));
  const input = join(directory, 'report.xls');
  const output = join(directory, 'prepared');
  const source = await workbook();
  try {
    await writeFile(input, source);
    const result = Bun.spawnSync(
      [
        process.execPath,
        preparer,
        `--input=${input}`,
        `--output=${output}`,
        '--as-of=2026-11-13T15:00:00Z',
        '--utc-offset=-03:00',
      ],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).not.toContain('buyer@example.invalid');
    const purchases = await readFile(join(output, 'purchases.json'));
    const manifest = JSON.parse(await readFile(join(output, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({
      formatVersion: 2,
      sourceSha256: createHash('sha256').update(source).digest('hex'),
      preparedSha256: createHash('sha256').update(purchases).digest('hex'),
    });
    expect(JSON.parse(purchases.toString())).toMatchObject([
      { sourceRow: 2, name: 'João de Teste', transaction: 'HPExample1' },
    ]);
  } finally {
    for (const file of ['manifest.json', 'purchases.json', 'review.json']) {
      await unlink(join(output, file)).catch(() => {});
    }

    await rmdir(output).catch(() => {});
    await unlink(input).catch(() => {});
    await rmdir(directory);
  }
});

test('the extractor rejects ambiguous or non-literal report input without printing values', async () => {
  for (const options of [
    { replacement: '<c r="T2" t="s"><v>-1</v></c>' },
    { replacement: '<c r="T2"><f>1+1</f><v>2</v></c>' },
    { replacement: inlineCell('T2', 'private-fixture') + inlineCell('T2', 'duplicate') },
    { prefix: '<!DOCTYPE worksheet>' },
    { target: '../worksheets/sheet1.xml' },
    { replacement: `<c r="T2">${'<nested>'.repeat(65)}${'</nested>'.repeat(65)}</c>` },
  ]) {
    const result = extract(await workbook(options));
    expect(result.exitCode).toBe(1);
    expect(result.stdout.toString()).toBe('');
    expect(result.stderr.toString()).not.toContain('private-fixture');
  }
});
