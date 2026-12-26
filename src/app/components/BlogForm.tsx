'use client';

// BlogForm — 发布/编辑文章创作工作台
//
// - 布局：左主创作纸面（单行标题大胶囊 + 固定右上专注模式按钮 + MarkdownEditor）
//   与右侧随行「发布设置」卡（摘要 / 栏目 / 可见范围 / 互动设置 / 底部唯一主按钮）；
//   开启专注模式时通过 html[data-blog-focus='true'] 同步隐藏站点顶栏、页头、设置卡与页脚，
//   将唯一发布主按钮一并安全藏起，仅留居中纸面专注写作。
// - 提交：新建 → POST /api/blogs；编辑 → PUT /api/blogs/:id
// - 禁言时展示横幅并禁用工作台表单（左上返回入口仍可用）
//
// 【本文件不管编辑器内部的事】工具条、预览、上传、导出、草稿都由 MarkdownEditor
// 负责；这里只管**表单语义**：字段校验、长度上限、档位与匿名开关、提交与跳转，
// 以及「发布成功后清草稿」这一下。
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Focus } from 'lucide-react';
import ButtonSpinner from './ButtonSpinner';
import { beginNavigation } from './navigation-progress';
import { focusInvalidField, showToast as showClientToast } from './toast';
import MarkdownEditor, { type MarkdownEditorHandle } from './MarkdownEditor';

/** SSR 期间 MarkdownEditor 读本地草稿不可用时会同步触发 onNotify，必须带 window 守卫。 */
function showToast(msg: string, type: string) {
  if (typeof window === 'undefined') return;
  showClientToast(msg, type);
}
import ExpandSelect, {
  type ExpandSelectGroup,
  type ExpandSelectOption,
} from './ExpandSelect';
import type { CategoryHierarchy } from '@/lib/blog-service';
// 可见性词汇必须从 ./blog-visibility 取（那个模块零依赖）——**不能**从 blog-service，
// 它拖着 prisma，值导出会把服务端依赖拉进客户端包。理由见该文件头。
import { BLOG_VISIBILITIES, VISIBILITY_LABEL, VISIBILITY_DESCRIPTION } from '@/lib/blog-visibility';
import type { BlogVisibility } from '@/lib/blog-visibility';
// 长度上限与 blog-service 共用同一份零依赖常量（此前前端手抄 30/100/250000）
import { BLOG_TITLE_MAX, BLOG_DESCRIPTION_MAX, BLOG_CONTENT_MAX } from '@/lib/blog-limits';
import { DEFAULT_CONTENT_FORMAT, type ContentFormat } from '@/lib/content-format';

/** 新建页的本地草稿键。**沿用 Vditor 时代的键名，且存的也是 Markdown 原文** ——
 *  换键名 = 用户上一版留下的草稿静默消失（见 lib/md-editor/draft.ts 文件头）。 */
const DRAFT_KEY = 'blog-upload-editor';

/** 字数胶囊状态：剩余 ≤ 5 字亮琥珀提醒，超限亮警示红。 */
function counterTone(len: number, max: number): '' | ' is-near' | ' is-over' {
  if (len > max) return ' is-over';
  if (max - len <= 5) return ' is-near';
  return '';
}

export interface BlogFormBlog {
  id: string;
  title: string;
  description: string;
  categoryId: number | null;
  visibility: BlogVisibility;
  /** 是否允许匿名评论（作者可关，默认允许）。 */
  allowAnonymousComments: boolean;
  contentMarkdown: string;
  /** 库里的正文格式（null / 缺省 = 认不出；读口不猜 markdown）。 */
  format?: ContentFormat | null;
  /** 库里的语法版本（随草稿恢复；提交由服务端按编译器重新定版本）。 */
  syntaxVersion?: string | null;
}

export interface BlogFormBanInfo {
  reason: string;
  banUntilText: string | null;
  remainingHours: number | null;
}

export interface BlogFormProps {
  categories: CategoryHierarchy;
  blog?: BlogFormBlog | null;
  banInfo?: BlogFormBanInfo | null;
}

/**
 * 表单里**所有会进请求的字段**。拍快照与「提交之后又改了没」都只认这一处 ——
 * 漏一个字段的后果是那一格被静默丢掉（用户改了标题、页面说「保存成功」，
 * 标题却没存上去，而正文那一格看起来一切正常）。
 */
