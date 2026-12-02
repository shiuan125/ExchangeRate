import { useEffect, useMemo, useState } from 'react';
import { formatRate } from '../utils/format';
import {
  APR_PRESETS,
  DEFAULT_APR,
  DEFAULT_TWD,
  DEFAULT_USD,
  PROMO_DAYS,
  TWD_PRESETS,
  TWD_PRESET_LABELS,
  USD_PRESETS,
  YEAR_BASIS,
  calculateSinopacPromo,
  checkApr,
  checkRate,
  sameDecimal,
  sanitizeInput,
  usdPresetLabel,
} from '../utils/sinopacPromo';

const DASH = '—';

const APR_STORAGE_KEY = 'sinopac-promo-apr';

/** 讀回上次輸入的年利率；不合法、讀不到（無痕模式）就用預設值 */
function loadApr() {
  try {
    const saved = localStorage.getItem(APR_STORAGE_KEY);
    if (saved && sanitizeInput(saved, 'apr') === saved && checkApr(saved) === 'ok') return saved;
  } catch { /* private mode */ }
  return DEFAULT_APR;
}

/** 匯差徽章：依正負號切換語意，絕不顯示「便宜 -0.4350 元」 */
function DiffBadge({ result, isRateCustom }) {
  if (!result.valid) return null;
  const amount = result.text.rateDiffAbs;
  if (result.rateDiffSign > 0) {
    return (
      <span className="promo-diff-badge promo-diff-badge--save num">
        ▼ {isRateCustom ? '較設定匯率' : '較牌告'}便宜 {amount} 元
      </span>
    );
  }
  if (result.rateDiffSign < 0) {
    return (
      <span className="promo-diff-badge promo-diff-badge--loss num">
        ▲ 因小額進位影響，等效貴了 {amount} 元
      </span>
    );
  }
  return <span className="promo-diff-badge promo-diff-badge--flat">與換匯匯率持平</span>;
}

function ResultItem({ label, value, accent = false }) {
  return (
    <div className="promo-grid-item">
      <span className="eyebrow">{label}</span>
      <span className={`promo-grid-value num${accent ? ' promo-grid-value--accent' : ''}`}>{value}</span>
    </div>
  );
}

/**
 * 永豐 7 天美金換匯優利定存試算
 * @param {object} props
 * @param {number | null} props.liveSpotSell - 永豐美金即期賣出匯率（載入中或失敗時為 null）
 * @param {string | null} [props.boardTime] - 報價時間字串
 * @param {boolean} [props.loading=false] - 即時匯率是否初次載入中
 */
