import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  cidrContains,
  coveringPrefixes,
  formatCidr,
  hostPrefix,
  isPrivate,
  normalizeIp,
  parseCidr,
  parseIp,
  type Cidr,
  type Ip,
} from '../utils/ip.ts';

function ip(text: string): Ip {
  const parsed = parseIp(text);
  assert.ok(parsed, `expected ${text} to parse`);
  return parsed;
}

function cidr(text: string): Cidr {
  const parsed = parseCidr(text);
  assert.ok(parsed, `expected ${text} to parse`);
  return parsed;
}

test('addresses parse with the right kind', () => {
  assert.equal(ip('1.2.3.4').kind(), 'ipv4');
  assert.equal(ip('255.255.255.255').kind(), 'ipv4');
  assert.equal(ip('2001:db8::1').kind(), 'ipv6');
});

test('IPv4 normalises to itself', () => {
  assert.equal(normalizeIp('192.0.2.1'), '192.0.2.1');
  assert.equal(normalizeIp(' 192.0.2.1 '), '192.0.2.1');
});

test('IPv6 normalises to RFC 5952', () => {
  assert.equal(normalizeIp('2001:DB8::1'), '2001:db8::1');
  assert.equal(normalizeIp('2001:0db8:0000:0000:0000:0000:0000:0001'), '2001:db8::1');
  assert.equal(normalizeIp('[2606:4700:4700::1111]'), '2606:4700:4700::1111');
  assert.equal(normalizeIp('::'), '::');
  assert.equal(normalizeIp('::1'), '::1');
  assert.equal(normalizeIp('fe80::'), 'fe80::');
  // A single zero group is not compressed.
  assert.equal(normalizeIp('2001:db8:0:1:1:1:1:1'), '2001:db8:0:1:1:1:1:1');
  // Longest zero run wins; on a tie, the first one.
  assert.equal(normalizeIp('2001:0:0:1:0:0:0:1'), '2001:0:0:1::1');
  assert.equal(normalizeIp('2001:db8:0:0:1:0:0:1'), '2001:db8::1:0:0:1');
});

test('IPv4-mapped IPv6 becomes plain IPv4', () => {
  assert.equal(ip('::ffff:1.1.1.1').kind(), 'ipv4');
  assert.equal(normalizeIp('::FFFF:1.1.1.1'), '1.1.1.1');
  assert.equal(normalizeIp('::ffff:101:101'), '1.1.1.1');
  assert.equal(normalizeIp('[::ffff:1.1.1.1]'), '1.1.1.1');
});

test('garbage is rejected', () => {
  for (const text of [
    '',
    'example.com',
    '1.2.3',
    '1.2.3.4.5',
    '256.1.1.1',
    '01.2.3.4',
    '1.2.3.-4',
    '1::2::3',
    ':::',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::',
    '12345::',
    'g::1',
    '1.2.3.4::',
    'fe80::1%eth0',
  ]) {
    assert.equal(parseIp(text), null, `expected ${JSON.stringify(text)} to be rejected`);
  }
});

test('CIDR parses and clears host bits', () => {
  assert.equal(formatCidr(cidr('104.16.0.0/13')), '104.16.0.0/13');
  assert.equal(formatCidr(cidr('1.2.3.4/24')), '1.2.3.0/24');
  assert.equal(formatCidr(cidr('2606:4700:4700::1111/48')), '2606:4700:4700::/48');
  assert.equal(formatCidr(cidr('0.0.0.0/0')), '0.0.0.0/0');
  assert.equal(formatCidr(cidr('::/0')), '::/0');
});

test('bad CIDR is rejected', () => {
  for (const text of ['1.2.3.4', '1.2.3.4/33', '::/129', '1.2.3.4/', '1.2.3.4/x', '1.2.3.4/8/8']) {
    assert.equal(parseCidr(text), null, `expected ${JSON.stringify(text)} to be rejected`);
  }
});

test('cidrContains matches by prefix and version', () => {
  assert.ok(cidrContains(cidr('104.16.0.0/13'), ip('104.22.2.1')));
  assert.ok(!cidrContains(cidr('104.16.0.0/13'), ip('104.24.0.1')));
  assert.ok(cidrContains(cidr('1.1.1.0/24'), ip('::ffff:1.1.1.1')));
  assert.ok(cidrContains(cidr('2606:4700::/32'), ip('2606:4700:4700::1111')));
  assert.ok(cidrContains(cidr('0.0.0.0/0'), ip('8.8.8.8')));
  assert.ok(cidrContains(cidr('8.8.8.8/32'), ip('8.8.8.8')));
  assert.ok(!cidrContains(cidr('8.8.8.8/32'), ip('8.8.8.9')));
  // ::/0 is IPv6 only, IPv4 never matches it.
  assert.ok(!cidrContains(cidr('::/0'), ip('8.8.8.8')));
});

test('isPrivate covers local ranges and their edges', () => {
  for (const text of [
    '10.0.0.1',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '127.0.0.1',
    '169.254.1.1',
    '100.64.0.1',
    '100.127.255.255',
    '::1',
    'fd00::1',
    'fe80::1',
    '::ffff:192.168.1.1',
  ]) {
    assert.ok(isPrivate(ip(text)), `expected ${text} to be local`);
  }
  for (const text of ['172.32.0.1', '100.128.0.1', '8.8.8.8', '1.1.1.1', '2606:4700::1111', 'fec0::1']) {
    assert.ok(!isPrivate(ip(text)), `expected ${text} to be public`);
  }
});

test('coveringPrefixes lists every containing prefix, longest first', () => {
  const v4 = coveringPrefixes(ip('1.2.3.4'));
  assert.equal(v4.length, 33);
  assert.deepEqual(v4.slice(0, 4), ['1.2.3.4/32', '1.2.3.4/31', '1.2.3.4/30', '1.2.3.0/29']);
  assert.ok(v4.includes('1.2.3.0/24'));
  assert.equal(v4.at(-1), '0.0.0.0/0');

  const v6 = coveringPrefixes(ip('2606:4700:4700::1111'));
  assert.equal(v6.length, 129);
  assert.equal(v6[0], '2606:4700:4700::1111/128');
  assert.ok(v6.includes('2606:4700:4700::/48'));
  assert.equal(v6.at(-1), '::/0');
});

test('hostPrefix is the single-address prefix', () => {
  assert.equal(hostPrefix(ip('1.2.3.4')), '1.2.3.4/32');
  assert.equal(hostPrefix(ip('::ffff:1.2.3.4')), '1.2.3.4/32');
  assert.equal(hostPrefix(ip('2001:DB8::1')), '2001:db8::1/128');
});
