import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { test } from 'node:test';
import { verifyAsync } from '@noble/ed25519';
import { readPass, setSignatureFallback } from '../../core/src/licence.ts';

test('a phone whose browser lacks Ed25519 still checks signatures', async (t) => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const key = publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const body = `ACP1.${Buffer.from(JSON.stringify({ plan: 'PREMIUM' })).toString('base64url')}`;
  const file = `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
  const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' }).toString('base64');

  t.mock.method(crypto.subtle, 'importKey', async () => { throw new DOMException('Unrecognized name.', 'NotSupportedError'); });
  await assert.rejects(readPass(file, key));

  setSignatureFallback((signature, signed, pub) => verifyAsync(signature, signed, pub));
  assert.deepEqual(await readPass(file, key), { plan: 'PREMIUM' });
  assert.equal(await readPass(file, other), null);
  assert.equal(await readPass(file.replace('ACP1.', 'ACP1.A'), key), null);
});