interface FormFields {
  title: string;
  description: string;
  categoryId: string;
  visibility: string;
  allowAnonymousComments: boolean;
  format: string;
  content: string;
}

/** 字段 → 说给用户听的名字（提示里要能点名：改了**哪一格**没发出去）。 */
const FIELD_LABELS: ReadonlyArray<readonly [keyof FormFields, string]> = [
  ['title', '标题'],
  ['description', '摘要'],
  ['categoryId', '栏目'],
  ['visibility', '可见范围'],
  ['allowAnonymousComments', '匿名评论开关'],
  ['content', '正文'],
];

export default function BlogForm({ categories, blog = null, banInfo = null }: BlogFormProps) {
  const isEdit = !!blog;
  const initialMarkdown = blog?.contentMarkdown ?? '';
  // 栏目改成**受控**：ariaLabel 由当前选中值派生，非受控时改选后视觉变了、读屏仍读旧栏目。
  // 提交仍走隐藏 input（name="category"），readFields 取的是它与渲染值一致的那一个。
  const [categoryValue, setCategoryValue] = useState(String(blog?.categoryId ?? ''));
  const [visibilityValue, setVisibilityValue] = useState<BlogVisibility>(blog?.visibility ?? 'internal');
  const [previewAsVisitor, setPreviewAsVisitor] = useState(true);
  // 专注模式：隐藏除主创作纸面外的一切（顶栏、页头、右侧设置卡及底部主按钮、页脚）。
  const [focusMode, setFocusMode] = useState(false);
  // 编辑态从**库里的**格式起步；新建态默认 markdown。显式写回请求体 ——
  // 省略 format 在 PUT 上是「这一列不动」而不是「打回默认档」，回写才与界面一致。
  const [format, setFormat] = useState<ContentFormat>(
    blog?.format ?? DEFAULT_CONTENT_FORMAT
  );

  // 下拉选项是**从同一份权威数据推出来的**：栏目来自服务端的层级树，可见性来自
  // lib/blog-visibility（加第四档时前端会跟着长出来，不会静默少一个选项）。
  // 原生 select 换成 ExpandSelect 只改展开方式，选项与提交字段名都不变。
  const categoryGroups = useMemo<ExpandSelectGroup[]>(() => {
    const options: ExpandSelectOption[] = [{ value: '', label: '选择栏目' }];
    for (const category of categories) {
      options.push({
        value: String(category.id),
        label: category.icon ? `${category.icon} ${category.name}` : category.name,
      });
      for (const child of category.children) {
        options.push({
          value: String(child.id),
          label: child.icon ? `${child.icon} ${child.name}` : child.name,
          depth: 1,
        });
      }
    }
    return [{ options }];
  }, [categories]);

  const visibilityGroups = useMemo<ExpandSelectGroup[]>(
    () => [
      {
        options: BLOG_VISIBILITIES.map((value) => ({
          value,
          label: VISIBILITY_LABEL[value],
        })),
      },
    ],
    []
  );

  const categoryLabel =
    categoryGroups[0].options.find((option) => option.value === categoryValue)?.label ??
    '选择栏目';
  const visibilityLabel =
    visibilityGroups[0].options.find((option) => option.value === visibilityValue)?.label ??
    VISIBILITY_LABEL.internal;

  const titleRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);
  const editorWrapRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<MarkdownEditorHandle>(null);
  const fallbackRef = useRef<HTMLTextAreaElement>(null);

  // 标题与摘要均为受控：实时渲染剩余字数胶囊，标题同时作为导出文件名与 `<title>`。
  const [title, setTitle] = useState(blog?.title ?? '');
  const [description, setDescription] = useState(blog?.description ?? '');

  /** 同一时刻只允许一笔提交在飞：新建态两笔 POST = 两篇文章。 */
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  /**
   * 新建成功后**留在页面上**时会钉住的那篇文章（null = 这一页还没建出过文章）。
   * 见原注释：防止「有未保存改动留页再提交」时重复 POST 第二篇。
   */
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  /** 延迟跳转的定时器。卸载时要清掉 —— 否则「已经离开这一页了还被它拽走」。 */
  const jumpTimerRef = useRef<number | null>(null);
  /** 组件是否还挂着（异步回调据此判断「这一页还在不在」）。 */
  const aliveRef = useRef(true);

  // 编辑器起不来时的兜底：一块普通 textarea（旧的 `#fallback-editor` 原样保留）。
  const [initFailed, setInitFailed] = useState(false);
  const [fallbackValue, setFallbackValue] = useState(initialMarkdown);

  // 同步 html[data-blog-focus] 供全局顶栏/页脚/滚动条平滑隐藏与恢复；卸载必须清除。
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    root.setAttribute('data-blog-focus', focusMode ? 'true' : 'false');
    if (focusMode) {
      // 移动端若顶栏抽屉正展开，进入专注态前收起以避免残留蒙版。
      document.querySelector('.site-navbar.open')?.classList.remove('open');
    }
  }, [focusMode]);

  useEffect(() => {
    return () => {
      if (typeof document !== 'undefined') {
        document.documentElement.removeAttribute('data-blog-focus');
      }
    };
  }, []);

  function getContent(): string {
    const editor = editorRef.current;
    if (editor?.isReady()) return editor.getDoc();
    return fallbackRef.current?.value ?? fallbackValue;
  }

  /** 脉冲高亮正文编辑器外壳（保持与 focusInvalidField 一致的警示红光晕）。 */
  function focusInvalidEditor(message: string) {
    showToast(message, 'warning');
    const wrap = editorWrapRef.current;
    if (wrap) {
      const reduced =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      wrap.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
      wrap.classList.add('is-invalid-pulse');
      window.setTimeout(() => wrap.classList.remove('is-invalid-pulse'), 2400);
    }
    if (editorRef.current?.isReady()) {
      editorRef.current.focus();
    } else {
      fallbackRef.current?.focus({ preventScroll: true });
    }
  }

  /**
   * 按**字段名**取表单控件的值。
   * ⚠️ 不能用 `form.elements.namedItem(name)`（ExpandSelect 触发钮 id 与隐藏 input name 同名时
   * 会返回 RadioNodeList 且 `.value` 恒空）；回归用例见 `tests/unit/blog-form-fields.test.ts`。
   */
  function formValue(form: HTMLFormElement, name: string): string {
    const el = form.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`);
    return el?.value ?? '';
  }

  /** 取此刻表单里所有会进请求的字段。 */
  function readFields(form: HTMLFormElement): FormFields {
    return {
      title: formValue(form, 'title'),
      description: formValue(form, 'description'),
      categoryId: formValue(form, 'category'),
      visibility: formValue(form, 'visibility'),
      allowAnonymousComments:
        form.querySelector<HTMLInputElement>('[name="allowAnonymous"]')?.checked ?? false,
      format: editorRef.current?.isReady() ? editorRef.current.getFormat() : format,
      content: getContent(),
    };
  }

  /** 相对快照改了哪几格（说人话的名字；没改就是空数组）。 */
  function changedLabels(snapshot: FormFields, current: FormFields): string[] {
    return FIELD_LABELS.filter(([key]) => snapshot[key] !== current[key]).map(([, label]) => label);
  }

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      if (jumpTimerRef.current !== null) {
        window.clearTimeout(jumpTimerRef.current);
        jumpTimerRef.current = null;
      }
    };
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;

    if (savingRef.current) {
      showToast('正在提交，请稍候', 'warning');
      return;
    }

    if (jumpTimerRef.current !== null) {
      window.clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = null;
    }

    savingRef.current = true;
    setSaving(true);
    try {
      let snapshot = readFields(form);
      const prepared = editorRef.current?.isReady()
        ? await editorRef.current.prepareSubmit?.()
        : undefined;
      if (!aliveRef.current) return;
      if (prepared?.blocked) {
        editorRef.current?.flushDraft();
        editorRef.current?.focus();
        const count = prepared.blocked.diagnostics.length;
        showToast(`${prepared.blocked.message}${count > 0 ? `（${count} 条诊断）` : ''}`, 'error');
        return;
      }
      if (prepared) {
        snapshot = { ...snapshot, content: prepared.content, format: prepared.format };
      }

      const {
        title: snapTitle,
        description: snapDesc,
        categoryId,
        visibility,
        allowAnonymousComments,
        format: snapFormat,
        content,
      } = snapshot;

      if (!snapTitle.trim()) {
        focusInvalidField(titleRef.current, '请填写文章标题', 'warning');
        return;
      }
      if (snapTitle.length > BLOG_TITLE_MAX) {
        focusInvalidField(titleRef.current, `标题不能超过${BLOG_TITLE_MAX}个字符`, 'warning');
        return;
      }
      if (!content.trim()) {
        focusInvalidEditor('请填写文章正文');
        return;
      }
      if (content.length > BLOG_CONTENT_MAX) {
        focusInvalidEditor(`内容不能超过${BLOG_CONTENT_MAX}个字符`);
        return;
      }
      if (!snapDesc.trim()) {
        if (focusMode) setFocusMode(false);
        focusInvalidField(descRef.current, '请填写文章摘要', 'warning');
        return;
      }
      if (snapDesc.length > BLOG_DESCRIPTION_MAX) {
        if (focusMode) setFocusMode(false);
        focusInvalidField(descRef.current, `描述不能超过${BLOG_DESCRIPTION_MAX}个字符`, 'warning');
        return;
      }

      const targetId = blog?.id ?? pinnedId;
      const url = targetId ? `/api/blogs/${targetId}` : '/api/blogs';
      const method = targetId ? 'PUT' : 'POST';
      const response = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          title: snapTitle,
          description: snapDesc,
          content,
          category_id: categoryId,
          visibility,
          allow_anonymous_comments: allowAnonymousComments,
          format: snapFormat,
        }),
      });
      const result = await response.json();
      if (!aliveRef.current) return;
      if (result.code !== 200) {
        showToast('操作失败: ' + result.message, 'error');
        return;
      }

      if (snapshot.format === 'reactive') {
        setFormat('reactive');
        editorRef.current?.pinSavedFormat('reactive', prepared?.syntaxVersion ?? null);
      }

      const targetBlogId: string | null =
        targetId ?? (typeof result.blog_id === 'string' ? result.blog_id : null);
      if (!targetId && targetBlogId) setPinnedId(targetBlogId);

      const changed = changedLabels(snapshot, readFields(form));
      const bodyChanged = changed.includes('正文');

      if (!isEdit && bodyChanged) {
        editorRef.current?.flushDraft();
      } else if (!isEdit) {
        editorRef.current?.clearDraft();
      }

      if (changed.length > 0) {
        showToast(
          `已保存的是提交那一刻的${changed.join('、')}；之后的改动还没保存 —— ` +
            `已留在页面上，请再保存一次` +
            (!isEdit && bodyChanged ? '（正文那一版也已留在本地草稿里）' : ''),
          'warning'
        );
        return;
      }

      showToast(isEdit ? '保存成功，正在返回...' : '上传成功！即将跳转到文章页面...', 'success');

      jumpTimerRef.current = window.setTimeout(
        () => {
          jumpTimerRef.current = null;
          if (!aliveRef.current) return;
          const late = changedLabels(snapshot, readFields(form));
          if (late.length > 0) {
            const lateBody = late.includes('正文');
            if (!isEdit && lateBody) editorRef.current?.flushDraft();
            showToast(
              `你又改了${late.join('、')} —— 这一版还没保存，已留在页面上，请再保存一次` +
                (!isEdit && lateBody ? '（正文那一版也已留在本地草稿里）' : ''),
              'warning'
            );
            return;
          }
          if (targetBlogId) {
            beginNavigation('route');
            window.location.href = result.redirect || `/blog/${targetBlogId}`;
          }
        },
        isEdit ? 800 : 1500
      );
    } catch {
      if (aliveRef.current) showToast('出现错误，请稍后重试', 'error');
    } finally {
      savingRef.current = false;
      if (aliveRef.current) setSaving(false);
    }
  }

  const titleTone = counterTone(title.length, BLOG_TITLE_MAX);
  const descTone = counterTone(description.length, BLOG_DESCRIPTION_MAX);
  const isExternalVisibility = visibilityValue !== 'internal';
  const submitLabel = saving
    ? isEdit || pinnedId
      ? '保存中…'
      : '发布中…'
    : isEdit || pinnedId
      ? '保存修改'
      : '发布文章';

  return (
    <div className="blog-studio" id="blog-form-container">
      {/* 轻量页顶条：左 44px 仅图标正圆返回钮 + 居中主标题；专注模式时平滑折叠隐去 */}
      <div className="blog-studio__header-collapse">
        <div className="blog-studio__header-clip">
          <header className="blog-studio__header">
            <Link
              href={isEdit ? `/blog/${blog!.id}` : '/blog'}
              className="blog-studio__back"
              aria-label={isEdit ? '返回阅读页' : '返回博客'}
              data-tooltip={isEdit ? '返回阅读页' : '返回博客'}
            >
              <ArrowLeft size={20} strokeWidth={1.75} aria-hidden="true" />
            </Link>
            <h1 className="page-title blog-studio__title">
              {isEdit ? '编辑文章' : '发布新文章'}
            </h1>
          </header>
        </div>
      </div>

      {banInfo && (
        <div className="alert alert-danger blog-studio__ban" role="alert">
          <div className="blog-studio__ban-title">
            <AlertTriangle size={18} strokeWidth={1.75} aria-hidden="true" />
            <strong>您已被禁言，无法{isEdit ? '编辑' : '发布新'}文章</strong>
          </div>
          <p className="blog-studio__ban-line">
            <strong>原因：</strong>
            {banInfo.reason}
          </p>
          {banInfo.banUntilText && (
            <p className="blog-studio__ban-line">
              <strong>解除时间：</strong>
              {banInfo.banUntilText}
            </p>
          )}
          {banInfo.remainingHours != null && (
            <p className="blog-studio__ban-line">
              <strong>剩余时间：</strong>
              <span className="numeric">
                {banInfo.remainingHours > 24
                  ? `约${(banInfo.remainingHours / 24).toFixed(1)}天`
                  : `约${banInfo.remainingHours.toFixed(1)}小时`}
              </span>
            </p>
          )}
        </div>
      )}

      <form
        id="blogForm"
        className={`blog-studio__grid${banInfo ? ' is-banned' : ''}`}
        onSubmit={onSubmit}
        noValidate
      >
        {/* 左列：主创作纸面（标题胶囊 + 专注模式按钮 + MarkdownEditor） */}
        <section className="blog-studio__paper" aria-label="文章正文创作区">
          <div className="blog-studio__paper-head">
            <div className="blog-studio__title-capsule">
              <label htmlFor="title" className="visually-hidden">
                标题
              </label>
              <input
                ref={titleRef}
                type="text"
                className="blog-studio__title-input"
                id="title"
                name="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="输入文章标题…"
                autoComplete="off"
                required
              />
              <span
                className={`blog-studio__title-counter numeric${titleTone}`}
                aria-label={`标题字数 ${title.length} / ${BLOG_TITLE_MAX}`}
              >
                {title.length} / {BLOG_TITLE_MAX}
              </span>
            </div>

            <button
              type="button"
              className={`blog-studio__focus-toggle${focusMode ? ' is-active' : ''}`}
              aria-pressed={focusMode}
              aria-label={focusMode ? '退出专注模式' : '进入专注模式'}
              data-tooltip={focusMode ? undefined : '进入专注模式'}
              disabled={!!banInfo}
              onClick={() => setFocusMode((prev) => !prev)}
            >
              <Focus className="blog-studio__focus-icon" size={20} strokeWidth={1.75} aria-hidden="true" />
              <span className="blog-studio__focus-text-wrap" aria-hidden={!focusMode}>
                <span className="blog-studio__focus-text">专注模式</span>
              </span>
            </button>
          </div>

          <div className="blog-studio__editor-wrap" ref={editorWrapRef}>
            {!banInfo && (
              <MarkdownEditor
                id="editor"
                ref={editorRef}
                initialValue={initialMarkdown}
                initialSyntaxVersion={blog?.syntaxVersion ?? null}
                draftKey={isEdit ? undefined : DRAFT_KEY}
                format={format}
                referenceMode={isExternalVisibility && previewAsVisitor ? 'external' : 'expand'}
                onDraftFormatRestored={setFormat}
                title={title}
                height="auto"
                onNotify={showToast}
                onInitError={(value) => {
                  setFallbackValue(value);
                  setInitFailed(true);
                }}
              />
            )}
            {initFailed && !banInfo && (
              <div className="blog-studio__fallback">
                <p id="fallback-message" className="form-text">
                  Markdown 编辑器加载失败，已切换到基础文本输入框。
                </p>
                <textarea
                  id="fallback-editor"
                  ref={fallbackRef}
                  className="form-control blog-studio__fallback-input"
                  rows={20}
                  value={fallbackValue}
                  onChange={(e) => setFallbackValue(e.target.value)}
                />
              </div>
            )}
          </div>
        </section>

        {/* 右列：随行发布设置卡（含唯一 primary-solid 终结主 CTA，专注模式一并安全藏起） */}
        <div className="blog-studio__aside-wrap" aria-hidden={focusMode || undefined}>
          <aside className="blog-studio__settings" aria-label="发布设置">
            <h2 className="blog-studio__settings-heading">发布设置</h2>

            <div className="blog-studio__field">
              <label htmlFor="description" className="blog-studio__label">
                摘要
              </label>
              <div
                className="blog-studio__desc-box"
                onClick={(e) => {
                  if (e.target !== descRef.current) descRef.current?.focus();
                }}
              >
                <textarea
                  ref={descRef}
                  className="blog-studio__desc"
                  id="description"
                  name="description"
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="简短概括文章内容，将显示在文章列表卡片中…"
                  required
                />
                <div className="blog-studio__desc-foot">
                  <span
                    className={`blog-studio__counter-pill numeric${descTone}`}
                    aria-label={`摘要字数 ${description.length} / ${BLOG_DESCRIPTION_MAX}`}
                  >
                    {description.length} / {BLOG_DESCRIPTION_MAX}
                  </span>
                </div>
              </div>
            </div>

            <div className="blog-studio__field">
              <label htmlFor="category" className="blog-studio__label">
                栏目
              </label>
              <ExpandSelect
                id="category"
                name="category"
                value={categoryValue}
                onChange={setCategoryValue}
                groups={categoryGroups}
                ariaLabel={`栏目：${categoryLabel}`}
              />
            </div>

            <div className="blog-studio__field">
              <label htmlFor="visibility" className="blog-studio__label">
                可见范围
              </label>
              <ExpandSelect
                id="visibility"
                name="visibility"
                value={visibilityValue}
                onChange={(value) => setVisibilityValue(value as BlogVisibility)}
                groups={visibilityGroups}
                ariaLabel={`可见范围：${visibilityLabel}`}
              />
              <p className="blog-studio__hint">{VISIBILITY_DESCRIPTION[visibilityValue]}</p>

              <div
                className={`blog-studio__reveal${isExternalVisibility ? ' is-shown' : ''}`}
                aria-hidden={!isExternalVisibility}
              >
                <div className="blog-studio__reveal-inner">
                  <div
                    className={`blog-studio__sub-reveal${visibilityValue === 'public' ? ' is-shown' : ''}`}
                    aria-hidden={visibilityValue !== 'public'}
                  >
                    <div className="blog-studio__sub-reveal-inner">
                      <div className="blog-studio__public-warn" role="note">
                        公开后可能被第三方保存，改回站内不会收回已有副本。
                      </div>
                    </div>
                  </div>
                  <label className="blog-studio__switch-tile">
                    <span className="blog-studio__switch-copy">
                      <span className="blog-studio__switch-title">访客视角预览</span>
                      <span className="blog-studio__switch-desc">
                        访客不会展开剪贴板、投票和收藏夹引用；需要公开的文字请写入正文。
                      </span>
                    </span>
                    <span className="blog-studio__switch">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={previewAsVisitor}
                        onChange={(event) => setPreviewAsVisitor(event.target.checked)}
                        disabled={!isExternalVisibility}
                        tabIndex={isExternalVisibility ? undefined : -1}
                      />
                      <span className="blog-studio__switch-slider" aria-hidden="true" />
                    </span>
                  </label>
                </div>
              </div>
            </div>

            <div className="blog-studio__field">
              <span className="blog-studio__label">互动设置</span>
              <label className="blog-studio__switch-tile blog-studio__switch-tile--single" htmlFor="allowAnonymous">
                <span className="blog-studio__switch-title">允许读者以化名匿名评论</span>
                <span className="blog-studio__switch">
                  <input
                    type="checkbox"
                    role="switch"
                    id="allowAnonymous"
                    name="allowAnonymous"
                    defaultChecked={blog?.allowAnonymousComments ?? true}
                  />
                  <span className="blog-studio__switch-slider" aria-hidden="true" />
                </span>
              </label>
            </div>

            <div className="blog-studio__submit-row">
              <button
                type="submit"
                className="blog-studio__submit"
                disabled={saving || !!banInfo}
                aria-busy={saving || undefined}
              >
                {saving ? <ButtonSpinner /> : null}
                <span>{submitLabel}</span>
              </button>
            </div>
          </aside>
        </div>
      </form>
    </div>
  );
}
