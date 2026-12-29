/* SPDX-License-Identifier: BSD-3-Clause */
/**
 * win-omarchy.mts — Standalone BlastTriplet CAS Launcher for Win-Omarchy.
 *
 * Reflects pinned Win-Omarchy binaries in local `.awesome-oci/` first,
 * pulls missing artifacts from `awesome-os/win-omarchy` / `awesome-os/awesome-oci`,
 * optionally enforces fail-closed SHA-256 verification (`--verify-sha256=<hex>`),
 * and launches `b8g-display-win32.exe`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import {
  DISPLAY_KIT_DEPS,
  describeAlignmentPlan,
  verifyArtifactSha256,
} from './transport-alignment.mts';

export const WIN_OMARCHY_STACK = Object.freeze({
  label: 'awesome-os/lo@win64',
  triplet: 'b695c79c6fbc.8d5617aa68d7.76e8b25766b6',
  semverTriplet: '0.0.0-tb695c79c.8d5617aa.76e8b257.0',
  releaseZip: 'https://github.com/awesome-os/win-omarchy/releases/latest/download/win-omarchy-win64.zip',
  casBase: 'https://github.com/awesome-os/awesome-oci/releases/download',
  dependencies: DISPLAY_KIT_DEPS,
});

const binDir = resolve(process.env.LOCALAPPDATA ?? '.', 'WinOmarchy');
const dispExe = join(binDir, 'b8g-display-win32.exe');

if (process.argv.includes('--info')) {
  console.log(JSON.stringify(WIN_OMARCHY_STACK, null, 2));
  process.exit(0);
}

if (process.argv.includes('--plan')) {
  console.log(JSON.stringify(describeAlignmentPlan(), null, 2));
  process.exit(0);
}

const shaArg = process.argv.find((a) => a.startsWith('--verify-sha256='));
const expectedSha256 = shaArg ? shaArg.slice('--verify-sha256='.length) : null;

if (!existsSync(dispExe)) {
  mkdirSync(binDir, { recursive: true });
  const zipPath = join(binDir, 'win-omarchy-win64.zip');
  console.log(`[win-omarchy] Pulling ${WIN_OMARCHY_STACK.semverTriplet} from GitHub Releases...`);
  const res = await fetch(WIN_OMARCHY_STACK.releaseZip, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${WIN_OMARCHY_STACK.releaseZip}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (expectedSha256) {
    const check = await verifyArtifactSha256(bytes, expectedSha256);
    if (!check.ok) {
      throw new Error(`SHA-256 mismatch: expected=${check.expected} actual=${check.actual}`);
    }
    console.log(`[win-omarchy] SHA-256 verified: ${check.actual}`);
  }
  writeFileSync(zipPath, bytes);
  execFileSync('pwsh', ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath}' -DestinationPath '${binDir}' -Force`], { stdio: 'inherit' });
} else if (expectedSha256) {
  const bytes = new Uint8Array(readFileSync(dispExe));
  const check = await verifyArtifactSha256(bytes, expectedSha256);
  if (!check.ok) {
    throw new Error(`SHA-256 mismatch on ${dispExe}: expected=${check.expected} actual=${check.actual}`);
  }
  console.log(`[win-omarchy] SHA-256 verified on existing binary: ${check.actual}`);
}

const passArgs = process.argv.slice(2).filter((a) => !a.startsWith('--verify-sha256='));
spawn(dispExe, passArgs, { cwd: binDir, detached: true, stdio: 'ignore' }).unref();
console.log(`[win-omarchy] Launched ${dispExe} (triplet=${WIN_OMARCHY_STACK.semverTriplet})`);
