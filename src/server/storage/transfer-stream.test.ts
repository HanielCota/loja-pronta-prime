import { expect, mock, spyOn, test } from 'bun:test';
import { streamStorageTransfer } from './transfer-stream';

test('a source that stops after sending bytes is cancelled without waiting for cancellation', async () => {
  const cancel = mock(() => new Promise<void>(() => {}));
  const upstream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]));
    },
    cancel,
  });
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const reader = streamStorageTransfer(upstream, new AbortController().signal, 20).getReader();
    expect(await reader.read()).toEqual({ value: new Uint8Array([1]), done: false });
    await expect(reader.read()).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(upstream.locked).toBe(false);
  } finally {
    warn.mockRestore();
  }
});

test('waiting for the consumer between chunks does not run the idle deadline', async () => {
  const upstream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array([1]));
      controller.enqueue(new Uint8Array([2]));
      controller.close();
    },
  });
  const reader = streamStorageTransfer(upstream, new AbortController().signal, 20).getReader();
  expect(await reader.read()).toEqual({ value: new Uint8Array([1]), done: false });
  await Bun.sleep(50);
  expect(await reader.read()).toEqual({ value: new Uint8Array([2]), done: false });
  expect((await reader.read()).done).toBe(true);
  expect(upstream.locked).toBe(false);
});

test('a disconnected client cancels the source even while no read is pending', async () => {
  const abort = new AbortController();
  const cancel = mock((_reason: unknown) => {});
  const upstream = new ReadableStream<Uint8Array>({ cancel });
  const body = streamStorageTransfer(upstream, abort.signal);
  const reason = new Error('Client disconnected');
  abort.abort(reason);
  await expect(body.getReader().read()).rejects.toBe(reason);
  expect(cancel).toHaveBeenCalledWith(reason);
  expect(upstream.locked).toBe(false);
});

test('a consumer cancellation releases its pending upstream read', async () => {
  const pulling = Promise.withResolvers<void>();
  const cancel = mock((_reason: unknown) => {});
  const upstream = new ReadableStream<Uint8Array>(
    { pull: () => pulling.resolve(), cancel },
    { highWaterMark: 0 },
  );
  const reader = streamStorageTransfer(upstream, new AbortController().signal).getReader();
  const read = reader.read();
  await pulling.promise;
  await reader.cancel('Consumer stopped');
  expect((await read).done).toBe(true);
  expect(cancel).toHaveBeenCalledWith('Consumer stopped');
  expect(upstream.locked).toBe(false);
});
