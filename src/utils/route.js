/** 永豐 7 天換匯優利試算獨立頁的 URL hash */
export const PROMO_HASH = '#sinopac-promo';

/** URL hash -> 頁面：'promo' 為優利試算頁，其餘一律是匯率看板 */
export function pageFromHash(hash) {
  return hash === PROMO_HASH ? 'promo' : 'rates';
}
