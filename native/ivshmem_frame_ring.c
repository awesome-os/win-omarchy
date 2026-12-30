/* SPDX-License-Identifier: BSD-3-Clause */
#include "ivshmem_frame_ring.h"

#include <stdatomic.h>
#include <string.h>

static uint32_t load_u32(const uint8_t *buf, size_t word_index) {
  const _Atomic uint32_t *words = (const _Atomic uint32_t *)(const void *)buf;
  return atomic_load_explicit(&words[word_index], memory_order_acquire);
}

static void store_u32(uint8_t *buf, size_t word_index, uint32_t value) {
  _Atomic uint32_t *words = (_Atomic uint32_t *)(void *)buf;
  atomic_store_explicit(&words[word_index], value, memory_order_release);
}

int b8g_ivshmem_init(uint8_t *buf, size_t buf_bytes, uint32_t capability_epoch) {
  if (!buf || buf_bytes < B8G_IVSHMEM_HEADER_BYTES) return -1;
  memset(buf, 0, B8G_IVSHMEM_HEADER_BYTES);
  store_u32(buf, 0, B8G_IVSHMEM_MAGIC);
  store_u32(buf, 1, B8G_IVSHMEM_VERSION);
  store_u32(buf, 2, 0u);
  store_u32(buf, 3, capability_epoch);
  return 0;
}

int b8g_ivshmem_publish(
    uint8_t *buf,
    size_t buf_bytes,
    uint32_t capability_epoch,
    uint32_t width,
    uint32_t height,
    uint32_t dirty_x,
    uint32_t dirty_y,
    uint32_t dirty_w,
    uint32_t dirty_h,
    const uint8_t *rgba,
    size_t rgba_bytes) {
  if (!buf || !rgba || buf_bytes < B8G_IVSHMEM_HEADER_BYTES) return -1;
  if (width == 0u || height == 0u) return -2;

  size_t stride = (size_t)width * 4u;
  if (stride > UINT32_MAX) return -3;
  size_t payload_bytes = stride * (size_t)height;
  if (payload_bytes > UINT32_MAX || payload_bytes != rgba_bytes) return -4;
  if (payload_bytes > buf_bytes - B8G_IVSHMEM_HEADER_BYTES) return -5;

  uint32_t current_seq = load_u32(buf, 2);
  uint32_t odd_seq = (current_seq & 1u) ? current_seq : (current_seq + 1u);

  /* Enter writer critical section (odd seq). */
  store_u32(buf, 0, B8G_IVSHMEM_MAGIC);
  store_u32(buf, 1, B8G_IVSHMEM_VERSION);
  store_u32(buf, 2, odd_seq);

  memcpy(buf + B8G_IVSHMEM_HEADER_BYTES, rgba, payload_bytes);

  store_u32(buf, 3, capability_epoch);
  store_u32(buf, 4, width);
  store_u32(buf, 5, height);
  store_u32(buf, 6, (uint32_t)stride);
  store_u32(buf, 7, (uint32_t)payload_bytes);
  store_u32(buf, 8, dirty_x);
  store_u32(buf, 9, dirty_y);
  store_u32(buf, 10, dirty_w);
  store_u32(buf, 11, dirty_h);

  /* Commit (even seq). */
  store_u32(buf, 2, odd_seq + 1u);
  return 0;
}

int b8g_ivshmem_read(
    const uint8_t *buf,
    size_t buf_bytes,
    uint32_t expected_epoch,
    b8g_ivshmem_frame_view_t *out) {
  if (!buf || !out || buf_bytes < B8G_IVSHMEM_HEADER_BYTES) return -1;

  uint32_t magic = load_u32(buf, 0);
  uint32_t version = load_u32(buf, 1);
  if (magic != B8G_IVSHMEM_MAGIC || version != B8G_IVSHMEM_VERSION) return -2;

  uint32_t seq1 = load_u32(buf, 2);
  if (seq1 == 0u || (seq1 & 1u) != 0u) return -3; /* empty or torn write in progress */

  uint32_t epoch = load_u32(buf, 3);
  if (epoch != expected_epoch) return -4; /* stale capability epoch */

  uint32_t width = load_u32(buf, 4);
  uint32_t height = load_u32(buf, 5);
  uint32_t stride = load_u32(buf, 6);
  uint32_t payload_bytes = load_u32(buf, 7);
  if ((size_t)payload_bytes > buf_bytes - B8G_IVSHMEM_HEADER_BYTES) return -5;

  uint32_t dx = load_u32(buf, 8);
  uint32_t dy = load_u32(buf, 9);
  uint32_t dw = load_u32(buf, 10);
  uint32_t dh = load_u32(buf, 11);

  uint32_t seq2 = load_u32(buf, 2);
  if (seq1 != seq2) return -3; /* writer raced with read */

  out->seq = seq1;
  out->capability_epoch = epoch;
  out->width = width;
  out->height = height;
  out->stride = stride;
  out->payload_bytes = payload_bytes;
  out->dirty_x = dx;
  out->dirty_y = dy;
  out->dirty_w = dw;
  out->dirty_h = dh;
  out->rgba = buf + B8G_IVSHMEM_HEADER_BYTES;
  return 0;
}
