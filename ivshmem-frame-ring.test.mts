import assert from 'node:assert/strict';
import test from 'node:test';
import {
  B8G_IVSHMEM_HEADER_BYTES,
  B8G_IVSHMEM_MAGIC,
  B8G_IVSHMEM_VERSION,
  HDR_CAPABILITY_EPOCH,
  HDR_DIRTY_H,
  HDR_DIRTY_W,
  HDR_DIRTY_X,
  HDR_DIRTY_Y,
  HDR_HEIGHT,
  HDR_MAGIC,
  HDR_PAYLOAD_BYTES,
  HDR_RESERVED_START,
  HDR_SEQ,
  HDR_STRIDE,
  HDR_VERSION,
  HDR_WIDTH,
  IvshmemFrameRing,
} from './ivshmem-frame-ring.mts';

function makeRgba(width: number, height: number, fill: (i: number) => number): Uint8Array {
  const buf = new Uint8Array(width * height * 4);
  for (let i = 0; i < buf.length; i++) {
    buf[i] = fill(i) & 0xff;
  }
  return buf;
}

test('empty ring returns null when seq === 0 or while seq is odd', () => {
  const sab = new SharedArrayBuffer(B8G_IVSHMEM_HEADER_BYTES + 64);
  const ring = new IvshmemFrameRing(sab);
  assert.equal(ring.isShared, true);
  assert.equal(ring.consumeLatestFrame(1), null);

  // Simulate an in-progress writer (odd seq).
  const hdr = new Uint32Array(sab, 0, 16);
  Atomics.store(hdr, HDR_MAGIC, B8G_IVSHMEM_MAGIC);
  Atomics.store(hdr, HDR_VERSION, B8G_IVSHMEM_VERSION);
  Atomics.store(hdr, HDR_CAPABILITY_EPOCH, 1);
  Atomics.store(hdr, HDR_SEQ, 1);
  assert.equal(ring.consumeLatestFrame(1), null);
});

test('live zero-copy RGBA pixel transfer, exact 64B header layout, and dirty rect', () => {
  const width = 4;
  const height = 2;
  const payloadBytes = width * height * 4;
  const sab = new SharedArrayBuffer(B8G_IVSHMEM_HEADER_BYTES + payloadBytes);

  const producer = new IvshmemFrameRing(sab);
  const consumer = new IvshmemFrameRing(sab);

  const pixels = makeRgba(width, height, (i) => i * 7 + 3);
  const seq = producer.publishFrame(pixels, width, height, 42, { x: 1, y: 0, w: 2, h: 2 });
  assert.equal(seq, 2);
  assert.equal(seq % 2, 0);

  // Verify exact raw uint32 header offsets match cap-vm-primitives layout.
  const words = new Uint32Array(sab, 0, 16);
  assert.equal(Atomics.load(words, HDR_MAGIC), B8G_IVSHMEM_MAGIC);
  assert.equal(Atomics.load(words, HDR_VERSION), 1);
  assert.equal(Atomics.load(words, HDR_SEQ), 2);
  assert.equal(Atomics.load(words, HDR_CAPABILITY_EPOCH), 42);
  assert.equal(Atomics.load(words, HDR_WIDTH), width);
  assert.equal(Atomics.load(words, HDR_HEIGHT), height);
  assert.equal(Atomics.load(words, HDR_STRIDE), width * 4);
  assert.equal(Atomics.load(words, HDR_PAYLOAD_BYTES), payloadBytes);
  assert.equal(Atomics.load(words, HDR_DIRTY_X), 1);
  assert.equal(Atomics.load(words, HDR_DIRTY_Y), 0);
  assert.equal(Atomics.load(words, HDR_DIRTY_W), 2);
  assert.equal(Atomics.load(words, HDR_DIRTY_H), 2);
  for (let i = HDR_RESERVED_START; i < 16; i++) {
    assert.equal(Atomics.load(words, i), 0);
  }

  const frame = consumer.consumeLatestFrame(42);
  assert.ok(frame !== null);
  assert.equal(frame.seq, 2);
  assert.equal(frame.capabilityEpoch, 42);
  assert.equal(frame.width, width);
  assert.equal(frame.height, height);
  assert.equal(frame.stride, width * 4);
  assert.equal(frame.payloadBytes, payloadBytes);
  assert.deepEqual(frame.dirty, { x: 1, y: 0, w: 2, h: 2 });

  // Zero-copy proof: consumer view aliases the SharedArrayBuffer payload directly.
  assert.equal(frame.rgba.buffer, sab);
  assert.equal(frame.rgba.byteOffset, B8G_IVSHMEM_HEADER_BYTES);
  assert.deepEqual(frame.rgba, pixels);
});

test('capabilityEpoch mismatch fails closed', () => {
  const sab = new SharedArrayBuffer(B8G_IVSHMEM_HEADER_BYTES + 16);
  const ring = new IvshmemFrameRing(sab);
  ring.publishFrame(makeRgba(2, 2, (i) => i), 2, 2, 7);

  assert.throws(
    () => ring.consumeLatestFrame(8),
    /capabilityEpoch mismatch/,
  );
});

test('buffer overflow is rejected fail-closed on publish and consume', () => {
  const sab = new SharedArrayBuffer(B8G_IVSHMEM_HEADER_BYTES + 16);
  const ring = new IvshmemFrameRing(sab);

  assert.throws(
    () => ring.publishFrame(makeRgba(4, 2, () => 0xff), 4, 2, 1),
    /buffer overflow/,
  );

  // Header tampering claiming larger payload than backing buffer also throws.
  const words = new Uint32Array(sab, 0, 16);
  Atomics.store(words, HDR_MAGIC, B8G_IVSHMEM_MAGIC);
  Atomics.store(words, HDR_VERSION, B8G_IVSHMEM_VERSION);
  Atomics.store(words, HDR_CAPABILITY_EPOCH, 1);
  Atomics.store(words, HDR_PAYLOAD_BYTES, 1024);
  Atomics.store(words, HDR_SEQ, 2);

  assert.throws(() => ring.consumeLatestFrame(1), /buffer overflow/);
});

test('multi-frame overwrite advances monotonic even seq and latest wins', () => {
  const width = 2;
  const height = 2;
  const ab = new ArrayBuffer(B8G_IVSHMEM_HEADER_BYTES + width * height * 4);
  const ring = new IvshmemFrameRing(ab);
  assert.equal(ring.isShared, false);

  const f1 = makeRgba(width, height, () => 0x11);
  const f2 = makeRgba(width, height, () => 0x22);
  const f3 = makeRgba(width, height, () => 0x33);

  const s1 = ring.publishFrame(f1, width, height, 3, { x: 0, y: 0, w: 1, h: 1 });
  const s2 = ring.publishFrame(f2, width, height, 3, { x: 1, y: 0, w: 1, h: 2 });
  const s3 = ring.publishFrame(f3, width, height, 3);

  assert.equal(s1, 2);
  assert.equal(s2, 4);
  assert.equal(s3, 6);
  assert.ok(s1 < s2 && s2 < s3);
  assert.equal(s1 % 2, 0);
  assert.equal(s2 % 2, 0);
  assert.equal(s3 % 2, 0);

  const latest = ring.consumeLatestFrame(3);
  assert.ok(latest !== null);
  assert.equal(latest.seq, 6);
  assert.deepEqual(latest.dirty, { x: 0, y: 0, w: width, h: height });
  assert.deepEqual(latest.rgba, f3);
});
