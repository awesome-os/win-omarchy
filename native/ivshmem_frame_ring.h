/* SPDX-License-Identifier: BSD-3-Clause */
#ifndef B8G_IVSHMEM_FRAME_RING_H
#define B8G_IVSHMEM_FRAME_RING_H

#include <stddef.h>
#include <stdint.h>

#define B8G_IVSHMEM_MAGIC        0x53485649u /* 'IVSH' */
#define B8G_IVSHMEM_VERSION      1u
#define B8G_IVSHMEM_HEADER_BYTES 64u
#define B8G_IVSHMEM_HEADER_WORDS 16u

typedef struct b8g_ivshmem_header {
  uint32_t magic;
  uint32_t version;
  uint32_t seq;              /* odd = writing, even = stable, 0 = empty */
  uint32_t capability_epoch;
  uint32_t width;
  uint32_t height;
  uint32_t stride;           /* width * 4 (RGBA8) */
  uint32_t payload_bytes;    /* stride * height */
  uint32_t dirty_x;
  uint32_t dirty_y;
  uint32_t dirty_w;
  uint32_t dirty_h;
  uint32_t reserved[4];
} b8g_ivshmem_header_t;

_Static_assert(sizeof(b8g_ivshmem_header_t) == B8G_IVSHMEM_HEADER_BYTES,
               "b8g_ivshmem_header_t must be exactly 64 bytes");

typedef struct b8g_ivshmem_frame_view {
  uint32_t seq;
  uint32_t capability_epoch;
  uint32_t width;
  uint32_t height;
  uint32_t stride;
  uint32_t payload_bytes;
  uint32_t dirty_x;
  uint32_t dirty_y;
  uint32_t dirty_w;
  uint32_t dirty_h;
  const uint8_t *rgba;
} b8g_ivshmem_frame_view_t;

#ifdef __cplusplus
extern "C" {
#endif

int b8g_ivshmem_init(uint8_t *buf, size_t buf_bytes, uint32_t capability_epoch);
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
    size_t rgba_bytes);
int b8g_ivshmem_read(
    const uint8_t *buf,
    size_t buf_bytes,
    uint32_t expected_epoch,
    b8g_ivshmem_frame_view_t *out);

#ifdef __cplusplus
}
#endif

#endif /* B8G_IVSHMEM_FRAME_RING_H */
