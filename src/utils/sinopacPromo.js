/**
 * 永豐 7 天美金換匯優利定存試算（純函式，零 React／Firebase 依賴）
 * 所有進位都以 BigInt 在整數域完成，避開 IEEE 754 浮點誤差（例如 100 * 32.035 = 3203.4999999999995）。
 */

export const PROMO_DAYS = 7;
export const YEAR_BASIS = 360;

export const DEFAULT_TWD = '100000';
export const TWD_PRESETS = ['50000', '100000', '300000', '500000'];
export const TWD_PRESET_LABELS = { 50000: '5萬', 100000: '10萬', 300000: '30萬', 500000: '50萬' };

export const DEFAULT_USD = '3000';
export const USD_PRESETS = ['1000', '3000', '5000', '10000'];

export const DEFAULT_APR = '7.2';
export const APR_PRESETS = ['11', '7.7', '7.2', '8'];

/** 低於此美金本金時提醒最低起存門檻（不阻擋試算） */
export const TYPICAL_MIN_USD = 100;

const RATE_MIN = 1;
const RATE_MAX = 200;
const APR_MIN = 0;
const APR_MAX = 100;

/** 各欄位允許的輸入格式（清理後） */
const INPUT_PATTERNS = {
  twd: /^\d{0,10}$/,
  usd: /^\d{0,8}(\.\d{0,2})?$/,
  rate: /^\d{0,3}(\.\d{0,4})?$/,
  apr: /^\d{0,3}(\.\d{0,2})?$/,
};

/**
 * 清理使用者輸入：全形數字／句點轉半形、移除千分位逗號與空白，再依欄位格式驗證。
 * 格式不合（含負號、英文字母、多個小數點、位數超過）回傳 null，呼叫端應保留原值不吃字。
 * @param {string} raw
 * @param {'twd' | 'usd' | 'rate' | 'apr'} kind
 * @returns {string | null}
 */
export function sanitizeInput(raw, kind) {
  if (typeof raw !== 'string') return null;
  const pattern = INPUT_PATTERNS[kind];
  if (!pattern) return null;
  const cleaned = raw
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[．。]/g, '.')
    .replace(/[,，\s]/g, '');
  return pattern.test(cleaned) ? cleaned : null;
}

/**
 * 將非負十進位數字字串轉為 { int: bigint, scale: number }
 * 例："32.565" -> { int: 32565n, scale: 3 }；"32." -> { int: 32n, scale: 0 }；".5" -> { int: 5n, scale: 1 }
 * 空字串、僅 "."、負數、非數字回傳 null。
 */
