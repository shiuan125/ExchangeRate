import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROMO_HASH, pageFromHash } from './route.js';
import { bankFromHash } from './bank.js';

test('#sinopac-promo 對應優利試算頁', () => {
  assert.equal(PROMO_HASH, '#sinopac-promo');
  assert.equal(pageFromHash('#sinopac-promo'), 'promo');
});

test('其他 hash 都是匯率看板', () => {
  for (const h of ['', '#', '#sinopac', '#SINOPAC-PROMO', '#sinopac-promo2', undefined]) {
    assert.equal(pageFromHash(h), 'rates', `hash ${h}`);
  }
});

test('優利試算頁 hash 不會被誤判為永豐匯率頁', () => {
  assert.equal(bankFromHash('#sinopac-promo'), 'cathay');
});
