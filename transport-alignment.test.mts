import assert from 'node:assert/strict';
import test from 'node:test';
import {
  B8G_IVSHMEM_HEADER_BYTES,
  B8G_IVSHMEM_MAGIC,
  authorizeTransportSession,
  describeAlignmentPlan,
  sha256Hex,
  verifyArtifactSha256,
} from './transport-alignment.mts';

test('describeAlignmentPlan pins real SemVer-Triplets and ivshmem layout', () => {
  const plan = describeAlignmentPlan();
  assert.equal(B8G_IVSHMEM_MAGIC, 0x53485649);
  assert.equal(B8G_IVSHMEM_HEADER_BYTES, 64);
  assert.equal(plan.isHardwareCodec, false);
  assert.equal(plan.dependencies.length, 3);
  assert.ok(plan.dependencies.some((d) => d.repo === 'awesome-os/UGDF'));
  assert.ok(plan.dependencies.some((d) => d.repo === 'awesome-os/Osmium'));
  assert.equal(plan.profiles['local-ivshmem'].zeroCopy, true);
  assert.equal(plan.profiles['local-ivshmem'].codecRequired, false);
  assert.equal(plan.profiles['web-rtc-https'].encryption, 'https-tls-1.3+webrtc-dtls-srtp');
});

test('authorizeTransportSession gates ivshmem epoch, native mTLS signing, and scopes', () => {
  const badEpoch = authorizeTransportSession({
    profile: 'local-ivshmem',
    requestedScopes: ['display.view'],
    grantedScopes: ['display.view'],
    capabilityEpoch: 1,
    expectedEpoch: 2,
  });
  assert.equal(badEpoch.allowed, false);
  assert.match(badEpoch.reason ?? '', /capabilityEpoch/);

  const goodEpoch = authorizeTransportSession({
    profile: 'local-ivshmem',
    requestedScopes: ['display.view', 'input.send'],
    grantedScopes: ['display.view'],
    capabilityEpoch: 7,
    expectedEpoch: 7,
  });
  assert.equal(goodEpoch.allowed, true);
  assert.deepEqual(goodEpoch.effectiveScopes, ['display.view']);
  assert.equal(goodEpoch.isHardwareCodec, false);

  const unsignedMtls = authorizeTransportSession({
    profile: 'native-mtls',
    requestedScopes: ['display.view'],
    grantedScopes: ['display.view'],
    binaryTriplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    expectedTriplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    signatureVerified: false,
  });
  assert.equal(unsignedMtls.allowed, false);
  assert.match(unsignedMtls.reason ?? '', /signature/);

  const badPin = authorizeTransportSession({
    profile: 'native-mtls',
    requestedScopes: ['display.view'],
    grantedScopes: ['display.view'],
    binaryTriplet: '0.0.0-t00000000.00000000.00000000.0',
    expectedTriplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    signatureVerified: true,
  });
  assert.equal(badPin.allowed, false);
  assert.match(badPin.reason ?? '', /pin mismatch/);

  const goodMtls = authorizeTransportSession({
    profile: 'native-mtls',
    requestedScopes: ['display.view', 'clipboard.ask'],
    grantedScopes: ['display.view', 'clipboard.ask'],
    binaryTriplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    expectedTriplet: '0.0.0-t60bf55eb.a324f024.6ebcd7f7.0',
    signatureVerified: true,
  });
  assert.equal(goodMtls.allowed, true);

  const noScopes = authorizeTransportSession({
    profile: 'web-rtc-https',
    requestedScopes: ['input.send'],
    grantedScopes: ['display.view'],
  });
  assert.equal(noScopes.allowed, false);
});

test('verifyArtifactSha256 validates digests and rejects malformed hex', async () => {
  const bytes = new TextEncoder().encode('awesome-os-win-omarchy');
  const digest = await sha256Hex(bytes);
  const ok = await verifyArtifactSha256(bytes, digest);
  assert.equal(ok.ok, true);

  const bad = await verifyArtifactSha256(bytes, '0'.repeat(64));
  assert.equal(bad.ok, false);

  await assert.rejects(() => verifyArtifactSha256(bytes, 'not-a-sha'), /Invalid expected SHA-256/);
});
