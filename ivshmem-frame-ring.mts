/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * @file ivshmem-frame-ring.mts
 * @description Zero-copy 64-byte cache-line seqlock frame ring matching
 * `awesome-os/cap-vm-primitives/src/ivshmem-bridge.mts`.
 *
 * Header layout (16 x uint32 = 64 bytes):
 *   0: magic           (0x53485649 / 'IVSH')
 *   1: version         (1)
 *   2: seq             (odd = writing, even = stable, 0 = empty)
 *   3: capabilityEpoch
 *   4: width
 *   5: height
 *   6: stride          (bytes per row = width * 4)
 *   7: payloadBytes    (stride * height)
 *   8: dirtyX
 *   9: dirtyY
 *  10: dirtyW
 *  11: dirtyH
 *  12..15: reserved    (0)
 *
 * Strictly zero npm dependencies, zero `node:*` imports, `erasableSyntaxOnly: true`.
 */

import { B8G_IVSHMEM_HEADER_BYTES, B8G_IVSHMEM_MAGIC } from './transport-alignment.mts';

export { B8G_IVSHMEM_HEADER_BYTES, B8G_IVSHMEM_MAGIC };

export const B8G_IVSHMEM_VERSION = 1;
export const B8G_IVSHMEM_HEADER_WORDS = 16;

export const HDR_MAGIC = 0;
export const HDR_VERSION = 1;
export const HDR_SEQ = 2;
export const HDR_CAPABILITY_EPOCH = 3;
export const HDR_WIDTH = 4;
export const HDR_HEIGHT = 5;
export const HDR_STRIDE = 6;
export const HDR_PAYLOAD_BYTES = 7;
export const HDR_DIRTY_X = 8;
export const HDR_DIRTY_Y = 9;
export const HDR_DIRTY_W = 10;
export const HDR_DIRTY_H = 11;
export const HDR_RESERVED_START = 12;

export interface DirtyRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface IvshmemFrame {
  readonly seq: number;
  readonly capabilityEpoch: number;
  readonly width: number;
  readonly height: number;
  readonly stride: number;
  readonly payloadBytes: number;
  readonly dirty: DirtyRect;
  /** Zero-copy RGBA view backed directly by the ring buffer payload region. */
  readonly rgba: Uint8Array;
}

export interface IvshmemHeaderSnapshot {
  readonly magic: number;
  readonly version: number;
  readonly seq: number;
  readonly capabilityEpoch: number;
  readonly width: number;
  readonly height: number;
  readonly stride: number;
  readonly payloadBytes: number;
  readonly dirty: DirtyRect;
}

export class IvshmemFrameRing {
  readonly buffer: SharedArrayBuffer | ArrayBuffer;
  readonly isShared: boolean;
  readonly maxPayloadBytes: number;
  private readonly header: Uint32Array;
  private readonly payload: Uint8Array;

  constructor(buffer: SharedArrayBuffer | ArrayBuffer) {
    if (buffer.byteLength < B8G_IVSHMEM_HEADER_BYTES) {
      throw new RangeError(
        `ivshmem buffer too small: ${buffer.byteLength} bytes < ${B8G_IVSHMEM_HEADER_BYTES} byte header`,
      );
    }
    this.buffer = buffer;
    this.isShared = typeof SharedArrayBuffer !== 'undefined' && buffer instanceof SharedArrayBuffer;
    this.header = new Uint32Array(buffer, 0, B8G_IVSHMEM_HEADER_WORDS);
    this.payload = new Uint8Array(buffer, B8G_IVSHMEM_HEADER_BYTES);
    this.maxPayloadBytes = this.payload.byteLength;
  }

  private readU32(wordOffset: number): number {
    if (this.isShared) {
      return Atomics.load(this.header, wordOffset) >>> 0;
    }
    return this.header[wordOffset] >>> 0;
  }

  private writeU32(wordOffset: number, value: number): void {
    const u32 = value >>> 0;
    if (this.isShared) {
      Atomics.store(this.header, wordOffset, u32);
    } else {
      this.header[wordOffset] = u32;
    }
  }

  readHeader(): IvshmemHeaderSnapshot {
    return {
      magic: this.readU32(HDR_MAGIC),
      version: this.readU32(HDR_VERSION),
      seq: this.readU32(HDR_SEQ),
      capabilityEpoch: this.readU32(HDR_CAPABILITY_EPOCH),
      width: this.readU32(HDR_WIDTH),
      height: this.readU32(HDR_HEIGHT),
      stride: this.readU32(HDR_STRIDE),
      payloadBytes: this.readU32(HDR_PAYLOAD_BYTES),
      dirty: {
        x: this.readU32(HDR_DIRTY_X),
        y: this.readU32(HDR_DIRTY_Y),
        w: this.readU32(HDR_DIRTY_W),
        h: this.readU32(HDR_DIRTY_H),
      },
    };
  }

  /**
   * Publishes a single RGBA8 frame under the 64-byte seqlock.
   * Returns the new even commit `seq`.
   */
  publishFrame(
    rgba: Uint8Array,
    width: number,
    height: number,
    epoch: number,
    dirty?: DirtyRect,
  ): number {
    if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
      throw new RangeError(`invalid frame dimensions: ${width}x${height}`);
    }
    if (!Number.isInteger(epoch) || epoch < 0 || epoch > 0xffffffff) {
      throw new RangeError(`invalid capabilityEpoch: ${epoch}`);
    }

