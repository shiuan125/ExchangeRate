import { useState, useEffect } from 'react';
import { pageFromHash } from '../utils/route';

/** 目前頁面（匯率看板／優利試算），跟著 URL hash 走，支援瀏覽器上一頁 */
export function usePage() {
  const [page, setPage] = useState(() => pageFromHash(window.location.hash));

  useEffect(() => {
    const onHashChange = () => setPage(pageFromHash(window.location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // 換頁時回到頂端
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [page]);

  return page;
}
