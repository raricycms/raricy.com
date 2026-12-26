import { requireOwner } from '@/lib/guard';
import { listAllImages, getTotalStorageBytes } from '@/lib/image-service';
import { ymdhms } from '@/lib/format';
import ImageAdminTable, { type AdminImageRow } from '@/app/components/ImageAdminTable';
import InlinePendingRegion from '@/app/components/InlinePendingRegion';
import SitePager from '@/app/components/SitePager';

export const dynamic = 'force-dynamic';

interface SearchParams {
  page?: string;
  search?: string;
}

// 图床管理页（站长专属）
export default async function ImageAdminPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  await requireOwner();

  const sp = await searchParams;
  const page = parseInt(sp.page || '1', 10);
  const search = (sp.search ?? '').trim() || null;

  const [data, totalBytes] = await Promise.all([
    listAllImages(Number.isNaN(page) ? 1 : page, search),
    getTotalStorageBytes(),
  ]);

  const totalMb = Math.round((totalBytes / (1024 * 1024)) * 100) / 100;

  const rows: AdminImageRow[] = data.images.map((img) => ({
    id: img.id,
    filename: img.filename,
    authorName: img.authorName,
    fileSize: img.fileSize,
    createdAt: ymdhms(img.createdAt) ?? '',
  }));

  const pageHref = (p: number) => {
    const params = new URLSearchParams();
    params.set('page', String(p));
    if (search) params.set('search', search);
    return `/image/admin?${params.toString()}`;
  };

  return (
    <div className="image-hosting-page">
      <div className="image-hosting-header">
        <h1 className="image-hosting-title">图床管理</h1>
        <p className="image-hosting-subtitle">
          总存储用量：<strong className="numeric">{totalMb} MB</strong>
        </p>
      </div>

      <div className="image-hosting-admin-bar">
        <form method="get" className="image-hosting-admin-bar__search">
          <input
            type="text"
            name="search"
            placeholder="搜索用户名或文件名..."
            defaultValue={search ?? ''}
            className="image-hosting-admin-bar__input"
          />
          <button type="submit" className="image-hosting-card__btn">
            搜索
          </button>
          {search && (
            <a href="/image/admin" className="image-hosting-card__btn">
              清除
            </a>
          )}
        </form>
      </div>

      <InlinePendingRegion label="加载图片列表…">
        {rows.length > 0 ? (
          <ImageAdminTable images={rows} />
        ) : (
          <div className="image-hosting-grid__empty">
            <p>{search ? '没有匹配的图片' : '还没有任何上传'}</p>
          </div>
        )}

        {/* 分页与博客 / 通知同款（窗口页码 + 站内箭头 + 跳页胶囊）。
            这里原先 `Array.from({ length: data.pages })` 把**全部页码**铺出来，
            图床一多就挤成满满一排方块；窗口与折叠的算术在 lib/page-window.ts。 */}
        <SitePager page={data.page} pages={data.pages} href={pageHref} />
      </InlinePendingRegion>
    </div>
  );
}