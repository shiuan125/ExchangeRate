import { HeaderControls } from './HeaderControls';
import { MarketStatus } from './MarketStatus';
import { SinopacPromoCalc } from './SinopacPromoCalc';
import { Footer } from './Footer';
import { hashForBank } from '../utils/bank';

/**
 * 永豐 7 天美金換匯優利試算獨立頁
 * @param {object} props
 * @param {{ data: object | null, error: string | null, loading: boolean, fetching: boolean }} props.liveRate
 *   由 App 傳入的永豐即時匯率（useLiveRate('sinopac')）
 */
export function PromoPage({ liveRate }) {
  const { data, loading, fetching } = liveRate;

  return (
    <>
      <section>
        <header className="header">
          <div className="header-title">
            <h1 className="page-title">優利試算</h1>
            {data && <MarketStatus boardTime={data.boardTime} fetching={fetching} />}
          </div>
          <HeaderControls promoActive />
        </header>
        <a className="page-back" href={hashForBank('sinopac')}>← 回永豐匯率</a>
      </section>
      <SinopacPromoCalc
        liveSpotSell={data?.usd?.spot?.sell ?? null}
        boardTime={data?.boardTime ?? null}
        loading={loading}
      />
      <Footer />
    </>
  );
}
