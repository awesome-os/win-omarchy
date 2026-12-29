/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * @file transport-alignment.mts
 * @description Unified 3-profile Awesome-OS Display Kit transport & capability
 * contract aligning `awesome-os/win-omarchy` with:
 *   - `awesome-os/cap-vm-primitives` (`B8G_IVSHMEM_MAGIC`, 64B seqlock + `capabilityEpoch`)
 *   - `awesome-os/UGDF` (wire framing, frame-credit pacing, codec ABI)
 *   - `awesome-os/Osmium` (`osmium-input`, `sectium-device`, lazy clipboard/portal ops)
 *
 * Strictly zero npm dependencies, `erasableSyntaxOnly: true`.
 */

export const B8G_IVSHMEM_MAGIC = 0x53485649; // 'IVSH' — matches cap-vm-primitives
export const B8G_IVSHMEM_HEADER_BYTES = 64;

export type TransportProfile = 'local-ivshmem' | 'native-mtls' | 'web-rtc-https';

export type DisplayCapabilityScope =
  | 'display.view'
  | 'input.send'
  | 'clipboard.ask'
  | 'audio.play';

export const ALL_DISPLAY_SCOPES: readonly DisplayCapabilityScope[] = Object.freeze([
  'display.view',
  'input.send',
  'clipboard.ask',
  'audio.play',
]);

export interface DependencyRef {
  readonly repo: string;
  readonly triplet: string;
  readonly releaseUrl: string;
  readonly role: string;
}

/** Real SemVer-Triplet pins matching live GitHub releases. */
export const DISPLAY_KIT_DEPS: readonly DependencyRef[] = Object.freeze([
  {
    repo: 'awesome-os/win-omarchy',
    triplet: '0.0.0-tb695c79c.8d5617aa.76e8b257.0',
    releaseUrl: 'https://github.com/awesome-os/win-omarchy/releases/latest/download/win-omarchy-win64.zip',
    role: 'native-win32-vm-viewer',
  },
  {
    repo: 'awesome-os/UGDF',
    triplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    releaseUrl: 'https://github.com/awesome-os/UGDF/releases/tag/v0.1.0',
    role: 'wire-framing-and-codec-abi',
  },
  {
    repo: 'awesome-os/Osmium',
    triplet: '0.0.0-tb51ed57c.d0dcda73.daa72092.0',
    releaseUrl: 'https://github.com/awesome-os/Osmium/releases/tag/v0.1.0',
    role: 'input-gating-and-portal-session',
  },
]);

export interface TransportProfileSpec {
  readonly profile: TransportProfile;
  readonly encryption: string;
  readonly framing: string;
  readonly authModel: string;
  readonly zeroCopy: boolean;
  readonly codecRequired: boolean;
  readonly targets: readonly string[];
}

export const TRANSPORT_PROFILES: Readonly<Record<TransportProfile, TransportProfileSpec>> =
  Object.freeze({
    'local-ivshmem': {
      profile: 'local-ivshmem',
      encryption: 'vm-isolation-boundary',
      framing: 'b8g-ivshmem-64b-seqlock',
      authModel: 'capability-epoch-fence',
      zeroCopy: true,
      codecRequired: false,
      targets: ['wsl2', 'whp-linux', 'qemu-ivshmem'],
    },
    'native-mtls': {
      profile: 'native-mtls',
      encryption: 'mtls-1.3',
      framing: 'ugdf-wire-v1',
      authModel: 'signed-oci-triplet-capability-token',
      zeroCopy: false,
      codecRequired: true,
      targets: ['windows-app', 'macos-app', 'linux-app'],
    },
    'web-rtc-https': {
      profile: 'web-rtc-https',
      encryption: 'https-tls-1.3+webrtc-dtls-srtp',
      framing: 'ugdf-wire-v1-over-datachannel',
      authModel: 'capability-token-over-https',
      zeroCopy: false,
      codecRequired: true,
      targets: ['safari-ios', 'safari-macos', 'chrome-android', 'chrome-desktop', 'firefox'],
    },
  });

export interface SessionAuthRequest {
  readonly profile: TransportProfile;
  readonly requestedScopes: readonly DisplayCapabilityScope[];
  readonly grantedScopes: readonly DisplayCapabilityScope[];
  readonly capabilityEpoch?: number;
  readonly expectedEpoch?: number;
  readonly binaryTriplet?: string;
  readonly expectedTriplet?: string;
  readonly signatureVerified?: boolean;
}

export interface SessionAuthResult {
  readonly allowed: boolean;
  readonly profile: TransportProfile;
  readonly effectiveScopes: readonly DisplayCapabilityScope[];
  readonly reason: string | null;
  /** Honesty flag: remains false until a live HW codec session opens. */
  readonly isHardwareCodec: false;
}

/** Computes lowercase hex SHA-256 using Web Crypto (zero `node:crypto`). */
export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Fail-closed SHA-256 artifact verifier. */
export async function verifyArtifactSha256(
  bytes: Uint8Array,
  expectedHex: string,
): Promise<{ ok: boolean; actual: string; expected: string }> {
  const expected = expectedHex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(expected)) {
    throw new Error(`Invalid expected SHA-256 hex digest: "${expectedHex}"`);
  }
  const actual = await sha256Hex(bytes);
  return { ok: actual === expected, actual, expected };
}

/**
 * Fail-closed capability gate shared across all 3 transport profiles.
 */
export function authorizeTransportSession(req: SessionAuthRequest): SessionAuthResult {
  const deny = (reason: string): SessionAuthResult => ({
    allowed: false,
    profile: req.profile,
    effectiveScopes: [],
    reason,
    isHardwareCodec: false,
  });

  if (req.profile === 'local-ivshmem') {
    if (
      typeof req.capabilityEpoch !== 'number' ||
      typeof req.expectedEpoch !== 'number' ||
      req.capabilityEpoch !== req.expectedEpoch
    ) {
      return deny('ivshmem capabilityEpoch mismatch');
    }
  } else if (req.profile === 'native-mtls') {
    if (!req.signatureVerified) {
      return deny('native-mtls requires verified binary signature');
    }
    if (!req.binaryTriplet || !req.expectedTriplet || req.binaryTriplet !== req.expectedTriplet) {
      return deny('native-mtls SemVer-Triplet pin mismatch');
    }
  }

  const granted = new Set(req.grantedScopes);
  const effectiveScopes = req.requestedScopes.filter((s) => granted.has(s));
  if (effectiveScopes.length === 0) {
    return deny('no requested capability scopes granted');
  }

  return {
    allowed: true,
    profile: req.profile,
    effectiveScopes,
    reason: null,
    isHardwareCodec: false,
  };
}

export function describeAlignmentPlan() {
  return {
    ivshmemMagic: `0x${B8G_IVSHMEM_MAGIC.toString(16).toUpperCase()}`,
    ivshmemHeaderBytes: B8G_IVSHMEM_HEADER_BYTES,
    dependencies: DISPLAY_KIT_DEPS,
    profiles: TRANSPORT_PROFILES,
    isHardwareCodec: false,
  };
}
