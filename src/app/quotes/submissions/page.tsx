import { PenLine } from 'lucide-react';
import { requireCoreUser } from '@/lib/guard';
import { listSubmissions } from '@/lib/daily-quote-service';
import { QUOTE_STATUS_LABELS } from '@/lib/daily-quote';
import { ymdhms } from '@/lib/format';
import DailyQuoteForm from '@/app/components/DailyQuoteForm';
import EmptyState from '@/app/components/EmptyState';
import QuotePageShell from '../QuotePageShell';
import DailyQuoteSubmissionEditor from '@/app/components/DailyQuoteSubmissionEditor';
import { isCurrentlyBanned } from '@/lib/auth';
import QuoteRevisionHistory from '@/app/components/QuoteRevisionHistory';

export const dynamic = 'force-dynamic';

// P02（2026-11-07）：投稿资格不再要求「发布过文章」；未归档 core+ 即可。
// 禁言只限写（readOnly），列表照常可读。
export default async function QuoteSubmissionsPage() {
  const user = await requireCoreUser('/quotes/submissions');
  const readOnly = isCurrentlyBanned(user);
  const submissions = await listSubmissions(user.id);
  return <QuotePageShell title="我的投稿" current="submissions">
    {!readOnly && <section className="daily-quote-panel" aria-labelledby="new-quote-heading"><h2 id="new-quote-heading">提交一言</h2><DailyQuoteForm /></section>}
    {readOnly && <p>禁言期间只能查看投稿。</p>}
    <section className="daily-quote-list" aria-labelledby="my-quotes-heading"><h2 id="my-quotes-heading">最近投稿</h2>
      {!submissions.length && <EmptyState variant="compact" icon={PenLine} title="还没有投稿" />}
      {submissions.map((quote) => <article className="daily-quote-panel" key={quote.id}>
        <div className="daily-quote-card__meta"><span>{QUOTE_STATUS_LABELS[quote.display_status]}</span><span>{quote.category}</span><span>{quote.signature === 'anonymous' ? '匿名' : '昵称'}</span></div>
        {quote.firstSelectedDay && <p className="daily-quote-card__hint numeric">选登于 {quote.firstSelectedDay}</p>}
        <DailyQuoteSubmissionEditor readOnly={readOnly} submission={{
          id: quote.id, content: quote.content, category: quote.category, signature: quote.signature,
          source_type: quote.sourceType, source_name: quote.sourceName, status: quote.status, version: quote.version,
        }}>
          <p className="daily-quote-submission-text">{quote.content}</p>
          <p className="daily-quote-card__hint">{quote.sourceType === 'original' ? '原创' : `引用自：${quote.sourceName}`}</p>
          <p className="daily-quote-card__hint numeric">{ymdhms(quote.createdAt)}</p>
          {quote.reviewReason && <p>审核说明：{quote.reviewReason}</p>}
        </DailyQuoteSubmissionEditor>
        <QuoteRevisionHistory revisions={quote.revisions} />
      </article>)}
    </section>
  </QuotePageShell>;
}
