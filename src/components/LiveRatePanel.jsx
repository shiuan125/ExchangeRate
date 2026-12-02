import { useLiveRate } from '../hooks/useLiveRate';
import { MarketStatus } from './MarketStatus';
import { RateCard } from './RateCard';
import { HeaderControls } from './HeaderControls';

/** 未由父層傳入 liveRate 時，自行讀取即時匯率 */
function SelfFetchingPanel({ bank }) {
  const liveRate = useLiveRate(bank);
  return <PanelView bank={bank} liveRate={liveRate} />;
}

/**
 * @param {object} props
 * @param {'cathay' | 'sinopac'} [props.bank='cathay'] - 目前選中的銀行
 * @param {{ data: object | null, error: string | null, loading: boolean, fetching: boolean }} [props.liveRate]
 *   由 App 頂層傳入的即時匯率狀態（未傳時內部 fallback 呼叫 useLiveRate）
 */
export function LiveRatePanel({ bank = 'cathay', liveRate }) {
  // 拆成兩個元件，避免條件式呼叫 hook，也避免父層已讀取時重複讀 Firestore
  if (liveRate) return <PanelView bank={bank} liveRate={liveRate} />;
  return <SelfFetchingPanel bank={bank} />;
}

function PanelView({ bank, liveRate }) {
  const { data, error, loading, fetching } = liveRate;

  return (
    <section>
      <header className="header">
        {/* 單列：左邊標題＋盤況膠囊，右邊大字／主題切換合併成一顆膠囊 */}
        <div className="header-title">
          <h1 className="page-title">匯率</h1>
          {data && <MarketStatus boardTime={data.boardTime} fetching={fetching} />}
        </div>
        <HeaderControls />
      </header>

      {loading && !data && <p className="empty-state">載入中…</p>}

      {error && !data && <p className="empty-state">匯率資料暫時無法取得，請稍後再試。</p>}

      {data && (
        <>
          {error && <p className="error-banner">目前顯示的是上一次成功取得的資料。</p>}
          <div className="rate-cards">
            <RateCard currency="USD" spot={data.usd.spot} cash={data.usd.cash} bank={bank} />
            <RateCard currency="JPY" spot={data.jpy.spot} cash={data.jpy.cash} bank={bank} />
            {data.gbp && <RateCard currency="GBP" spot={data.gbp.spot} bank={bank} />}
          </div>
        </>
      )}
    </section>
  );
}
