import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSinopacPromo,
  parseDecimal,
  divRoundHalfUp,
  formatScaledBigInt,
  sanitizeInput,
  checkRate,
  checkApr,
  sameDecimal,
  formatTwd,
  formatUsd,
  usdPresetLabel,
} from './sinopacPromo.js';

const calc = (mode, amount, rate, apr = '7.2') => calculateSinopacPromo({ mode, amount, rate, apr });

test('模式 A：100,000 TWD / 32.565、7.2%', () => {
  const r = calc('twd', '100000', '32.565');
  assert.equal(r.valid, true);
  assert.equal(r.actualTwd, 100000);
  assert.equal(r.principalUsd, 3070.78);
  assert.equal(r.interestUsd, 4.3);
  assert.equal(r.totalUsd, 3075.08);
  assert.equal(r.effectiveRate, 32.5195);
  assert.equal(r.rateDiff, 0.0455);
  assert.equal(r.rateDiffSign, 1);
  assert.equal(r.belowTypicalMin, false);
  assert.deepEqual(r.text, {
    actualTwd: 'NT$ 100,000',
    principalUsd: 'US$ 3,070.78',
    interestUsd: 'US$ 4.30',
    totalUsd: 'US$ 3,075.08',
    effectiveRate: '32.5195',
    rateDiffAbs: '0.0455',
  });
});

test('模式 B：3,000 USD × 32.565、7.2%', () => {
  const r = calc('usd', '3000', '32.565');
  assert.equal(r.actualTwd, 97695);
  assert.equal(r.principalUsd, 3000);
  assert.equal(r.interestUsd, 4.2);
  assert.equal(r.totalUsd, 3004.2);
  assert.equal(r.effectiveRate, 32.5195);
  assert.equal(r.rateDiff, 0.0455);
});

test('IEEE 754 防護：100 × 32.035 必須進位為 3204 而非 3203', () => {
  assert.equal(100 * 32.035, 3203.4999999999995); // 證明浮點直接算會出錯
  const r = calc('usd', '100', '32.035');
  assert.equal(r.actualTwd, 3204);
  assert.equal(r.interestUsd, 0.14);
  assert.equal(r.totalUsd, 100.14);
  assert.equal(r.effectiveRate, 31.9952);
  assert.equal(r.rateDiff, 0.0398);
});

test('利息 4.375 四捨五入為 4.38', () => {
  const r = calc('usd', '2500', '32.500', '9');
  assert.equal(r.actualTwd, 81250);
  assert.equal(r.interestUsd, 4.38);
  assert.equal(r.totalUsd, 2504.38);
  assert.equal(r.effectiveRate, 32.4432);
  assert.equal(r.rateDiff, 0.0568);
});

test('以 360 天計息（非 365）', () => {
  const r = calc('usd', '3600', '32.5', '10');
  assert.equal(r.interestUsd, 7);
  assert.equal(r.text.interestUsd, 'US$ 7.00');
});

test('利率敏感度：7.2% 與 8% 匯差可區分', () => {
  const a = calc('twd', '100000', '32.565', '7.2');
  const b = calc('twd', '100000', '32.565', '8');
  assert.equal(a.effectiveRate, 32.5195);
  assert.equal(b.effectiveRate, 32.5144);
  assert.equal(a.rateDiff, 0.0455);
  assert.equal(b.rateDiff, 0.0506);
  assert.equal(b.interestUsd, 4.78);
  assert.equal(b.totalUsd, 3075.56);
});

test('千分位與打字中結尾小數點', () => {
  assert.equal(calc('twd', '100,000', '32.565').actualTwd, 100000);
  const r = calc('usd', '3000', '32.', '7.');
  assert.equal(r.valid, true);
  assert.equal(r.actualTwd, 96000);
  assert.equal(r.interestUsd, 4.08); // 300000 × 7 × 7 / 360000 = 4.0833
});

test('0% 利率合法，利息為 0', () => {
  const r = calc('twd', '100000', '32.565', '0');
  assert.equal(r.valid, true);
  assert.equal(r.interestUsd, 0);
  assert.equal(r.text.interestUsd, 'US$ 0.00');
  assert.equal(r.rateDiffSign, 0);
});

test('極小額進位反超：等效匯率高於賣出匯率，匯差為負', () => {
  const r = calc('usd', '1', '32.565');
  assert.equal(r.valid, true);
  assert.equal(r.interestUsd, 0);
  assert.equal(r.actualTwd, 33);
  assert.equal(r.effectiveRate, 33);
  assert.equal(r.text.effectiveRate, '33.0000');
  assert.equal(r.rateDiff, -0.435);
  assert.equal(r.rateDiffSign, -1);
  assert.equal(r.text.rateDiffAbs, '0.4350'); // 顯示用絕對值，不會出現「便宜 -0.4350」
  assert.equal(r.belowTypicalMin, true);
});

