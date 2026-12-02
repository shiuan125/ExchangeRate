import { LiveRatePanel } from './components/LiveRatePanel';
import { HistoryChart } from './components/HistoryChart';
import { Footer } from './components/Footer';
import { BankSwitch } from './components/BankSwitch';
import { PromoPage } from './components/PromoPage';
import { useBank } from './hooks/useBank';
import { usePage } from './hooks/usePage';
import { useLiveRate } from './hooks/useLiveRate';

function App() {
  const [bank, setBank] = useBank();
  const page = usePage();
  const isPromo = page === 'promo';
  // 即時匯率提升到這裡：優利試算頁固定讀永豐，與匯率看板共用同一個 hook，不重複輪詢 Firestore
  const liveRate = useLiveRate(isPromo ? 'sinopac' : bank);

  if (isPromo) {
    return (
      <div className="page">
        <PromoPage liveRate={liveRate} />
      </div>
    );
  }

  return (
    <div className="page">
      {/* 即時面板切換銀行時重新掛載，避免前一家晚回來的資料顯示在另一家頁面 */}
      <LiveRatePanel key={`panel-${bank}`} bank={bank} liveRate={liveRate} />
      {/* 走勢圖不重新掛載，保留幣別／即期現金／區間設定；舊資料由 useRateHistory 擋掉 */}
      <HistoryChart bank={bank} />
      <Footer />
      {/* 仿 iOS 浮動 tab bar，固定在畫面底部，不隨面板重新掛載 */}
      <BankSwitch bank={bank} onChange={setBank} />
    </div>
  );
}

export default App;
