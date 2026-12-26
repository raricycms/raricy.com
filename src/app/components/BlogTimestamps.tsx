import { isoWithOffset, nowForDb } from '@/lib/db-time';
import { ymdhms } from '@/lib/format';
import BlogTimestampsDetail from './BlogTimestampsDetail';

interface Props {
  createdAt: Date | string | null | undefined;
  updatedAt: Date | string | null | undefined;
  detail?: boolean;
  sort?: 'created' | 'updated';
}

function asDate(value: Props['createdAt']): Date | null {
  if (!value) return null;
  const date = typeof value === 'string' ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * 详情页常态的社交化智能时间（以库内 UTC+8 墙上时间与 nowForDb() 对比）：
 * 刚刚 → N分钟前 → N小时前（当天）→ 昨天 HH:MM → N天前（2–6 天）→ M月D日 → YYYY年M月D日。
 */
function formatSmartTime(date: Date, now: Date): string {
  const diffMs = now.getTime() - date.getTime();
  if (diffMs >= -60_000 && diffMs < 60_000) return '刚刚';
  if (diffMs >= 60_000 && diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}分钟前`;

  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dateUtc = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const dayDiff = Math.round((todayUtc - dateUtc) / 86_400_000);

  if (diffMs >= 3_600_000 && dayDiff === 0) return `${Math.floor(diffMs / 3_600_000)}小时前`;
  if (dayDiff === 1) return `昨天 ${date.toISOString().slice(11, 16)}`;
  if (dayDiff >= 2 && dayDiff <= 6) return `${dayDiff}天前`;

  const year = date.getUTCFullYear();
  return `${year === now.getUTCFullYear() ? '' : `${year}年`}${date.getUTCMonth() + 1}月${date.getUTCDate()}日`;
}

/**
 * 详情页编辑微胶囊文案：距今不足 24 小时展示精确相对时间（刚刚 / N分钟前 / N小时前编辑），
 * 超过 1 天收束为静默的「已编辑」。
 */
function formatEditBadge(modified: Date, now: Date): string {
  const diffMs = now.getTime() - modified.getTime();
  if (diffMs >= -60_000 && diffMs < 60_000) return '刚刚编辑';
  if (diffMs >= 60_000 && diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}分钟前编辑`;
  if (diffMs >= 3_600_000 && diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)}小时前编辑`;
  return '已编辑';
}

/**
 * 文章详情页与两个列表（站内 `/blog`、对外 `/explore`）共用；列表模式保持纯服务端
 * 零客户端 JS，详情模式挂轻量客户端交互壳实现单胶囊水平展开。
 */
export default function BlogTimestamps({ createdAt, updatedAt, detail = false, sort = 'created' }: Props) {
  const published = asDate(createdAt);
  const modified = asDate(updatedAt);
  // 新建时两个时间相等，只显示发布；历史更新早于发布的异常值也不冒充后续编辑。
  const showModified = modified && (!published || modified.getTime() > published.getTime());
  if (!published && !showModified) return null;

  const updateFirst = !published || (!detail && sort === 'updated' && showModified);
  const primary = updateFirst ? modified! : published!;
  const now = nowForDb();
  const smartPrimary = formatSmartTime(primary, now);
  // 仅以数字结尾（如「昨天 16:51」）在「发布 / 编辑」前留自然空格，其余保持连续中文短语。
  const actionSuffix = `${/\d$/.test(smartPrimary) ? ' ' : ''}${updateFirst ? '编辑' : '发布'}`;
  const secondary = showModified && published && !updateFirst ? modified : null;

  if (!detail) {
    const tooltip = [
      published && `发布时间：${ymdhms(published)}`,
      showModified && `更新时间：${ymdhms(modified)}`,
      '北京时间',
    ].filter(Boolean).join('\n');

    return (
      <div className="blog-timestamps blog-timestamps--card" aria-label="文章时间">
        <span className="blog-timestamps__item blog-timestamps__item--primary">
          <time
            dateTime={isoWithOffset(primary) ?? undefined}
            title={tooltip}
            aria-label={`${updateFirst ? '更新' : '发布'}于${ymdhms(primary)}（北京时间）`}
          >
            {smartPrimary}
          </time>
          {actionSuffix}
        </span>
        {secondary && (
          <span
            className="blog-timestamps__item blog-timestamps__item--secondary"
            title={`更新时间：${ymdhms(secondary)}（北京时间）`}
          >
            {formatEditBadge(secondary, now)}
          </span>
        )}
      </div>
    );
  }

  const renderFullTime = (date: Date) => (
    <time
      dateTime={isoWithOffset(date) ?? undefined}
      title={`${date === published ? '发布时间' : '更新时间'}：${ymdhms(date)}（北京时间）`}
    >
      {ymdhms(date)}
    </time>
  );

  // 常态展示连续智能时间短语 + 可选编辑微胶囊；展开态在同一胶囊内水平切换为
  // 精确到秒的「发布于 / 最后编辑于」完整时间戳（零冗余、不推动下方标题）。
  const summaryContent = (
    <>
      <span className="blog-timestamps__item blog-timestamps__item--primary">
        <time
          dateTime={isoWithOffset(primary) ?? undefined}
          title={`${primary === published ? '发布时间' : '更新时间'}：${ymdhms(primary)}（北京时间）`}
          aria-label={`${updateFirst ? '更新' : '发布'}于${ymdhms(primary)}（北京时间）`}
        >
          {smartPrimary}
        </time>
        {actionSuffix}
      </span>
      {secondary && (
        <span
          className="blog-timestamps__item blog-timestamps__item--secondary"
          title={`${updateFirst ? '发布时间' : '更新时间'}：${ymdhms(secondary)}（北京时间）`}
        >
          {formatEditBadge(secondary, now)}
        </span>
      )}
    </>
  );

  const panelContent = (
    <div className="blog-timestamps__track">
      {published && (
        <span className="blog-timestamps__node">
          <span
            className={`blog-timestamps__dot${showModified ? '' : ' blog-timestamps__dot--live'}`}
            aria-hidden="true"
          />
          <span className="blog-timestamps__label">发布于</span>
          {renderFullTime(published)}
        </span>
      )}
      {showModified && (
        <span className="blog-timestamps__node">
          <span className="blog-timestamps__dot blog-timestamps__dot--live" aria-hidden="true" />
          <span className="blog-timestamps__label">最后编辑于</span>
          {renderFullTime(modified)}
        </span>
      )}
    </div>
  );

  return (
    <div className="blog-timestamps blog-timestamps--detail" aria-label="文章时间">
      <BlogTimestampsDetail summaryContent={summaryContent} panelContent={panelContent} />
    </div>
  );
}