    const stride = width * 4;
    const payloadBytes = stride * height;
    if (rgba.byteLength !== payloadBytes) {
      throw new RangeError(
        `RGBA byte length mismatch: expected ${payloadBytes} for ${width}x${height}, got ${rgba.byteLength}`,
      );
    }
    if (payloadBytes > this.maxPayloadBytes) {
      throw new RangeError(
        `ivshmem buffer overflow: frame requires ${payloadBytes} bytes, capacity is ${this.maxPayloadBytes} bytes`,
      );
    }

    const rect: DirtyRect = dirty ?? { x: 0, y: 0, w: width, h: height };
    if (
      !Number.isInteger(rect.x) ||
      !Number.isInteger(rect.y) ||
      !Number.isInteger(rect.w) ||
      !Number.isInteger(rect.h) ||
      rect.x < 0 ||
      rect.y < 0 ||
      rect.w < 0 ||
      rect.h < 0 ||
      rect.x + rect.w > width ||
      rect.y + rect.h > height
    ) {
      throw new RangeError(
        `invalid dirty rect (${rect.x},${rect.y},${rect.w},${rect.h}) for ${width}x${height}`,
      );
    }

    const prevSeq = this.readU32(HDR_SEQ);
    const oddSeq = ((prevSeq & 1) === 0 ? prevSeq + 1 : prevSeq + 2) >>> 0;
    const evenSeq = (oddSeq + 1) >>> 0;

    // Enter writer critical section (odd seq).
    this.writeU32(HDR_SEQ, oddSeq);
    this.writeU32(HDR_MAGIC, B8G_IVSHMEM_MAGIC);
    this.writeU32(HDR_VERSION, B8G_IVSHMEM_VERSION);
    this.writeU32(HDR_CAPABILITY_EPOCH, epoch);
    this.writeU32(HDR_WIDTH, width);
    this.writeU32(HDR_HEIGHT, height);
    this.writeU32(HDR_STRIDE, stride);
    this.writeU32(HDR_PAYLOAD_BYTES, payloadBytes);
    this.writeU32(HDR_DIRTY_X, rect.x);
    this.writeU32(HDR_DIRTY_Y, rect.y);
    this.writeU32(HDR_DIRTY_W, rect.w);
    this.writeU32(HDR_DIRTY_H, rect.h);
    for (let i = HDR_RESERVED_START; i < B8G_IVSHMEM_HEADER_WORDS; i++) {
      this.writeU32(i, 0);
    }

    this.payload.set(rgba, 0);

    // Commit frame (even seq).
    this.writeU32(HDR_SEQ, evenSeq);
    return evenSeq;
  }

  /**
   * Consumes the latest stable frame as a zero-copy RGBA view.
   * Returns `null` when `seq === 0`, when a write is in progress (odd `seq`),
   * or if a concurrent writer invalidated the read.
   * Throws fail-closed on `magic`/`version`/`capabilityEpoch` mismatch or overflow.
   */
  consumeLatestFrame(expectedEpoch: number): IvshmemFrame | null {
    if (!Number.isInteger(expectedEpoch) || expectedEpoch < 0 || expectedEpoch > 0xffffffff) {
      throw new RangeError(`invalid expectedEpoch: ${expectedEpoch}`);
    }

    const seq1 = this.readU32(HDR_SEQ);
    if (seq1 === 0 || (seq1 & 1) === 1) {
      return null;
    }

    const magic = this.readU32(HDR_MAGIC);
    if (magic !== B8G_IVSHMEM_MAGIC) {
      throw new Error(
        `ivshmem magic mismatch: expected 0x${B8G_IVSHMEM_MAGIC.toString(16)}, got 0x${magic.toString(16)}`,
      );
    }

    const version = this.readU32(HDR_VERSION);
    if (version !== B8G_IVSHMEM_VERSION) {
      throw new Error(`ivshmem version mismatch: expected ${B8G_IVSHMEM_VERSION}, got ${version}`);
    }

    const epoch = this.readU32(HDR_CAPABILITY_EPOCH);
    if (epoch !== expectedEpoch >>> 0) {
      throw new Error(
        `ivshmem capabilityEpoch mismatch: expected ${expectedEpoch >>> 0}, got ${epoch}`,
      );
    }

    const width = this.readU32(HDR_WIDTH);
    const height = this.readU32(HDR_HEIGHT);
    const stride = this.readU32(HDR_STRIDE);
    const payloadBytes = this.readU32(HDR_PAYLOAD_BYTES);

    if (payloadBytes > this.maxPayloadBytes) {
      throw new RangeError(
        `ivshmem buffer overflow: header declares ${payloadBytes} bytes, capacity is ${this.maxPayloadBytes} bytes`,
      );
    }
    if (width === 0 || height === 0 || stride !== width * 4 || payloadBytes !== stride * height) {
      throw new Error(
        `ivshmem header geometry mismatch: ${width}x${height} stride=${stride} payloadBytes=${payloadBytes}`,
      );
    }

    const dirty: DirtyRect = {
      x: this.readU32(HDR_DIRTY_X),
      y: this.readU32(HDR_DIRTY_Y),
      w: this.readU32(HDR_DIRTY_W),
      h: this.readU32(HDR_DIRTY_H),
    };

    const rgba = this.payload.subarray(0, payloadBytes);

    const seq2 = this.readU32(HDR_SEQ);
    if (seq2 !== seq1 || (seq2 & 1) === 1) {
      return null;
    }

    return {
      seq: seq1,
      capabilityEpoch: epoch,
      width,
      height,
      stride,
      payloadBytes,
      dirty,
      rgba,
    };
  }
}