test('非法輸入回傳 valid:false 且不拋例外', () => {
  assert.deepEqual(calc('twd', '', '32.565'), { valid: false, reason: 'empty' });
  assert.deepEqual(calc('twd', '.', '32.565'), { valid: false, reason: 'empty' });
  assert.deepEqual(calc('twd', '100000', ''), { valid: false, reason: 'empty' });
  assert.deepEqual(calc('twd', '100000', '32.565', ''), { valid: false, reason: 'empty' });
  assert.deepEqual(calc('twd', '-100', '32.565'), { valid: false, reason: 'invalid_amount' });
  assert.deepEqual(calc('twd', 'abc', '32.565'), { valid: false, reason: 'invalid_amount' });
  assert.deepEqual(calc('twd', '100000', '0'), { valid: false, reason: 'invalid_rate' });
  assert.deepEqual(calc('twd', '100000', '-32'), { valid: false, reason: 'invalid_rate' });
  assert.deepEqual(calc('twd', '100000', '201'), { valid: false, reason: 'invalid_rate' });
  assert.deepEqual(calc('twd', '100000', '32.565', '150'), { valid: false, reason: 'invalid_apr' });
  assert.deepEqual(calc('twd', '100000', '32.565', '-1'), { valid: false, reason: 'invalid_apr' });
  assert.deepEqual(calc('twd', '0', '32.565'), { valid: false, reason: 'amount_too_small' });
  assert.deepEqual(calc('usd', '0.004', '32.565'), { valid: false, reason: 'amount_too_small' });
  // 美金已達 US$ 0.01，但換算台幣 0.32565 四捨五入為 0 元，仍算太小
  assert.deepEqual(calc('usd', '0.01', '32.565'), { valid: false, reason: 'amount_too_small' });
  // 換算台幣剛好進位到 NT$ 1 即為有效
  assert.equal(calc('usd', '0.02', '32.565').actualTwd, 1);
  assert.equal(calc('twd', '1', '32.5').principalUsd, 0.03);
  assert.equal(calculateSinopacPromo().valid, false);
  assert.equal(calculateSinopacPromo({ mode: 'twd', amount: null, rate: undefined, apr: '7' }).valid, false);
});

test('所有有效結果都不含 NaN', () => {
  const r = calc('usd', '99999999.99', '200', '100');
  assert.equal(r.valid, true);
  for (const v of [r.actualTwd, r.principalUsd, r.interestUsd, r.totalUsd, r.effectiveRate, r.rateDiff]) {
    assert.ok(Number.isFinite(v));
  }
});

test('模式 A 整數台幣換美金後乘回匯率不產生 1 元落差', () => {
  for (const twd of ['1000', '12345', '99999', '100000', '987654']) {
    const a = calc('twd', twd, '32.565');
    const back = calc('usd', a.text.principalUsd.replace(/[^\d.]/g, ''), '32.565');
    assert.equal(back.actualTwd, Number(twd));
  }
});

test('parseDecimal', () => {
  assert.deepEqual(parseDecimal('32.565'), { int: 32565n, scale: 3 });
  assert.deepEqual(parseDecimal('32.'), { int: 32n, scale: 0 });
  assert.deepEqual(parseDecimal('.5'), { int: 5n, scale: 1 });
  assert.deepEqual(parseDecimal('100,000'), { int: 100000n, scale: 0 });
  assert.equal(parseDecimal(''), null);
  assert.equal(parseDecimal('.'), null);
  assert.equal(parseDecimal('-1'), null);
  assert.equal(parseDecimal('1e-7'), null);
  assert.equal(parseDecimal(NaN), null);
  assert.equal(parseDecimal(null), null);
});

test('divRoundHalfUp 與 formatScaledBigInt', () => {
  assert.equal(divRoundHalfUp(5n, 2n), 3n);
  assert.equal(divRoundHalfUp(4n, 3n), 1n);
  assert.equal(divRoundHalfUp(0n, 7n), 0n);
  assert.deepEqual(formatScaledBigInt(307078n, 2), { text: '3070.78', value: 3070.78 });
  assert.deepEqual(formatScaledBigInt(5n, 2), { text: '0.05', value: 0.05 });
  assert.deepEqual(formatScaledBigInt(42n, 0), { text: '42', value: 42 });
});

test('sanitizeInput：全形、千分位、格式限制', () => {
  assert.equal(sanitizeInput('１００，０００', 'twd'), '100000');
  assert.equal(sanitizeInput('100,000', 'twd'), '100000');
  assert.equal(sanitizeInput(' 32．565 ', 'rate'), '32.565');
  assert.equal(sanitizeInput('', 'twd'), '');
  assert.equal(sanitizeInput('12345678901', 'twd'), null); // 超過 10 位
  assert.equal(sanitizeInput('1.5', 'twd'), null);
  assert.equal(sanitizeInput('-5', 'usd'), null);
  assert.equal(sanitizeInput('abc', 'usd'), null);
  assert.equal(sanitizeInput('1.234', 'usd'), null);
  assert.equal(sanitizeInput('1.23', 'usd'), '1.23');
  assert.equal(sanitizeInput('32.', 'rate'), '32.');
  assert.equal(sanitizeInput('32.12345', 'rate'), null);
  assert.equal(sanitizeInput('1.2.3', 'apr'), null);
  assert.equal(sanitizeInput('7.25', 'apr'), '7.25');
  assert.equal(sanitizeInput(5, 'apr'), null);
});

test('checkRate / checkApr', () => {
  assert.equal(checkRate(''), 'empty');
  assert.equal(checkRate('0.5'), 'invalid');
  assert.equal(checkRate('1'), 'ok');
  assert.equal(checkRate('200'), 'ok');
  assert.equal(checkRate('200.0001'), 'invalid');
  assert.equal(checkApr('0'), 'ok');
  assert.equal(checkApr('100'), 'ok');
  assert.equal(checkApr('100.01'), 'invalid');
  assert.equal(checkApr('.'), 'empty');
});

test('sameDecimal 與格式化', () => {
  assert.equal(sameDecimal('8.0', '8'), true);
  assert.equal(sameDecimal('7.20', '7.2'), true);
  assert.equal(sameDecimal('7.2', '7'), false);
  assert.equal(sameDecimal('', '8'), false);
  assert.equal(formatTwd(1234567n), 'NT$ 1,234,567');
  assert.equal(formatUsd(5n), 'US$ 0.05');
  assert.equal(formatUsd(1000000n), 'US$ 10,000.00');
  assert.equal(usdPresetLabel('10000'), '$10,000');
});