export function SinopacPromoCalc({ liveSpotSell, boardTime = null, loading = false }) {
  const [mode, setMode] = useState('twd');
  const [twdInput, setTwdInput] = useState(DEFAULT_TWD);
  const [usdInput, setUsdInput] = useState(DEFAULT_USD);
  // null = 跟隨即時牌告；字串 = 使用者手動微調（背景輪詢不覆蓋）
  const [customRateInput, setCustomRateInput] = useState(null);
  const [aprInput, setAprInput] = useState(loadApr);

  const hasLive = Number.isFinite(liveSpotSell) && liveSpotSell > 0;
  const liveRateText = hasLive ? formatRate(liveSpotSell, 'USD', 'sinopac') : null;
  const isRateCustom = customRateInput !== null;
  const rateInput = isRateCustom ? customRateInput : (liveRateText ?? '');
  const amountInput = mode === 'twd' ? twdInput : usdInput;

  const result = useMemo(
    () => calculateSinopacPromo({ mode, amount: amountInput, rate: rateInput, apr: aprInput }),
    [mode, amountInput, rateInput, aprInput],
  );

  const rateStatus = checkRate(rateInput);
  const aprStatus = checkApr(aprInput);

  // 只記住合法的年利率，輸入到一半（空白、超出範圍）不覆蓋上次的值
  useEffect(() => {
    if (aprStatus !== 'ok') return;
    try { localStorage.setItem(APR_STORAGE_KEY, aprInput); } catch { /* private mode */ }
  }, [aprInput, aprStatus]);

  const liveFailed = !hasLive && !loading;
  // reason 只存在於 valid:false 分支，先收斂型別再讀
  const amountTooSmall = !result.valid && result.reason === 'amount_too_small';
  const amountHintId = amountTooSmall ? 'promo-amount-hint' : undefined;

  /** 只接受符合格式的輸入，不合法字元直接擋掉，維持原值 */
  const bind = (kind, setter) => (e) => {
    const next = sanitizeInput(e.target.value, kind);
    if (next !== null) setter(next);
  };

  let sourceLabel;
  if (hasLive) sourceLabel = `即時牌告 ${liveRateText}`;
  else if (loading) sourceLabel = '載入即時匯率中…';
  else sourceLabel = '無法取得即時匯率';

  const v = (key) => (result.valid ? result.text[key] : DASH);

  return (
    <section>
      <h2 className="section-title">永豐 {PROMO_DAYS} 天美金換匯優利定存</h2>
      <div className="card promo-card">
        <div className="promo-header">
          <div className="card-title promo-card-title">
            <span className="card-code">USD</span>
            <span className="card-name">換匯定存試算</span>
          </div>
          <span
            className={`promo-rate-source${hasLive ? ' num' : ''}`}
            title={boardTime ? `報價時間 ${boardTime}` : undefined}
          >
            {sourceLabel}
          </span>
        </div>

        <div className="promo-body">
          <div className="segment promo-segment" role="group" aria-label="試算方式">
            <button type="button" aria-pressed={mode === 'twd'} onClick={() => setMode('twd')}>
              依台幣試算 (TWD)
            </button>
            <button type="button" aria-pressed={mode === 'usd'} onClick={() => setMode('usd')}>
              依美金試算 (USD)
            </button>
          </div>

          {mode === 'twd' ? (
            <div className="promo-field">
              <label className="eyebrow" htmlFor="promo-twd">投入台幣金額</label>
              <div className="promo-input-wrap">
                <input
                  id="promo-twd"
                  className="promo-input num"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={twdInput}
                  placeholder="例如 100000"
                  onChange={bind('twd', setTwdInput)}
                  aria-describedby={amountHintId}
                />
                <span className="promo-unit">TWD</span>
              </div>
              <div className="promo-presets" role="group" aria-label="快捷台幣金額">
                {TWD_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="promo-chip num"
                    aria-pressed={sameDecimal(twdInput, p)}
                    onClick={() => setTwdInput(p)}
                  >
                    {TWD_PRESET_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="promo-field">
              <label className="eyebrow" htmlFor="promo-usd">換匯美金金額</label>
              <div className="promo-input-wrap">
                <input
                  id="promo-usd"
                  className="promo-input num"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={usdInput}
                  placeholder="例如 3000"
                  onChange={bind('usd', setUsdInput)}
                  aria-describedby={amountHintId}
                />
                <span className="promo-unit">USD</span>
              </div>
              <div className="promo-presets" role="group" aria-label="快捷美金金額">
                {USD_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="promo-chip num"
                    aria-pressed={sameDecimal(usdInput, p)}
                    onClick={() => setUsdInput(p)}
                  >
                    {usdPresetLabel(p)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {amountTooSmall && (
            <p className="promo-hint" id="promo-amount-hint">請輸入有效換匯金額（換算後至少需達 NT$ 1 及 US$ 0.01）</p>
          )}

          <div className="promo-params">
            <div className="promo-field">
              <label className="eyebrow" htmlFor="promo-rate">賣出即期匯率</label>
              <div className={`promo-input-wrap${rateStatus === 'invalid' ? ' is-invalid' : ''}`}>
                <input
                  id="promo-rate"
                  className="promo-input num"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={rateInput}
                  placeholder={loading && !hasLive ? '載入牌告中…' : '例如 32.500'}
                  onChange={bind('rate', setCustomRateInput)}
                  aria-invalid={rateStatus === 'invalid'}
                  aria-describedby={rateStatus === 'invalid' ? 'promo-rate-hint' : undefined}
                />
                {isRateCustom && hasLive && (
                  <button type="button" className="promo-reset-btn num" onClick={() => setCustomRateInput(null)}>
                    還原牌告 ({liveRateText})
                  </button>
                )}
              </div>
              {rateStatus === 'invalid' && (
                <p className="promo-hint promo-hint--error" id="promo-rate-hint">請輸入合理的匯率數值（1 ~ 200）</p>
              )}
              {liveFailed && !isRateCustom && (
                <p className="promo-hint">無法取得即時匯率，請手動輸入賣出匯率</p>
              )}
            </div>

            <div className="promo-field">
              <label className="eyebrow" htmlFor="promo-apr">優利年利率</label>
              <div className={`promo-input-wrap${aprStatus === 'invalid' ? ' is-invalid' : ''}`}>
                <input
                  id="promo-apr"
                  className="promo-input num"
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  value={aprInput}
                  placeholder="例如 7.2"
                  onChange={bind('apr', setAprInput)}
                  aria-invalid={aprStatus === 'invalid'}
                  aria-describedby={aprStatus === 'invalid' ? 'promo-apr-hint' : undefined}
                />
                <span className="promo-unit">%</span>
              </div>
              <div className="promo-presets" role="group" aria-label="快捷年利率">
                {APR_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    className="promo-chip num"
                    aria-pressed={sameDecimal(aprInput, p)}
                    onClick={() => setAprInput(p)}
                  >
                    {p}%
                  </button>
                ))}
              </div>
              {aprStatus === 'invalid' && (
                <p className="promo-hint promo-hint--error" id="promo-apr-hint">年利率請輸入 0% ~ 100% 之間</p>
              )}
            </div>
          </div>

          <div className="promo-results" aria-live="polite" aria-atomic="true">
            <span className="eyebrow">實質等效匯率（回推）</span>
            <div className="promo-hero">
              <span className="promo-hero-rate num">{v('effectiveRate')}</span>
              <DiffBadge result={result} isRateCustom={isRateCustom} />
            </div>

            <div className="promo-grid">
              <ResultItem label="實際投入台幣" value={v('actualTwd')} />
              <ResultItem label="原始換得美金本金" value={v('principalUsd')} />
              <ResultItem
                label={`${PROMO_DAYS} 天優利利息（${YEAR_BASIS} 天計息）`}
                value={result.valid ? `+ ${result.text.interestUsd}` : DASH}
                accent={result.valid}
              />
              <ResultItem label={`${PROMO_DAYS} 天後領回總美金`} value={v('totalUsd')} />
            </div>
          </div>

          {result.valid && result.belowTypicalMin && (
            <p className="promo-note promo-note--warn">提醒：永豐換匯優利定存通常有最低起存門檻（依當期活動公告為準）。</p>
          )}
          <p className="promo-note">
            以美金一年 {YEAR_BASIS} 天單利計息；試算僅供參考，實際以永豐銀行為準
          </p>
        </div>
      </div>
    </section>
  );
}
