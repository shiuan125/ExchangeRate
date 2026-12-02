import { useState, useEffect, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { isMarketOpen } from '../utils/market';
import { mapSinopacRealtime } from '../utils/sinopacRate';

/** 即時報價：GAS 定時寫入的 cathaybk/realtime，不再直接打外部匯率 API */
async function fetchFromRealtime() {
  const snap = await getDoc(doc(db, 'cathaybk', 'realtime'));
  if (!snap.exists()) throw new Error('Firestore 尚無即時資料');
  const d = snap.data();

  return {
    boardTime: d.boardTime,
    usd: {
      cash: { buy: +d.usdcashbuyRate, sell: +d.usdcashsellRate },
      spot: { buy: +d.usddigitsbuyRate, sell: +d.usddigitssellRate },
    },
    jpy: {
      cash: { buy: +d.jpycashbuyRate, sell: +d.jpycashsellRate },
      spot: { buy: +d.jpydigitsbuyRate, sell: +d.jpydigitssellRate },
    },
    // 英鎊只有即期，沒有現金
    gbp: {
      spot: { buy: +d.gbpdigitsbuyRate, sell: +d.gbpdigitssellRate },
    },
    fetchedAt: new Date().toISOString(),
  };
}

/** 取得目前台北時間所屬年份 */
function taipeiYear() {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Taipei', year: 'numeric',
  }).format(new Date());
}

/** 從 Firestore 讀出某幣別最近一筆已同步的收盤資料 */
async function fetchLatestFromFirestore(currency, year) {
  const snap = await getDoc(doc(db, 'rates', `${currency}_${year}`));
  const entries = snap.exists() ? snap.data() : null;
  if (!entries) return null;
  const latestKey = Object.keys(entries).sort().at(-1);
  return latestKey ? entries[latestKey] : null;
}

/** 盤後直接讀 Firestore 已同步的收盤價，不再打外部匯率 API */
async function fetchFromFirestore() {
  const year = taipeiYear();
  const [usd, jpy, gbp] = await Promise.all([
    fetchLatestFromFirestore('USD', year),
    fetchLatestFromFirestore('JPY', year),
    fetchLatestFromFirestore('GBP', year),
  ]);
  if (!usd || !jpy) throw new Error('Firestore 尚無同步資料');

  return {
    boardTime: usd.boardTime,
    usd: {
      cash: { buy: usd.cashBuy, sell: usd.cashSell },
      spot: { buy: usd.spotBuy, sell: usd.spotSell },
    },
    jpy: {
      cash: { buy: jpy.cashBuy, sell: jpy.cashSell },
      spot: { buy: jpy.spotBuy, sell: jpy.spotSell },
    },
    gbp: gbp ? { spot: { buy: gbp.spotBuy, sell: gbp.spotSell } } : null,
    fetchedAt: new Date().toISOString(),
  };
}

/** 永豐：GAS 定時覆寫 sinopac/realtime；盤後即為 15:30 收盤價，不另讀 rates */
async function fetchFromSinopac() {
  const snap = await getDoc(doc(db, 'sinopac', 'realtime'));
  if (!snap.exists()) throw new Error('Firestore 尚無永豐即時資料');
  return mapSinopacRealtime(snap.data());
}

/**
 * @param {'cathay' | 'sinopac'} bank
 * 狀態綁定所屬銀行（對齊 useRateHistory）：切換銀行後、新資料回來前不回傳前一家銀行的匯率
 */
export function useLiveRate(bank = 'cathay') {
  const [state, setState] = useState({ bank: null, data: null, error: null, loading: true });
  const [fetching, setFetching] = useState(false);
  const timer = useRef(null);

  useEffect(() => {
    let alive = true;

    const runFetch = async (source) => {
      if (alive) setFetching(true);
      try {
        const j = await source();
        if (alive) setState({ bank, data: j, error: null, loading: false });
      } catch (e) {
        if (alive) {
          setState((prev) => ({
            bank,
            data: prev.bank === bank ? prev.data : null,
            error: e.message,
            loading: false,
          }));
        }
      } finally {
        if (alive) setFetching(false);
      }
    };

    const fetchRate = async () => {
      if (bank === 'sinopac') return runFetch(fetchFromSinopac);
      const marketOpen = isMarketOpen();
      if (marketOpen) return runFetch(fetchFromRealtime);
      return runFetch(fetchFromFirestore);
    };

    const schedule = () => {
      clearInterval(timer.current);
      if (isMarketOpen()) {
        timer.current = setInterval(() => {
          if (document.visibilityState === 'visible') fetchRate();
        }, 60_000);
        return;
      }
      // 收盤後資料一天只同步一次，不需要輪詢；等分頁重新可見時再補抓
    };

    fetchRate();
    schedule();

    // 分頁重新可見時立刻補抓一次
    const onVisible = () => {
      if (document.visibilityState === 'visible') { fetchRate(); schedule(); }
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      alive = false;
      clearInterval(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [bank]);

  const isCurrentBank = state.bank === bank;
  return {
    data: isCurrentBank ? state.data : null,
    error: isCurrentBank ? state.error : null,
    loading: isCurrentBank ? state.loading : true,
    fetching,
  };
}