export function parseDecimal(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return null;
  if (typeof raw === 'number' && !Number.isFinite(raw)) return null;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (!/^(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
  const [intPart, fracRaw = ''] = cleaned.split('.');
  return {
    int: BigInt((intPart || '0') + fracRaw),
    scale: fracRaw.length,
  };
}

/**
 * 正整數有理數除法並執行標準「四捨五入（Round Half-Up）」：round(numerator / denominator)
 * 條件：numerator >= 0n, denominator > 0n
 */
export function divRoundHalfUp(numerator, denominator) {
  const quot = numerator / denominator;
  const rem = numerator % denominator;
  return rem * 2n >= denominator ? quot + 1n : quot;
}

/**
 * 將已縮放 10^decimals 倍的非負 BigInt 轉為固定小數位字串與 Number
 * 例：(307078n, 2) -> { text: "3070.78", value: 3070.78 }
 */
export function formatScaledBigInt(scaled, decimals) {
  const str = scaled.toString().padStart(decimals + 1, '0');
  if (decimals === 0) return { text: str, value: Number(str) };
  const text = `${str.slice(0, -decimals)}.${str.slice(-decimals)}`;
  return { text, value: Number(text) };
}

const pow10 = (n) => 10n ** BigInt(n);

/** 判斷十進位值 d 是否落在 [min, max]（min、max 為整數） */
function inRange(d, min, max) {
  const unit = pow10(d.scale);
  return d.int >= BigInt(min) * unit && d.int <= BigInt(max) * unit;
}

function isBlank(raw) {
  if (raw == null) return true;
  const s = String(raw).replace(/,/g, '').trim();
  return s === '' || s === '.';
}

/**
 * 解析一次並檢查範圍，同時回傳狀態與解析結果，避免呼叫端重複解析
 * @returns {{ status: 'empty' } | { status: 'invalid' } | { status: 'ok', value: { int: bigint, scale: number } }}
 */
function parseInRange(raw, min, max) {
  if (isBlank(raw)) return { status: 'empty' };
  const d = parseDecimal(raw);
  if (!d || !inRange(d, min, max)) return { status: 'invalid' };
  return { status: 'ok', value: d };
}

/**
 * 檢查賣出匯率欄位：'empty' 空白、'invalid' 非數字或超出 1 ~ 200、'ok' 合法
 * @returns {'empty' | 'invalid' | 'ok'}
 */
export function checkRate(raw) {
  return parseInRange(raw, RATE_MIN, RATE_MAX).status;
}

/**
 * 檢查年利率欄位：0% 合法，超出 0 ~ 100 或非數字為 'invalid'
 * @returns {'empty' | 'invalid' | 'ok'}
 */
export function checkApr(raw) {
  return parseInRange(raw, APR_MIN, APR_MAX).status;
}

/**
 * 永豐 7 天美金換匯優利定存試算
 * @param {object} input
 * @param {'twd' | 'usd'} input.mode - 'twd' 指定台幣金額（模式 A）；'usd' 指定美元金額（模式 B）
 * @param {string} input.amount - 台幣或美元金額字串
 * @param {string} input.rate - 美金即期賣出匯率字串
 * @param {string} input.apr - 優利年利率（%）字串
 */
export function calculateSinopacPromo({ mode, amount, rate, apr } = {}) {
  if (mode !== 'twd' && mode !== 'usd') return { valid: false, reason: 'invalid_mode' };
  if (isBlank(amount) || isBlank(rate) || isBlank(apr)) return { valid: false, reason: 'empty' };
  const rateParsed = parseInRange(rate, RATE_MIN, RATE_MAX);
  if (rateParsed.status !== 'ok') return { valid: false, reason: 'invalid_rate' };
  const aprParsed = parseInRange(apr, APR_MIN, APR_MAX);
  if (aprParsed.status !== 'ok') return { valid: false, reason: 'invalid_apr' };
  const amt = parseDecimal(amount);
  if (!amt) return { valid: false, reason: 'invalid_amount' };

  const r = rateParsed.value;
  const a = aprParsed.value;

  let actualTwdInt;
  let principalUsdCents;
  if (mode === 'twd') {
    actualTwdInt = divRoundHalfUp(amt.int, pow10(amt.scale));
    principalUsdCents = divRoundHalfUp(actualTwdInt * pow10(r.scale + 2), r.int);
  } else {
    principalUsdCents = divRoundHalfUp(amt.int * 100n, pow10(amt.scale));
    actualTwdInt = divRoundHalfUp(principalUsdCents * r.int, pow10(2 + r.scale));
  }
  if (actualTwdInt === 0n || principalUsdCents === 0n) {
    return { valid: false, reason: 'amount_too_small' };
  }

  // 本金 × 年利率% × 7 / 360，換成美分一次除完
  const interestUsdCents = divRoundHalfUp(
    principalUsdCents * a.int * BigInt(PROMO_DAYS),
    BigInt(YEAR_BASIS) * 100n * pow10(a.scale),
  );
  const totalUsdCents = principalUsdCents + interestUsdCents;

  const effectiveRateScaled4 = divRoundHalfUp(actualTwdInt * 100n * 10000n, totalUsdCents);
  const sellRateScaled4 = divRoundHalfUp(r.int * 10000n, pow10(r.scale));
  const rateDiffScaled4 = sellRateScaled4 - effectiveRateScaled4;
  const diffAbs = rateDiffScaled4 < 0n ? -rateDiffScaled4 : rateDiffScaled4;
  const diffSign = rateDiffScaled4 > 0n ? 1 : rateDiffScaled4 < 0n ? -1 : 0;

  const principal = formatScaledBigInt(principalUsdCents, 2);
  const diff = formatScaledBigInt(diffAbs, 4);

  return {
    valid: true,
    mode,
    actualTwd: Number(actualTwdInt),
    principalUsd: principal.value,
    interestUsd: formatScaledBigInt(interestUsdCents, 2).value,
    totalUsd: formatScaledBigInt(totalUsdCents, 2).value,
    sellRate: formatScaledBigInt(sellRateScaled4, 4).value,
    effectiveRate: formatScaledBigInt(effectiveRateScaled4, 4).value,
    /** 正值 = 等效較便宜；負值 = 因小額進位等效較貴 */
    rateDiff: diffSign * diff.value,
    rateDiffSign: diffSign,
    belowTypicalMin: principalUsdCents < BigInt(TYPICAL_MIN_USD) * 100n,
    text: {
      actualTwd: formatTwd(actualTwdInt),
      principalUsd: formatUsd(principalUsdCents),
      interestUsd: formatUsd(interestUsdCents),
      totalUsd: formatUsd(totalUsdCents),
      effectiveRate: formatScaledBigInt(effectiveRateScaled4, 4).text,
      rateDiffAbs: diff.text,
    },
  };
}

/** 整數字串加千分位 */
function groupThousands(intStr) {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 台幣整數（bigint 或可轉整數的值）→ "NT$ 100,000" */
export function formatTwd(value) {
  return `NT$ ${groupThousands(BigInt(value).toString())}`;
}

/** 美分整數（bigint）→ "US$ 3,070.78" */
export function formatUsd(cents) {
  const { text } = formatScaledBigInt(BigInt(cents), 2);
  const [intPart, frac] = text.split('.');
  return `US$ ${groupThousands(intPart)}.${frac}`;
}

/** 快捷按鈕亮起判斷：以數值比較，讓 "8.0" 也能對上 "8" */
export function sameDecimal(a, b) {
  const x = parseDecimal(a);
  const y = parseDecimal(b);
  if (!x || !y) return false;
  const scale = Math.max(x.scale, y.scale);
  return x.int * pow10(scale - x.scale) === y.int * pow10(scale - y.scale);
}

/** 美元快捷按鈕標籤 "$3,000" */
export function usdPresetLabel(value) {
  return `$${groupThousands(String(value))}`;
}
