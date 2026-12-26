import Link from 'next/link';
import { Bookmark } from 'lucide-react';
import { requireCoreUser } from '@/lib/guard';
import { listSavedQuotes } from '@/lib/daily-quote-service';
import SitePager from '@/app/components/SitePager';
import InlinePendingRegion from '@/app/components/InlinePendingRegion';
import EmptyState from '@/app/components/EmptyState';
import SavedQuotes from '@/app/favorite/quotes/SavedQuotes';
import QuotePageShell from '../QuotePageShell';
export const dynamic='force-dynamic';
// P02（2026-11-07）：收藏列表不再要求「发布过文章」；资格由 listSavedQuotes 内部判。
export default async function SavedPage({searchParams}:{searchParams:Promise<{page?:string}>}){
  const {page}=await searchParams;
  const user=await requireCoreUser('/quotes/saved'+(page?'?page='+encodeURIComponent(page):''));
  const result=await listSavedQuotes(user.id,Number(page??1));
  return <QuotePageShell title="我的收藏" current="saved">
    <p className="daily-quote-page__note meta-row"><span className="meta-pill">私密</span><span>共 <span className="numeric">{result.total}</span> 条</span></p>
    <InlinePendingRegion label="加载收藏的一言…">
      {result.total?<SavedQuotes rows={result.quotes}/>:<EmptyState icon={Bookmark} title="还没有收藏的一言" action={<Link href="/quotes/history" className="read-btn">看看往期一言</Link>} />}
      <SitePager page={result.page} pages={result.pages} href={p=>'/quotes/saved?page='+p}/>
    </InlinePendingRegion>
  </QuotePageShell>;
}
