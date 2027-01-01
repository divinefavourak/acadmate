import { describe, expect, it } from '@jest/globals';
import { createPublicKey } from 'crypto';
import {
  licenceStatus, loadPrivateKey, newKeyPair, newLicenceKey, publicKeyOf, readLicence, readPass, signLicence, signPass, tidyLicenceKey,
} from './licence-file';

const pair = newKeyPair();
const privateKey = loadPrivateKey(pair.privateKey);
const publicKey = createPublicKey({ key: Buffer.from(pair.publicKey, 'base64'), format: 'der', type: 'spki' });

const payload = {
  licenceId: 'l1', activationId: 'a1', school: 'Ọlá Secondary School', computers: 40, machineId: 'pc-0123456789abcdef',
  startsAt: '2027-01-01T00:00:00.000Z', endsAt: '2028-01-01T00:00:00.000Z', graceDays: 14, issuedAt: '2027-01-01T00:00:00.000Z',
};
const file = signLicence(payload, privateKey);

describe('licence file', () => {
  it('reads back with the public key alone', () => {
    expect(readLicence(file, publicKey)).toEqual(payload);
  });

  it('rejects a licence someone edited', () => {
    const [prefix, , signature] = file.split('.');
    const more = Buffer.from(JSON.stringify({ ...payload, computers: 400 })).toString('base64url');
    expect(readLicence(`${prefix}.${more}.${signature}`, publicKey)).toBeNull();
  });

  it('rejects a licence signed with another key', () => {
    expect(readLicence(signLicence(payload, loadPrivateKey(newKeyPair().privateKey)), publicKey)).toBeNull();
  });

  it('rejects anything that is not a licence', () => {
    for (const bad of ['', 'ACL1', 'ACL1..', 'a.b.c', file.slice(0, -4), file.replace('ACL1', 'ACL2')]) {
      expect(readLicence(bad, publicKey)).toBeNull();
    }
  });

  it('keeps licences and student passes apart', () => {
    const pass = signPass({ deviceId: 'd', userId: 'u', name: null, plan: 'FREE', premiumUntil: null, issuedAt: '', validUntil: '' }, privateKey);
    expect(readPass(pass, publicKey)?.deviceId).toBe('d');
    expect(readLicence(pass, publicKey)).toBeNull();
    expect(readLicence(pass.replace('ACP1', 'ACL1'), publicKey)).toBeNull();
    expect(readPass(file, publicKey)).toBeNull();
  });

  it('derives the same public key from the private one', () => {
    expect(readLicence(file, publicKeyOf(privateKey))).toEqual(payload);
  });
});

describe('licence status', () => {
  const on = (date: string, pc = payload.machineId) => licenceStatus(payload, pc, new Date(date));

  it('follows the dates', () => {
    expect(on('2026-12-31T23:59:59Z')).toBe('not-started');
    expect(on('2027-01-01T00:00:00Z')).toBe('active');
    expect(on('2027-12-31T23:59:59Z')).toBe('active');
    expect(on('2028-01-01T00:00:00Z')).toBe('grace');
    expect(on('2028-01-14T23:59:59Z')).toBe('grace');
    expect(on('2028-01-15T00:00:00Z')).toBe('ended');
  });

  it('only works on its own PC', () => {
    expect(on('2027-06-01T00:00:00Z', 'another-pc-0123456789')).toBe('wrong-pc');
  });
});

describe('licence keys', () => {
  it('survive being typed untidily', () => {
    const key = newLicenceKey();
    expect(key).toMatch(/^ACMS(-[A-HJKMNP-Z2-9]{4}){4}$/);
    expect(tidyLicenceKey(` ${key.toLowerCase().replace(/-/g, ' ')} `)).toBe(key);
    expect(tidyLicenceKey(key.replace(/-/g, ''))).toBe(key);
    expect(tidyLicenceKey('')).toBe('');
  });
});
