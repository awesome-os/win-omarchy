/* SPDX-License-Identifier: BSD-3-Clause */
#include "ivshmem_frame_ring.h"

#include <assert.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

int main(void) {
  _Alignas(64) uint8_t ring[B8G_IVSHMEM_HEADER_BYTES + 4u * 2u * 4u];
  const uint8_t rgba[4u * 2u * 4u] = {
    255, 0, 0, 255,   0, 255, 0, 255,
    0, 0, 255, 255,   255, 255, 0, 255,
    10, 20, 30, 255,  40, 50, 60, 255,
    70, 80, 90, 255,  100, 110, 120, 255
  };

  /* Init & empty read rejected */
  assert(b8g_ivshmem_init(ring, sizeof(ring), 7u) == 0);
  b8g_ivshmem_frame_view_t view;
  assert(b8g_ivshmem_read(ring, sizeof(ring), 7u, &view) == -3);

  /* Publish & read back cleanly */
  assert(b8g_ivshmem_publish(ring, sizeof(ring), 7u, 4u, 2u, 1u, 0u, 2u, 2u, rgba, sizeof(rgba)) == 0);
  assert(b8g_ivshmem_read(ring, sizeof(ring), 7u, &view) == 0);
  assert(view.seq == 2u);
  assert(view.capability_epoch == 7u);
  assert(view.width == 4u && view.height == 2u);
  assert(view.stride == 16u && view.payload_bytes == sizeof(rgba));
  assert(view.dirty_x == 1u && view.dirty_y == 0u && view.dirty_w == 2u && view.dirty_h == 2u);
  assert(memcmp(view.rgba, rgba, sizeof(rgba)) == 0);

  /* Stale capability epoch rejected */
  assert(b8g_ivshmem_read(ring, sizeof(ring), 8u, &view) == -4);

  /* Odd seq (writer in progress / torn frame) rejected */
  _Atomic uint32_t *words = (_Atomic uint32_t *)(void *)ring;
  atomic_store_explicit(&words[2], 3u, memory_order_release);
  assert(b8g_ivshmem_read(ring, sizeof(ring), 7u, &view) == -3);

  printf("{\"ok\":true,\"headerBytes\":%zu,\"magic\":\"0x%08X\",\"seqVerified\":2}\n",
         sizeof(b8g_ivshmem_header_t), B8G_IVSHMEM_MAGIC);
  return 0;
}
