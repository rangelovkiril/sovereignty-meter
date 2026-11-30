import { test } from 'node:test';
import assert from 'node:assert/strict';

import { holderName, operatorClass } from '#/utils/rules/operators.ts';

test('known ASNs get their class, everything else is other', () => {
  assert.equal(operatorClass(16509), 'hyperscaler');
  assert.equal(operatorClass(13335), 'cdn');
  assert.equal(operatorClass(24940), 'hosting');
  assert.equal(operatorClass(8866), 'local-isp');
  assert.equal(operatorClass(64512), 'other'); // private-use ASN
});

test('holder name drops the AS name in every RIR format', () => {
  // ARIN / APNIC: "<AS name> - <holder>"
  assert.equal(holderName('CLOUDFLARENET - Cloudflare, Inc.'), 'Cloudflare, Inc.');
  assert.equal(holderName('AKAMAI-LINODE-AP - Akamai Connected Cloud'), 'Akamai Connected Cloud');
  // RIPE NCC: "<AS name> <holder>"
  assert.equal(holderName('HETZNER-AS Hetzner Online GmbH'), 'Hetzner Online GmbH');
  assert.equal(holderName('AS12876 Scaleway SAS'), 'Scaleway SAS');
  assert.equal(holderName('GCORE G-Core Labs S.A.'), 'G-Core Labs S.A.');
});

test('holder name keeps a " - " that belongs to the holder', () => {
  assert.equal(holderName('EXAMPLE-AS Foo - Bar Ltd'), 'Foo - Bar Ltd');
});

test('holder name edge cases', () => {
  assert.equal(holderName(null), null);
  assert.equal(holderName(''), null);
  assert.equal(holderName('   '), null);
  assert.equal(holderName('LONEWORD'), 'LONEWORD');
  assert.equal(holderName('  HETZNER-AS   Hetzner Online GmbH  '), 'Hetzner Online GmbH');
});
