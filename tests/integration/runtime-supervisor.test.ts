import { expect, test } from 'bun:test';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { spawn } from 'node:child_process';

const script = path.resolve('scripts/start-production.mjs');
async function fixture(migration: string, server: string, worker: string) {
  const folder = await mkdtemp(path.join(tmpdir(), 'loja-runtime-'));
  await Promise.all([
    writeFile(path.join(folder, 'migrate.cjs'), migration),
    writeFile(path.join(folder, 'server.js'), server),
    writeFile(path.join(folder, 'assistant-worker.cjs'), worker),
  ]);
  return folder;
}
test('a falha do migrador impede iniciar web e worker', async () => {
  const folder = await fixture(
    'process.exit(9)',
    "require('fs').writeFileSync('web-started', 'yes')",
    "require('fs').writeFileSync('worker-started', 'yes')",
  );
  try {
    const child = Bun.spawn(['node', script], { cwd: folder, stdout: 'pipe', stderr: 'pipe' });
    expect(await child.exited).toBe(9);
    expect(await Bun.file(path.join(folder, 'web-started')).exists()).toBe(false);
    expect(await Bun.file(path.join(folder, 'worker-started')).exists()).toBe(false);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
test('a queda do worker encerra a web para a hospedagem reiniciar o conjunto', async () => {
  const folder = await fixture(
    '',
    "require('fs').writeFileSync('web-started', String(process.pid));process.on('SIGTERM',()=>{require('fs').writeFileSync('web-stopped', 'yes');process.exit(0)});setInterval(()=>{},1000)",
    'setTimeout(()=>process.exit(7),500)',
  );
  try {
    const child = Bun.spawn(['node', script], { cwd: folder, stdout: 'pipe', stderr: 'pipe' });
    expect(await child.exited).toBe(7);
    const pid = Number(await readFile(path.join(folder, 'web-started'), 'utf8'));
    expect(pid).toBeGreaterThan(0);
    expect(() => process.kill(pid, 0)).toThrow();
    // Windows forcefully terminates a child on SIGTERM, without calling its signal handler.
    if (process.platform !== 'win32')
      expect(await readFile(path.join(folder, 'web-stopped'), 'utf8')).toBe('yes');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === 'win32')(
  'a shutdown during migration stops startup cleanly',
  async () => {
    const folder = await fixture(
      "process.on('SIGTERM', () => process.exit(9)); console.log('migration-started'); setInterval(() => {}, 1000)",
      "require('fs').writeFileSync('web-started', 'yes')",
      "require('fs').writeFileSync('worker-started', 'yes')",
    );
    const child = spawn('node', [script], { cwd: folder, stdio: ['ignore', 'pipe', 'ignore'] });
    const closed = once(child, 'close');
    try {
      await once(child.stdout, 'data');
      child.kill('SIGTERM');
      expect(await closed).toEqual([0, null]);
      expect(await Bun.file(path.join(folder, 'web-started')).exists()).toBe(false);
      expect(await Bun.file(path.join(folder, 'worker-started')).exists()).toBe(false);
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
      }

      await closed;
      await rm(folder, { recursive: true, force: true });
    }
  },
);
