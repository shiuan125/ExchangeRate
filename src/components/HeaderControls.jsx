import { ElderModeToggle } from './ElderModeToggle';
import { ThemeToggle } from './ThemeToggle';
import { PROMO_HASH } from '../utils/route';

const CALC_ICON = (
  <svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <rect x="3" y="1.5" width="10" height="13" rx="1.6" />
    <rect x="5.2" y="3.7" width="5.6" height="2.6" rx="0.4" />
    <path d="M5.6 8.9h.01M8 8.9h.01M10.4 8.9h.01M5.6 11.6h.01M8 11.6h.01M10.4 11.6h.01" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

/**
 * 右上角控制膠囊：優利試算入口｜大字｜亮／深
 * @param {object} props
 * @param {boolean} [props.promoActive=false] - 目前是否在優利試算頁
 */
export function HeaderControls({ promoActive = false }) {
  return (
    <div className="header-controls">
      <a
        className="promo-link"
        href={PROMO_HASH}
        aria-label="永豐 7 天換匯優利試算"
        title="永豐 7 天換匯優利試算"
        aria-current={promoActive ? 'page' : undefined}
      >
        {CALC_ICON}
        <span className="sr-only">優利試算</span>
      </a>
      <ElderModeToggle />
      <ThemeToggle />
    </div>
  );
}
