# DESIGN.md — Raricy（聪明山）全站 UI/UX 统一设计规范（定稿）

> 状态：**已全面落地并持续维护（全站唯一设计规范）** · 范围：全站主站页面、公共组件与管理端。
> 玩具区（`/game/*`，19 个样式文件）保留各自独立美术风格，不纳入强制统一；其外围页面外壳与系统弹窗仍遵循站点令牌。

---

## 1. 文档定位与现行文档收敛关系

当前仓库并存三份视觉参考：`docs/design-philosophy.md`（设计理念）、`docs/frontend-styles.md`（以首页 / `/blog` / `/blog/[id]` 为基准的现行规范）、`docs/design-system.html`（交互预览页）。

盘点发现两份文档自身已出现口径漂移：
- **动效节奏漂移**：`docs/design-philosophy.md` 仍记录旧值（`480ms / 220ms`，换色 `250ms`，悬停 `200ms`，按下 `150ms`）；而 `docs/frontend-styles.md` 与源码（`_variables.scss`、`src/lib/motion.ts`）已全面收束为双轨 **`720ms`（形变档）/ `240ms`（反馈档）**。
- **阴影数量漂移**：`design-philosophy.md` §3/§4 写“只有两束光”，附录 A 与 `_root.scss` 实际为**三束光**（抬起 / 聚焦 / 开启态）。
- **语义边界漂移**：`design-philosophy.md` §9 已记录 `--color-star-primary` 被行内代码借用、通用 `.card` 仍为 `10px` 圆角，至今尚未收口。

**本文件定位**：作为全站 UI/UX 大统一的**唯一执行蓝本**。源码分阶段（Phase A–D）改造落地，并在交付阶段同步修正 `docs/design-philosophy.md` 与 `docs/frontend-styles.md` 中的漂移条目。

---

## 2. 核心设计准则

1. **三阶无边纸面 + 自适应半透层**：靠「页面底 → 卡片底 → 卡内嵌底」三阶实色灰与留白建层级，深层嵌套/跨底色弱件用单一自适应半透层（`color-mix`）兜底；卡片、面板、输入框、按钮常态**无描边、无黑色阴影**。
2. **三阶同色梯度**：所有彩色交互统一沿 `透明灰（静默） → 10%–16% 淡底 + 主色字（待命/选中） → 100% 实底 + 白字（激发/确认）` 递进。
3. **单一品牌光源与零常态阴影**：全站严守**常态 0 投影、0 黑色/中性阴影**，仅保留 `_root.scss` 中真实的 3 束品牌蓝光（抬起 / 聚焦 / 开启态）；首页四张功能卡与个人主页积木墙按各自色相走同档柔光。
4. **形状即元素身份**：圆角不由页面随手决定，只表达元素形态（单行胶囊 `999px`、主卡 `30px`、多行/内嵌/贴边浮层 `20px`、次级块与查看器 `10px`、内联标记 `5px`、同壳半高 `H/2`、头像 `8%`、图标底座与纯图标钮 `50%`）。
5. **状态只动视觉、不动布局**：悬停/聚焦/按下/报错/加载严格**零 `scale()`、零 `translateY()`**、不改变尺寸，绝不挤动周围元素。
6. **两档节奏与同壳生长**：几何形变统一 `720ms cubic-bezier(0.16, 1, 0.3, 1)`，视觉反馈统一 `240ms ease-out`；下拉与展开面板必须与触发器同壳、同源、对位生长；`prefers-reduced-motion: reduce` 下所有过渡与循环装饰动画必须停止。
7. **文字只做功能**：遵守 `CLAUDE.md`，只写功能名、必要说明、操作提示与状态反馈，不新增装饰性副标题。

---

## 3. 全站现状不一致盘点汇总

基于对 `src/styles-scss/`（106 个主站文件，排除 `pages/game/`）、3 个 CSS Modules 及非玩具区 `src/**/*.tsx` 的全量扫描，现状主要存在 **8 类不一致**：

### 3.1 颜色与令牌不一致
| 问题类型 | 现状盘点 | 典型位置 |
| --- | --- | --- |
| **高危可读性缺陷：`--color-text-tertiary` 被当文字色** | `--color-text-tertiary`（`#dde4ee` / `#2b3036`）在浅/深底上对比度极低，规范明确禁作文字色，但仍在正文页被直接用作 `color` | `src/app/privacy/page.tsx:255`、`src/app/terms/page.tsx:192`、`src/app/components/Footer.tsx` 分隔符 |
| **语义色越界：`--color-star-primary` 被非收藏场景借用** | 规范限定仅用于收藏五角星，但文档行内代码与每日一言部分样式直接借用 | `components/_doc-prose.scss:67`、`pages/_daily-quote.scss:395`（注：每日一言若确为“收藏/私密一言集”语义需在文档中明文归属，否则分开） |
| **平行令牌体系：`--fd-*`（Fluent）残留** | `_root.scss` 维护了 18 个 `--fd-*` 别名变量；实际仅剩 5 个 SCSS 文件与 1 个 TSX 页面使用（共 58 处，其中 51 处集中在沙盒页 `_captcha-demo.scss`） | `pages/_captcha-demo.scss`（51 处）、`components/_markdown-editor.scss`（3）、`_image-picker.scss`（2）、`_user-picker.scss`（1）、`utilities/_text.scss`（1）、`app/oauth/authorize/page.tsx`（9 处内联） |
| **未定义 CSS 变量** | 引用了 `_root.scss` 中不存在的变量，产生静默回退风险 | `pages/blog/_reactive-md-controls.scss` 引用 `var(--text-sm, 1rem)` |
| **硬编码色值散布** | 15 个非游戏样式文件共出现 69 处非纯黑白硬编码色值（除代码高亮色与彩虹错误页外，包含手写遮罩与蓝光值） | `_checkin.scss` 手写 `rgba(37,99,235,0.5)`、`_profile.scss` 手写 `rgba(100,116,139,...)` 与 `rgba(0,0,0,0.55)`、`_chat.scss` 手写 `rgba(0,0,0,0.55)`、`_captcha-demo.scss` 手写 `#f4f4f6` 与 `rgba(0,0,0,0.45)`、`_header.scss`/`_image-hosting.scss`/`_daily-quote.scss` 裸写 `rgba(0,0,0,0.5)` 未走 `$scrim-modal` |
| **卡片悬停误换背景色** | 规范规定可点卡 hover 仅亮 `--shadow-card-brand`，保持卡片底色；剪贴板条目 hover 额外将底色变为 `--color-brand-secondary` | `pages/_clipboard.scss:137` |

### 3.2 字号体系不一致
- 全站主站样式出现 **126 种不同 `font-size` 取值**，在 `0.7rem–1.05rem` 高频区间极度碎片化：`0.7rem / 0.72rem / 0.74rem / 0.75rem / 0.76rem / 0.78rem / 0.8rem / 0.8125rem / 0.82rem / 0.85rem / 0.86rem / 0.875rem / 0.88rem / 0.9rem / 0.92rem / 0.925rem / 0.94rem / 0.95rem / 1rem / 1.05rem / 1.0625rem`。
- 多处辅助文字低于 `0.75rem` 下限（如 `0.7rem` 出现 17 次、`0.72rem` 出现 23 次、`0.65rem` 用于通知角标）。
- 同一功能角色字号不统一：表单说明 `.form-text` 为 `0.875rem`、`.form-hint` 为 `0.82rem`、富文本提示为 `0.75rem`；页面主标题在 `1.5rem / 1.75rem / 2rem / 3.2rem` 间无明确档位区分。

### 3.3 圆角与形状不一致
- 全站主站样式出现 **43 种不同 `border-radius` 取值**，大量偏离 5 档令牌（`5 / 10 / 20 / 30 / 999px`）：
  - **主卡片圆角混乱**：通用 `.card` 为 `10px`（`$radius-large`），`.vote-form` / `.favorite-item` 为 `0.5rem`（`8px`），`.favorite-detail__item` 为 `0.375rem`（`6px`），`.image-hosting-card` 为 `10px`，`.notification-card` / `.daily-quote-card--list` / `.clipboard-item`(窄屏) 为 `18px`，`.vote-item` / `.audit-detail-card` / `.legal-card` / `.user-card` 为 `20px`，`.article-card` / `.admin-appeal` / `.admin-row` 为 `22px`，`.bento-card` / `.story-card` 为 `24px`，而基准样本（博客/设置/OAuth/工具/管理面板）为 `30px`（窄屏 `20px`）。
  - **按钮非胶囊 / 图标钮非圆形**：`.vote-form__submit`（`0.375rem`）、`.vote-form__remove-option` / `.vote__copy-btn` / `.btn-close`（`0.25rem`）、`.image-hosting-card__btn`（`5px`）、`.notification-action-btn` / `.trade-chart__zoom-btn`（`8px`）、`.feed-modal__amount-btn`（`10px`）、`.site-navbar-toggler`（`6px`）。
  - **单行输入框非胶囊**：`.chat-main__search` 为 `8px`，局部小控件仍用 `6px / 8px`。
  - **标签/列表容器圆角混乱**：`.list-group` 为 `0.5rem`（`8px`），`.tool-card .tag` 为 `5px` 带边框，`.favorite-handle` / `.favorite-snapshot-note` 为 `0.375rem`（`6px`）。

### 3.4 阴影与描边不一致
- **黑影清理良好**：全站主站已实现 **0 处黑色/中性外阴影**。
- **非令牌阴影仍有 6 个文件残留**：
  - `_form-controls.scss`（`.is-invalid:focus`、`.form-check-input:focus`）与 `_tool-new.scss`（`.form-check-input:focus`）仍用 `0 0 0 3px var(--color-brand-secondary / --color-warning-secondary)`，未统一走 `--shadow-focus-brand` 或标准 `:focus-visible`。
  - `_chat.scss` 用 5 处 `0 0 0 2px ...` 模拟外环；`_profile.scss` 用 2 处 `inset 0 0 0 1px rgba(100,116,139,...)` 模拟内描边；`_checkin.scss` 脉冲关键帧硬编码 `rgba(37,99,235,0.5)`。
- **结构性描边仍分布在多个历史功能页**（扣除正文表格/引用/`hr` 与代码高亮后）：
  - **按钮描边**：`.btn--ghost`（投票页）、`.frame-buster__btn`、`.feed-modal__amount-btn`（`2px solid`）、`.market-quick__btn`、`.market-picker__page-btn`、`.image-hosting-card__btn`、`.vote-form__remove-option`、`.vote-form__add-option`（虚线）。
  - **小标签 / 状态块描边**：`.tool-card .tag`、`.devtool-badge`、`.favorite-handle`、`.md-upload-chip`、`.md-authoring__completions`、`_captcha-demo.scss`（7 处）。
  - **表单控件描边**：`_tool-new.scss` 覆写 `.form-check-input` 为 `1.5px solid var(--color-border)` 方形复选框。

### 3.5 间距、断点与层级不一致
- **间距混用三套单位**：`$space-*`（4px 倍数）、`--fd-space-*`、裸 `px`（大量 `5px / 6px / 10px / 14px`）与 `rem`（`0.25rem / 0.35rem / 0.5rem / 0.75rem / 0.875rem`）混写，且 `$space-*` 缺少常用的 `20px` 档位导致到处手写 `20px`。
- **响应式断点极度分裂**：`abstracts/_breakpoints.scss` 定义了 `576 / 768 / 992 / 1200px`，但全站裸写 `@media` 超过 20 种不同临界值（`max-width: 768px` 69 次、`767px` 12 次、`767.98px` 9 次、`991px` 5 次、`575px` 3 次、`575.98px` 2 次、`480px` 6 次、`560px` 4 次、`640px` 3 次、`900px` 10 次等），且 `bp.down()` 含端点与手写 `max-width: 767.98px` 语义混用。
- **Z-Index 局部散落**：除 4 档全局令牌外，局部存在裸写 `z-index: 1000`（`pages/blog/_blog.scss`）、`90`（`admin/_common.scss`）、`80`（`blog/_directory.scss`）、`60`（`_chat.scss`），缺少明确的“页内局部浮层（`< $z-header`）”变量阶梯。

### 3.6 动效与过渡不一致
- **25 处 `transition: all` 违反明确禁令**：包括基准外壳 `layout/_header.scss`（3 处：`.notification-btn`、`.theme-toggle-button`、`.checkin-indicator`，且同时带 `padding: 14px 14px !important`）、`pages/blog/_blog.scss`（1）、`pages/blog/_menu.scss`（1）、`pages/_home.scss`（1）、`_vote.scss`（6）、`_fish-market.scss`（5）、`_story.scss`（3）、`_fish.scss`（2）、`_clipboard.scss`（1）、`_docs.scss`（1）、`_profile.scss`（1）。
- **无障碍漏网**：顶栏三颗无限呼吸动画（`.site-link__dot`、`.notification-badge.has-notifications`、`.checkin-badge` 的 `pulse 2s infinite`）未纳入 `@media (prefers-reduced-motion: reduce)` 关闭列表。
- **好消息**：全站主站已实现 **0 处悬停 `translateY(-...)`** 与 **0 处 `max-height` 过渡**。

### 3.7 四大核心控件体系分裂
| 控件 | 现状分裂情况 |
| --- | --- |
| **按钮** | ① `.button` + `.button-primary / -secondary / -warning`（px 尺寸）；② Bootstrap 遗留 `.btn` + `.btn-primary / -secondary / -outline-secondary(67处) / -outline-primary / -outline-danger / -danger / -warning / -success / -info / --ghost / --danger-soft / --quiet`（rem 尺寸）；③ `.action-button`（剪贴板等）；④ 16 个样式文件手写未复用 mixin 的定制按钮（其中多处带边框、非胶囊或旧态 hover）。 |
| **输入框与选择器** | ① 标准 `.form-control` / `.form-select`；② 页面重抄 `field-surface`（如 `.settings-input`、`vote-form input`、`.chat-main__search`）；③ 18 个 TSX 文件仍使用原生 `<select>`（与 `ExpandSelect` 同壳下拉体验割裂）；④ **复选框存在 3 套完全不同外观**：全局 `.form-check-input`（无边框圆点）、`_tool-new.scss`（`6px` 描边方框+白勾）、`_comments.scss`（`20px` 圆形+白勾+`--shadow-glow-brand`）。 |
| **卡片** | 32 个文件各自定义 `*card*` 类，圆角覆盖 `6 / 8 / 10 / 16 / 18 / 20 / 22 / 24 / 30 / 36px` 共 10 档，内距在 `14px` 到 `34px` 间各行其是。 |
| **弹窗 / 对话框** | 14 个文件存在 4 套实现机制：① `.modal`（常驻 + `.is-open` + transition 80vh 退场）；② `.modal-overlay`（挂载卸载 + `.show` + `@keyframes`）；③ 自定义独立外壳（`.oauth-modal-overlay`、`.bento-modal`、`.feed-modal`、`.frame-buster`、`.image-hosting-preview`）；④ 原生 `<dialog>`（`DailyQuoteModal`、`ReactiveDocument`）。关闭按钮同时存在 `.btn-close`（`0.25rem` 方形）、`.feed-modal__close-btn`（灰底胶囊）、`50%` 圆形关闭钮等多种形态。 |

---

## 4. 统一视觉基础令牌（目标规范）

> 唯一真相源：`src/styles-scss/base/_root.scss`、`src/styles-scss/abstracts/_variables.scss`、`src/styles-scss/abstracts/_breakpoints.scss`、`src/lib/motion.ts`。

### 4.1 颜色系统（Color Tokens）

保留并强化 `--color-*` 体系，**全面废弃 `--fd-*` 平行别名**。

| 分组 | 令牌 | 浅色 (`light`) | 深色 (`dark`) | 唯一职责与红线 |
| --- | --- | --- | --- | --- |
| **表面一阶** | `--color-background-page` | `#F8FAFC` | `#131517` | **仅作整页纸底**，不再回借给卡片内字段/下拉外壳 |
| **表面二阶** | `--color-background-card` | `#FFFFFF` | `#181A1D` | 顶栏、页脚、主卡片、展开外壳、弹窗 |
| **表面三阶** | `--color-background-content` | `#F3F5F8` | `#1E2227` | **一切卡内嵌件与弱表面唯一实色灰**：输入框、搜索框、收起态下拉外壳、滑块轨道、二级评论、代码块、引用块、骨架屏、主评论面板、灰底标签（原 `--color-background-subtle` 收编并入此档） |
| **自适应半透层** | `--color-surface-tint` / `--color-control-idle` | `color-mix(in srgb, var(--color-text-primary) 6% / 10%, transparent)` | 同公式自动反相提亮 | 穿透任意父底色（L0/L1/L2）的边缘兜底：`6%` 用于四层嵌套回复框、跨层行内 `<code>`、表格/列表行悬停；`10%` 用于样式 2 单选/复选未选中静默底 |
| **高亮 / 未读** | `--color-background-highlight` / `-card-unread` | `#EEF2FF` / `color-mix(L1 94%, brand 6%)` | `#1A2040` / `color-mix(L1 91%, brand 9%)` | 选中高亮区 / 未读通知卡（废除 `#FFFDF0` 泛黄底，深浅统一为标准 `L1` + 清透品牌蓝微染，与标准 `L1` 已读卡保持 1:1 同构相对关系） |
| **文字主 / 辅** | `--color-text-primary` / `-secondary` | `#0F172A` / `#64748B` | `#F1F5F9` / `#94A3B8` | 正文与标题 / 元信息、占位符、次级按钮、弱化说明 |
| **分隔与灰底** | `--color-border` / `--color-text-tertiary` | `#E2E8F0` / `#DDE4EE` | `#334155` / `#2B3036` | 表格行线与导航竖线 / 禁用轨道与灰态底。**红线：`--color-text-tertiary` 禁止用于任何可读文字 `color`** |
| **品牌蓝** | `--color-brand-primary` / `-secondary` | `#2563EB` / `rgba(37,99,235,.10)` | `#23A5FF` / `rgba(35,165,255,.10)` | 主行动、选中、聚焦、鱼干投喂 |
| **警示红** | `--color-warning-primary` / `-secondary` | `#EA3B3B` / `rgba(255,47,47,.10)` | `#FF3535` / `rgba(255,53,53,.10)` | 危险/删除、错误提示、点赞态、跌 |
| **成功绿** | `--color-success-primary` / `-secondary` | `#10B981` / `rgba(16,185,129,.10)` | `#10B981` / `rgba(16,185,129,.12)` | 成功提示、评论统计、签到徽点、涨 |
| **收藏黄** | `--color-star-primary` / `-secondary` | `#F1C40F` / `rgba(241,196,15,.12)` | `#FFD93D` / `rgba(255,217,61,.14)` | **仅限收藏星标语义**（含收藏夹与每日一言私密收藏；禁止用于行内代码等非收藏装饰） |
| **分类强调色** | `--color-accent-{blue,amber,cyan,violet}` + `-soft` | `#3B82F6` / `#F59E0B` / `#06B6D4` / `#8B5CF6` (12%) | `#60A5FA` / `#FBBF24` / `#22D3EE` / `#A78BFa` (16%) | 区分并列项（功能卡、可见性标签、警告提示条琥珀），不承载危险语义 |

**个人主页积木墙专属色（Tone）**：`--color-tone-{blue,mint,apricot,violet,rose,graphite}` 与 `--color-tone-ink-2` / `--color-tone-inset` 仅限 `/u/[id]` 积木墙卡片使用，不外借。

**全局微状态与视觉卫生收口**：
- **自动填充（Autofill）覆写**：全局覆写 `input:-webkit-autofill`（及 `:hover` / `:focus`），用大尺寸 `inset` 内阴影压回 `--color-background-content` 并锁定 `-webkit-text-fill-color: var(--color-text-primary)`，消除浏览器默认黄/蓝填充块。
- **文本选中态（`::selection`）**：统一为柔和品牌蓝半透底（`color-mix(in srgb, var(--color-brand-primary) 20%, transparent)`），文字保持当前前景色。
- **禁用态（`:disabled`）**：全站表单控件与按钮统一 `opacity: 0.45; cursor: not-allowed;`，不另画灰边框。
- **图标、滚动条与头像收编**：`lucide-react` 图标全站统一线宽 `strokeWidth={1.75}`（`≤14px` 微标允许 `2`），按钮图文间距 `6px–8px`；抽离共享滚动条 mixin（无轨道背景、胶囊细条、明暗自适应）；收编全站漏网的 2 处头像圆角统一为 `8%`。

### 4.2 排版与字号阶梯（Type Scale）

字体家族保持自托管四栈，**不引入中文字体包**，并在 `--font-body` 显式补齐跨平台系统中文无衬线回退栈（优先 `Noto Sans SC / Noto Sans`，再回退微软雅黑）：`'Kumbh Sans', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Noto Sans', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Segoe UI', sans-serif`；其余三栈不变：`--font-brand`（Outfit）、`--font-mono`（JetBrains Mono）、`--font-numeric`（Raricy Numeric + `tabular-nums`，所有金额/计数/页码/时间必填）。

**字重收束为 4 档整数**（弃用 `bold / normal / 650`，`800` 收回 `700` 或仅限纯英文舞台特例，防中文伪粗体）：
- `400`（正文 / 阅读 / 输入 / 辅助说明）
- `500`（轻元信息 / 表单 label / 导航项；不靠 `500` 承担主层级，防 Windows 雅黑退回 `400`）
- `600`（按钮 / 卡片标题 / H2-H3 / 弹窗标题 / 当前选中态）
- `700`（页面 H1 / 品牌名 / 关键数字强调 / 正文 `<strong>`）

将全站 126 种碎片字号收束为 **8 级标准字阶**（后续可在 `_variables.scss` 或 `_root.scss` 中沉淀为具名令牌）：

| 档位 | 推荐值 | 字重 / 行高 | 适用场景 | 收编掉的碎片值 |
| --- | --- | --- | --- | --- |
| **Display** | 首页 `clamp(4.5rem,7.5vw,6.75rem)`；功能大 Hero `3.2rem` | 700（纯英文舞台特例 800） / 1.15 | 首页首屏、博客目录满幅 Hero | — |
| **H1 / 页标题** | 桌面 `1.75rem`（窄屏 `1.5rem`）；文章标题 `clamp(1.75rem,3.4vw,2.625rem)` | 700 / 1.25–1.3 | `PageHeader`、管理端标题、独立功能页标题 | `1.55rem`、`1.8rem`、`2rem`（除特大舞台外） |
| **H2 / 区段标题** | `1.3rem`（窄屏 `1.15rem`） | 600–700 / 1.35 | 卡片主标题（`.blog-item`）、弹窗标题、设置区块标题 | `1.25rem`、`1.35rem`、`1.2rem` |
| **H3 / 子标题** | `1.05rem` | 600 / 1.4 | 紧凑列表卡标题、侧栏标题、表单分组头 | `1.0625rem`、`1.1rem`、`1.125rem` |
| **Body Large** | `1.15rem`（窄屏 `1.1rem`） | 400 / 1.8–2.0 | 博客/故事/文档长文阅读正文 | — |
| **Body** | `0.95rem`（控件与紧凑列表 `0.9rem`） | 400–500 / 1.5–1.6 | 常规正文、摘要、按钮、输入框、表格单元 | `0.92rem`、`0.925rem`、`0.94rem`、`1rem`（注：触屏输入框保持 `1rem` 防 iOS 缩放） |
| **Small / Meta** | `0.85rem`（极密辅助信息 `0.8rem`） | 400–500 / 1.45–1.5 | 表单说明、元信息、小按钮、分页、时间戳 | `0.8125rem`、`0.82rem`、`0.86rem`、`0.875rem`、`0.88rem`、`0.78rem` |
| **Micro（下限）** | `0.75rem` | 500–600 / 1.3 | 胶囊标签、统计徽标、眉标、键盘快捷键提示 | `0.7rem`、`0.72rem`、`0.74rem`、`0.76rem`（仅通知多位数角标允许 `0.65rem` 特例） |

### 4.3 圆角阶梯（Radius Scale）

全站 43 种圆角严格收束为 **5 档令牌 + 同壳半高 + 2 类身份形状**，禁止新增 `3px / 4px / 6px / 8px / 12px / 14px / 15px / 16px / 18px / 22px / 24px / 26px` 等散落值：

| 令牌 | 取值 | 语义与唯一落点 |
| --- | --- | --- |
| `$radius-max` | `999px` | **一切固定单行可操作物、单行列表/选择行、行内代码与标签**：主/次/切页按钮、单行输入与只读单行框、搜索框、下拉触发、分段滑块、分页、单行榜单/选人/菜单项、单行附件条、无下划线轻胶囊链接、行内 `<code>`（配整数 `2px` 纵距 + `8–10px` 横距防错位防拥挤）、栏目/状态/读数胶囊、开关轨道、Toast、滚动条 |
| `$radius-card` | `30px` | **所有桌面端主卡片与容器**：博客卡、通知卡、剪贴板卡、投票卡、收藏夹卡、图床/音频卡、设置卡、表单卡、管理面板、模态弹窗（`≤768px` 统一降一档为 `20px`；首页桌面 4 功能卡 `36px` 为舞台特例） |
| `$radius-field` | `20px` | **多行字段、内层容器、贴边浮层与限幅胶囊**：`textarea`、`RichComposer`、楼中楼子评论卡、卡内嵌套子卡、移动端主卡、贴边弹出菜单 / 表情面板 / `@` 提及浮层；以及**默认单行但长文案可能折行的条目**（投票选项、收藏/规则勾选行、开发者工具结果行、Reactive MD 状态徽标/图例——单行 `≤44px` 时几何等价于完整胶囊，折行时自动封顶防畸变） |
| `$radius-large` | `10px` | **次级多行块与媒体容器**：提示条（`.alert`）、两行列表项（标题+摘要/邮箱/副标题）、正文引用卡、图片缩略图、3 个内容/图片查看器（由 `8px` 收编）、弹窗内 `.list-group` |
| `$radius-small` | `5px` | **内联微元素与复选框**：`<kbd>` 键盘按键、复选框外框、极小焦点框 |
| 同壳展开 | `height / 2` | 展开后锁死半高：`42px → 21px`、`48px → 24px` |
| 身份形状 | `8%` / `50%` | `8%` **仅用于头像**；`50%` **仅用于淡底图标底座、单选框与所有纯图标按钮**（含顶栏汉堡 `.site-navbar-toggler`、关闭钮、删除/已读图标钮、富文本工具条钮、折叠箭头钮） |

### 4.4 光晕、边框、遮罩与层级

- **光晕三束（唯一合法阴影；全站严守常态 0 投影、0 黑影）**：
  - `--shadow-card-brand`（Light `0 2px 25px rgba(37, 99, 235, 0.15)` / Dark `0 2px 20px rgba(35, 165, 255, 0.1)`）：固定顶栏、页脚、吸顶态工具条（常态 0 投影）、展开中的同壳面板、贴边浮层菜单、**整卡可点**卡片的 `:hover`（绝不给静态或叠层常态卡片加阴影）。
  - `--shadow-focus-brand`（Light `0 0 25px rgba(37, 99, 235, 0.28)` / Dark `0 0 20px rgba(35, 165, 255, 0.32)`）：0 偏移均匀散光；所有表单字段（含单行、多行、富文本面板、搜索框、分页输入）、收起态下拉外壳悬停/聚焦与可聚焦卡片的焦点反馈。淘汰 `0 0 0 3px ...` 等自定义 ring。
  - `--shadow-glow-brand`（Light `0 2px 14px rgba(37, 99, 235, 0.35)` / Dark `0 2px 14px rgba(35, 165, 255, 0.38)`）：小型圆形开关/勾选钮/未读蓝点/滑杆拇指的开启态发光。
- **边框白名单（除此以外一律 `border: none`）**：
  1. 正文内容语义线：表格单元格底线、`blockquote` 左线、正文 `hr`、正文标题底线、顶栏品牌与导航间竖线。
  2. 拖放上传区：`2px dashed var(--color-border)`（图床、格式转换、网络工具拖放框）。
  3. 聊天气泡特定皮肤（`blue-outline-square` 等商品皮肤）。
  4. 焦点无障碍轮廓：按钮与链接键盘聚焦用 `:focus-visible { outline: 2px solid var(--color-brand-primary); outline-offset: 2px; }`。
- **遮罩两档**：全站禁止裸写 `rgba(0,0,0,0.45 / 0.5 / 0.55)`，统一引用 `$scrim-modal`（`rgba(0,0,0,0.5)`）与 `$scrim-viewer`（`rgba(0,0,0,0.8)`）。
- **Z-Index 两层阶梯**：
  - 页内局部层（新增建议变量）：`$z-sticky: 40`（吸顶筛选条）、`$z-drawer: 80`（窄屏悬浮侧栏 / 聊天抽屉 / 管理侧栏），严禁出现裸写 `1000`。
  - 全局浮层（保持现有 4 档）：`$z-header: 1030`（移动蒙版 `1029`）、`$z-modal: 1050`、`$z-viewer: 1060`、`$z-alert: 1100`。

### 4.5 间距与断点

- **间距令牌（4px 基准，补齐 `$space-5`）**：
  - `$space-1: 4px` · `$space-2: 8px` · `$space-3: 12px` · `$space-4: 16px` · **`$space-5: 20px`（新增）** · `$space-6: 24px` · `$space-8: 32px`。
  - 卡片内距规范：桌面标准主卡 `$space-6`（`24px`）或 `20px 24px`；大表单/设置卡 `$space-8`（`32px`）；窄屏统一收一档（`$space-4` 或 `$space-6`）。
- **容器与列宽**：
  - 常规页面：统一 `@include m.site-width-ladder`（`<992px` 全幅 / `≥992px` `960px` / `≥1200px` `1140px`，左右内距 `$space-4` `16px`）。
  - 长文阅读页：`max-width: 900px`（外含边距 `940px`）。
  - 窄单列表单页（登录 / 注册 / OAuth 授权 / 投票创建）：`max-width: 600px`（或投票详情 `720px`）。
- **断点统一**：
  - 统一使用 `abstracts/_breakpoints.scss` 的 4 档（`$bp-sm: 576px` / `$bp-md: 768px` / `$bp-lg: 992px` / `$bp-xl: 1200px`）+ 顶栏专属 `808px`。
  - 逐步清退 `480 / 560 / 640 / 767 / 767.98 / 900 / 991` 等非标裸写断点（注意 `bp.down()` 含端点，改造时逐页核对 `768px` 临界表现）。

### 4.6 动效规范

- 仅允许使用 `$motion-duration`（`720ms`）+ `$motion-easing`（`cubic-bezier(0.16, 1, 0.3, 1)`）与 `$feedback-duration`（`240ms`）+ `$feedback-easing`（`ease-out`）。
- **零 `transition: all`**：全部 25 处改为显式属性列表（如 `color, background-color, box-shadow`）。
- **无障碍完整覆盖**：顶栏三颗呼吸圆点（`pulse`）、任何 `@keyframes` 循环动画，以及 `_reset.scss` 中 `*` 的颜色/背景全局过渡，必须在 `@media (prefers-reduced-motion: reduce)` 中停用（`animation: none; transition: none;`）。

---

## 5. 五大核心控件统一规范

### 5.1 按钮（Button）

- **唯一交互配方**：所有按钮必须 `@include m.btn-primary`、`m.btn-secondary` 或 `m.btn-tab`，严禁手写悬停位移或 `opacity: 0.9` 冒充三态。
- **语义变体（层级 × 严重性）**：
  - `primary-solid`（**唯一终结主 CTA**：常态 `--color-brand-primary` 实蓝底 + 白字，hover 微亮/深并亮 `--shadow-glow-brand`，严格零 `scale()`/位移；**铁律：每弹窗 / 每表单最多 1 枚**，专用于「发布 / 保存 / 提交 / 登录 / 确认」等终结落槌动作）。
  - `danger-solid`（**对称终结危险 CTA**：常态 `--color-warning-primary` 实红底 + 白字，hover 微亮/深并亮柔红光，严格零 `scale()`/位移；**仅限危险确认弹窗唯一终结确认按钮，每弹窗最多 1 枚**，对应 16 处原生 `confirm()` 替换场景）。
  - `primary` / `primary-soft`（**行内轻主操作**：10% 淡蓝底 + 品牌蓝字 → hover 实蓝白字，用于搜索框内嵌搜索钮、添加项、卡片内轻主操作）。
  - `secondary`（彻底无边框：透明灰字 → 品牌蓝淡底 → 实蓝） / `tab`（同次级 + `.is-active` 常驻淡底，不闪实底）。
  - `danger`（主危险：淡红底 + 红字 → 实红底 + 白字）/ `danger-secondary`（次级危险：透明红字 → 淡红底 → 实红底）。
  - `success`（仅限“通过/确认成功”类操作，沿绿三阶）。
- **尺寸档位统一（3 档 + 纯图标圆钮）**：
  - `sm`：`min-height: 32px`、`padding: 4px 12px`、`font-size: 0.85rem`（表格行操作、紧凑列表）。
  - `md`（默认）：`min-height: 40px`（触屏抬至 `44px`）、`padding: 8px 18px`、`font-size: 0.9rem`（常规表单、弹窗、工具栏）。
  - `lg`：`min-height: 44px`、`padding: 10px 24px`、`font-size: 0.95rem`（页面主 CTA、提交键）。
  - **纯图标按钮（Icon Button）**：一律 `border: none; border-radius: 50%`；桌面 `32px`（工具条紧凑 `30px`、页面主返回/操作 `40–48px`），触屏通过实际尺寸或伪元素外扩保证 `≥44×44px` 命中区。
- **类名收敛策略**：
  - 保留 `.btn` + 语义修饰符作为通用原子类，逐步将 `.button-primary / -secondary / -warning`、`.action-button` 与 Bootstrap 遗留 `.btn-outline-* / .btn-info` 映射或收敛到三档语义，**不再新增 `.button-*` 或手写带边框按钮**。
  - 投票页 `.btn--ghost` 取消 `1px` 描边，直接归入无边框 `btn-secondary`，实现全站按钮 100% 无边框。

### 5.2 输入框、选择器与开关（Form Controls）

- **单行输入（`input` / `.search-input`）**：`@include m.field-surface`，`border: none`，`border-radius: $radius-max (999px)`，底色统一 **`--color-background-content`**（与收起态下拉外壳、滑块轨道同一档灰，无论在白卡内还是页面纸底上均保持一致层级；浅 `#F3F5F8` / 深 `#1E2227`）；高度统一 `42px`（表单）/ `44px`（管理端与触屏），聚焦只亮 `--shadow-focus-brand`。
- **多行输入（`textarea` / `RichComposer`）**：`@include m.field-surface`，`border-radius: $radius-field (20px)`，内距 `12px 16px`。
- **内嵌按钮搜索框**：统一复用 `.search-field`（外层胶囊输入 + 右侧距边 `4px` 内嵌 `btn-primary` 胶囊按钮），输入非空时统一显示内嵌 `×` 清空按钮（`50%` 无边框圆钮 + 44px 隐形触控热区），淘汰独立的带间距方形搜索条。
- **4 类隐藏表单控件补齐（定稿于 `docs/details-audit-demo.html`）**：
  - **文件选择条 `.filepick`**：底色从 `L0` 迁至 `L2`（`--color-background-content`），清空按钮补足 `44×44px` 隐形触控热区。
  - **密码显隐切换**：全站 9 处 `type="password"` 输入框统一内嵌无边框圆形显隐眼切换按钮（44px 触控热区、`aria-label` 同步状态）。
  - **原生折叠 `<details>/<summary>`（20 处）**：隐藏浏览器原生黑三角，统一左侧 `ChevronRight` 旋转图标（展开 `90deg`、`240ms`）+ 胶囊悬停反馈。
  - **范围滑杆 `input[type="range"]`**：自定义无边框 `L2` 胶囊轨道 + 品牌蓝圆形滑块与拖动/聚焦发光（`--shadow-glow-brand`）。
  - **拖放上传区 `MediaDropZone`**：补齐键盘可达（`role="button" tabindex="0"`、`Enter`/`Space` 触发、`:focus-visible`）+ 文件拖入时柔和品牌淡蓝底高亮。
- **下拉选择器（`ExpandSelect` 与 `BlogCategorySelect` 交互拉齐）**：
  - **触发与悬停统一**：收起态外壳在真实鼠标悬停（`@media (hover: hover) and (pointer: fine)`）或键盘聚焦（`:focus-within`）时**仅亮 `--shadow-focus-brand`**（光晕挂在外壳上不被裁剪，触发钮不换底色、不闪实蓝）；展开后外壳切换为 `--color-background-card` + `--shadow-card-brand`，去掉聚焦光晕。
  - **选项字色统一**：选项列表一律沿 `btn-tab` 口径——未选项 `--color-text-secondary`（次级灰字），悬停/当前选中项 `--color-brand-secondary` + `--color-brand-primary`（品牌淡底蓝字）。
  - **几何分工**：全站 17 处原生 `<select>`（业务表单、管理端筛选与工具区）统一替换为 `ExpandSelect`（固定 `100%` 宽 + 自动向上翻转 `.is-up` + 键盘导航，替换时核对表单取值避免 `form.elements.namedItem` 踩坑）；博客目录筛选条 `BlogCategorySelect` 保留按文字自适应横向伸缩与二级子栏目折叠，触发交互与外壳光晕同 `ExpandSelect` 拉齐。
- **单选框（Radio）与复选框（Checkbox）统一**：
  - 两者尺寸（桌面 `20px`、触屏 `24px`）、无边框表面、三态色梯、内部白 `✓` 图标与开启态 `--shadow-glow-brand` 光晕完全一致，**只有外框形状区别**：
    - **单选框（Radio）**：`border-radius: 50%`（圆形）
    - **复选框（Checkbox）**：`border-radius: $radius-small (5px)`（圆角矩形）
  - **四态表现（样式 2）**：空闲为干净淡灰底 `var(--color-control-idle)`（`color-mix(in srgb, var(--color-text-primary) 10%, transparent)`，内部留空不画 `✓`） → 悬停转 `--color-brand-secondary` → 按下转 `--color-brand-primary` → 选中态为 `--color-brand-primary` 实底 + 居中白色 `✓` + `--shadow-glow-brand`；键盘聚焦走 `:focus-visible { outline: 2px solid var(--color-brand-primary); outline-offset: 2px; }`。
  - 彻底清除全局圆点、`_tool-new.scss` 描边方框覆盖与评论区圆形复选框的三套分裂实现。
- **触屏防缩放与热区**：`@media (hover: none) and (pointer: coarse)` 下所有可编辑控件强制 `font-size: 1rem`；单选/复选必须保证整行 `<label>` 可点，纯图标按钮视觉维持 `32–36px` 精致尺寸同时用透明伪元素（如 `::after { inset: -6px }`）外扩隐形热区至 `≥44×44px`。
- **多字段表单报错定位**：继续保持零边框、零错误 div 的纯 Toast 口径不变；多字段表单校验失败时自动滚动并 `focus()` 到第一个出错字段，配合短暂警示红聚焦光晕帮助定位。
- **高频交互纪律**：所有动效可随时打断、关闭瞬间释放指针不锁操作；全面使用 `:focus-visible` 替代 `:focus` 避免鼠标点击残留焦点框；异步提交态保持按钮等宽不挤动相邻按钮。

### 5.3 卡片（Card）

- **主内容卡**：`background: var(--color-background-card)`、`border: none`、`box-shadow: none`、`border-radius: $radius-card (30px)`（`≤768px` 降为 `$radius-field (20px)`）、内距 `$space-6`（宽裕区 `$space-8`）。
  - 同步将全局 `.card` 从 `$radius-large (10px)` 升级为 `$radius-card (30px)`（窄屏 `20px`），并对齐投票、收藏、通知、图床、每日一言、后台列表卡。
- **整卡可点态**：仅整卡为链接/点击热区时添加 `transition: box-shadow $feedback-duration $feedback-easing`，`:hover` 仅亮 `--shadow-card-brand`，**不改底色、不描边、不位移**；键盘 `:focus-visible` 亮 `--shadow-focus-brand`。**移动端触屏专属可点信号**：桌面端保持无多余图标的纯粹纸面；仅在 `@media (hover: none) and (pointer: coarse)` 下为整卡可点的列表项补充轻箭头/动作引导，弥补触屏无 hover 的认知盲区。
- **卡内嵌套卡 / 列表项卡**：`background: var(--color-background-content)`、`border-radius: $radius-field (20px)`（紧凑信息条或缩略图块用 `$radius-large (10px)`）。

### 5.4 弹窗与对话框（Modal & Dialog）

- **唯一视觉骨架**：
  - 遮罩：`@include m.modal-scrim`（`$scrim-modal`，`z-index: $z-modal`，含安全区留白，整层 `overflow-y: auto`）。
  - 卡片：`@include m.modal-card($width)`（默认 `500px`，宽双栏 `560px`，无阴影、`30px` 圆角、`margin: auto` 居中兼容超高内容）。
  - 内部结构：标题栏、内容区、底部操作栏（默认右对齐，双端分布用 `--split`）**靠留白分段，不画分割线**。
  - 关闭按钮：统一 `50%` 圆形无边框次级图标钮（视觉 `32–36px`，触屏热区 `≥44×44px`），废弃 `0.25rem` 方形 `.btn-close`。
  - 动效：遮罩 `240ms` 淡入，卡片从视口底部 `720ms` 升起（`modal-enter` / `.modal.is-open`），均兼容 `prefers-reduced-motion: reduce`。
- **内容查看器（图片/图床预览）**：使用 `$scrim-viewer` + `$z-viewer`；3 个内容/图片查看器（`_image-zoom.scss` 等）圆角按内容图规范统一收编为 `$radius-large (10px)`（淘汰 `8px`）。
- **实现收敛（统一完整升起 + 落回 & 替换原生对话框）**：淘汰 `.modal-overlay`「关闭即卸载硬切消失」的断层体验；全站弹窗统一收拢为具备完整 `720ms` 升起 + `720ms` 落回、遮罩 `240ms` 淡入淡出、关闭瞬间 `pointer-events: none` 不锁交互、统一 `Escape` 关闭与关闭后焦点归还触发钮的统一弹窗外壳。同步抽离通用 `ConfirmModal`，**全面替换全站 16 处原生 `confirm()` / `alert()`**（常规确认配 `primary-solid`，删除/高危操作配对称 `danger-solid`）。新弹窗严禁再发明私有 overlay 类；已有自定义弹窗（`.feed-modal`、`.oauth-modal` 等）同步对齐。

### 5.5 标签、提示条、进度条、浮层菜单、分页、Toast 与提示气泡

- **标签 / 徽标**：一律 `$radius-max (999px)` + 无边框 + 淡底彩字（常规灰用 `--color-background-content` + `--color-text-secondary`，分类/状态用对应 `-soft / -secondary` + 主色），淘汰 `.tool-card .tag` / `.devtool-badge` / `.favorite-handle` 的 `5px–6px` 描边方框。
- **提示条（`.alert`）**：无边框、`$radius-large (10px)`、四态淡底同色字（补全 **`.alert-success`**，与 info 蓝 / warning 琥珀 / danger 红齐备），全系列统一左侧 `lucide-react` 语义图标。
- **进度条（`.progress`）**：移除旧式斜条纹装饰，改为 `L2`（`--color-background-content`）轨道上的纯净无边框胶囊进度条。
- **贴边浮层与弹出菜单**（`_sticker-picker.scss`、`_composer.scss`、`_markdown-editor.scss` 等）：统一 `$radius-field (20px)` + `L1` 卡底 + `--shadow-card-brand` + 零分割线 + `btn-tab` 胶囊选项 + `Escape`/外部点击关闭；`.md-editor` 外壳底色由 `L0` 收编至 `L2`（文章页底部 `BlogManageMenu` 为操作条内原地横向展开的 `L2` 胶囊，保持 `L2` 零阴影，不浮起）。
- **分页（`SitePager` 与 `AdminPager` 拉齐）**：保持 `btn-tab` 胶囊页码 + 胶囊跳页输入，统一 `44px` 触控热区与 `tabular-nums` 等宽页码。
- **Toast 与就地微反馈**：
  - 保持右上角长胶囊 + `color-mix(card 78%, accent 16%)` + `blur(14px)`，无阴影无边框；
  - 补全 5 项体验细节：移动端避让固定顶栏、多行文本圆角退让为 `20px`、关闭钮补足 `44×44px` 隐形热区、鼠标悬停暂停倒计时、同屏最多堆叠 `3` 条；
  - **就地复制反馈**：全站所有复制操作统一在触发钮上就地切换 `Copy → ✓`（持续 `1.5s` 自动复位），不再刷全局 Toast。
- **桌面轻量胶囊 Tooltip**：仅在 `@media (hover: hover) and (pointer: fine)` 下为高频纯图标按钮提供无边框柔和发光胶囊提示，触屏端不触发。

---

## 6. 全站专项体验与版式规范

### 6.1 加载动画、内容入场与异常兜底（定稿于 `docs/logo-loader-demo.html`）

- **全站不做骨架屏**：区块加载、页面加载与路由切换统一采用**原彩四色、零位移「空隙互补」Raricy Logo 动画**（三角形与正方形在每个对应角微缓、两圆形错峰呼吸缩放，彼此呼应补足空隙，严禁弹跳与位移）。
- **防闪烁与入场衔接**：加载指示器带 **`~200ms` 延迟显现**（快响应零闪烁）；内容就绪后使用平滑错峰入场过渡，不突兀硬切；按钮内联加载态使用 `currentColor` 细圆环，同时锁定按钮宽度防止挤压相邻控件。
- **路由级兜底补全**：新增全局路由 `src/app/loading.tsx`（复用 Logo 加载器）与 Raricy 视觉语言的全局异常页 `src/app/error.tsx`（无边白卡 + 功能文案 + 实蓝重试 CTA）。

### 6.2 空状态统一（`<EmptyState>`）

- 抽离全站通用 `<EmptyState>` 组件，收编各业务页散落的纯文字/简陋空态，分两档尺寸：
  - **整页空态**：柔光 `50%` 圆形淡底图标底座 + 简洁功能说明 + 可选主行动按钮（无装饰性副标题）。
  - **卡内紧凑空态**：轻间距居中排布，适配表格、评论区、侧栏与子区块。

### 6.3 招牌深浅色切换动效与图标（定稿于 `docs/theme-transition-demo.html`）

- **多波追击大雾化 View Transitions + 首页活态日落月升**：站内内容页定档 **`1450ms` 轻缓入柔长缓出曲线（`0.28, 0.08, 0.22, 1`）+ `48px` 起手柔晕 / `560px` C1 平滑羽化雾宽**，连续点击持续从按钮中心释放新的同心柔雾波向前追击，绝不倒流回收；配合 `.theme-instant-swap` 与 `mask-size: 100%` 彻底消除切换末尾的颜色跳闪；捕获阶段保持手型光标锁定、抑制连点双击选字，并放行滚动与 `resize`。**首页 `/` 不拍 View Transition 冻结截屏**，直接走 `@property` 天空渐变 + SVG 山景 `1100ms` 原生柔和色变，并由同一脉冲栈与同一曲线逐帧驱动 100% 活态日落月升（高速连点全程逆时针续转，零重影零穿帮）。
- **无缝 Apple 双层同心反相圆图标（仅留动画 1）**：内外反向旋流，时长与缓动与页面波完全同频；外弧 `r=9.45` 埋入外环、内弧 `4.78/4.98` 微叠消除任何亚像素缝隙；主题按钮保持独立顶层活态渲染，且严格零 `scale()`。
- **第三方组件同步**：`TurnstileWidget.tsx` 实时监听 `data-theme`，同步切换 `light` / `dark` 主题。

### 6.4 正文三套排版统一（定稿于 `docs/details-audit-demo.html`）

统一 `_blog.scss`、`_doc-prose.scss`、`_markdown-body.scss` 的阅读质感与细节：
- `_doc-prose` 主内容卡圆角由 `8px` 升级为 `30px`（窄屏 `20px`）；
- 代码块统一 `20px` 圆角（`$radius-field`）、`L2` 底色与右上角就地 `Copy → ✓` 复制按钮（遵循 `btn-secondary` 常态透明无补丁，`28px` 高 + `top/right: 6px` 与 `20px` 外圆弧精确同心契合）；
- 行内 `<code>` 统一 `$radius-max (999px)` 胶囊 + `--color-surface-tint`（`6%` 自适应半透底）+ `2px 10px`（紧凑区 `2px 9px`）充裕内距，从 `_doc-prose.scss` 移出 `--color-star-primary`；
- 评论/讨论内联图片去掉 `1px` 边框，统一 `10px` 圆角；
- 正文 `h1–h6` 补全 `scroll-margin-top: 96px` 避让固定顶栏；全站正文与元信息链接统一走无下划线轻胶囊（`@mixin inline-link`：常态品牌蓝、悬停品牌淡蓝胶囊、按下实蓝白字，支持多行折行，独立行动入口走 `@mixin btn-secondary` 胶囊）。

### 6.5 外壳、表格、抽屉与移动端适配

- **外壳与页脚卫生**：顶栏汉堡 `.site-navbar-toggler` 由 `6px` 改为 `50%` 圆形无边框图标钮；移动端 `_footer.scss` 清理 `<0.75rem` 过小字号、`!important` 与 `767px` 非标断点，社交图标补足 `44×44px` 隐形触控热区；面包屑与 `PageHeader` 统一左对齐节奏。
- **表格与宽表横滑**：`_table.scss` 悬停改用 `--color-surface-tint`（`6%`），数值列右对齐并开启 `tabular-nums`；`.table-responsive` 在可横滑边缘呈现柔和页面/卡片底色渐隐，不再硬切。
- **移动端抽屉与回顶决策**：全站移动端抽屉与蒙版统一 `720ms` 滑入滑出与安全区留白；**明确不新增全站「回到顶部」悬浮按钮**（防误触，且移动端原生点顶栏即可回顶）。

### 6.6 通知页与列表页宏观版式语言（定稿于 `docs/notifications-redesign-demo.html`）

以博客主页为视觉锚点，统一通知中心及同源单列列表页（收藏夹、投票箱、云剪贴板）的骨架与微交互：
- **博客对齐的 840px 骨架**：单列正文宽对齐博客主栏（`~840px`）；左对齐简洁 `PageHeader`（淘汰旧居中大标题与冗余计数器）；采用博客同款 `L1` 纯白大胶囊吸顶工具条（常态 0 投影平贴纸面，仅吸顶触发顶部页面底色渐隐蒙版 + `--shadow-card-brand` 抬起光）+ `.segmented` 筛选滑块 + 静默批量操作。
- **独立卡流与 2×2 空间纪律**：独立 `30px/20px` 卡片流；废除泛黄 `#FFFDF0`，未读卡走纯净 `L1`（深色 `#1B222C`）+ 紧贴用户名左侧的发光品牌蓝点；`8%` 方圆头像叠加 `50%` 镂空动作微标；右上角仅放纯时间戳，左下角放来源胶囊，右下角固定 `✓ / 🗑` 槽位（单点 `✓` 原地淡隐不塌陷宽度，保证 `🗑` 水平位移严格 **`0px`** 零误触；叠层态右下角显示叠层计数胶囊）。
- **0 常态阴影 3 层 iOS 纸面叠层**：支持已读自动叠层、纯已读天自动叠层与手动堆叠某天；三层叠纸**严守 0 常态阴影**，纯靠纸色微阶（`L1 → L2 → 微深`）区分层级，仅悬停顶卡时亮 `--shadow-card-brand`，且用纯 CSS 呼吸微移确保下方区块 **`0px` 布局位移**；单点 `✓` 原地留位不抽卡（在日分组头露出「收起已读」），仅批量「全部已读」显式折回；持久 DOM 驱动双向可打断 `720ms` 错峰扇形展开/收回（动画用 `height + overflow: hidden`，禁止 `clip-path` 裁切光晕）+ `grid-template-rows: 1fr → 0fr` 整天折叠。
- **格式塔接近律 5 档间距阶梯**：左置一体化分组头（如 `今天 5 ⌃` / `已读 3 ⌃`，内部 `6px`）`<` 分组头到首卡 `8px` `<` 同组卡间距 `12px` `<` 未读与已读分区 `24px` `<` 天与天之间 `40px`。

---

## 7. 分阶段治理路线图（Phase A–D）

遵循「先底座、后基建与高频、再长尾与清理、最后文档回写」，每阶段按 `CLAUDE.md` 在 `1440 / 768 / 390` 三视口及浅色/深色/减动效下目视验收，**纯样式不新增样式守卫或外观截图测试**：

1. **阶段 A — 底层令牌、外壳卫生与基础控件（高收益 / 全站地基）**
   - `_root.scss` / `_variables.scss` / `_mixins.scss` / `_reset.scss`：三阶实色灰（`#F3F5F8 / #1E2227` + 收编 `--color-background-subtle` + `--color-surface-tint` 6% / `--color-control-idle` 10%）、废除 `#FFFDF0`、补 `$space-5` 与局部层级变量、系统中文回退栈、四档字重、autofill / `::selection` / `:disabled` 0.45 / 共享滚动条 mixin、`_reset.scss` 的 `*` 过渡纳入减动效。
   - 修复 `privacy` / `terms` / `Footer` 误用 `--color-text-tertiary` 与 `_reactive-md-controls.scss` 的 `--text-sm`；清退全部 25 处 `transition: all`；替裸写遮罩为 `$scrim-modal`；收编 3 个看图器圆角 `8px→10px` 与 2 处头像 `8%`。
   - 基础组件样式：`_button.scss`（100% 无边框 + `primary-solid` / `danger-solid` + 圆形 `.btn-close`）、`_form-controls.scss`（样式 2 单复选、无边框 range、`--shadow-focus-brand`）、`_file-picker.scss`（`L2` + 44px）、`_card.scss`（`30/20px`）、`_table.scss`（6% 悬停 + `tabular-nums` + 宽表渐隐）、`_alert.scss`（`.alert-success` + 图标）、`_progress.scss`（纯净胶囊）、`_toast.scss`（5 项优化）、`_segmented.scss`（桌面主墨悬停）、`_expand-select.scss`（外壳蓝光 + `btn-tab` 字色）、`_pagination.scss` + `SitePager`/`AdminPager`、`_header.scss`（50% 汉堡、3 处 `transition: all`、3 处 `pulse` 减动效、Apple 同心圆按钮）、`_footer.scss`（移动卫生）。
   - `base.js`（站内页多波追击雾化 `1450ms/560px` + 首页全屏柔和色变与活态日落月升 + 无缝 Apple 同心圆动画 1 + 捕获期指针保护）、`TurnstileWidget.tsx`（深浅同步）、桌面轻量胶囊 Tooltip 工具。
2. **阶段 B — 核心 UX 基建与高频业务页大统一**
   - 公共 UX 原语：统一 `720ms` 升落 `Modal` + `ConfirmModal`（替换全站 16 处原生 `confirm()`/`alert()`）、`RaricyLoader`（`logo-loader-demo.html` 落地）+ `src/app/loading.tsx` + `src/app/error.tsx` + 内容错峰入场、`<EmptyState>`、就地 `Copy → ✓` 组件/工具、9 处密码显隐眼、20 处 `<details>/<summary>`、搜索框 `×` 清空、键盘可达 `MediaDropZone`、移动端可点信号、Toast 校验自动聚焦。
   - 正文与浮层：统一 `_blog.scss` / `_doc-prose.scss`（去星色 + `30/20px`）/ `_markdown-body.scss`（代码块 `20px` + 同心复制圆钮、内联图去框 `10px`、`h1-h6` `scroll-margin-top: 96px`、无下划线轻胶囊链接 `@mixin inline-link`）；统一贴边浮层（`_sticker-picker.scss` / `_composer.scss` / `_markdown-editor.scss`）。
   - 高频业务页第一批：**通知中心完整重构**（840px 博客对齐 + 吸顶白胶囊 + 0 阴影 iOS 纸面叠层 + 2×2 卡片）、**投票箱（`_vote.scss`）**、**收藏夹（`_favorite.scss`）**、**云剪贴板（`_clipboard.scss`）**。
   - 高频业务页第二批：**鱼干生态（`_fish*.scss`）**、**图床与音频床（`_image-hosting.scss` / `_audio-hosting.scss`）**、**每日一言（`_daily-quote.scss`）**、**讨论区（`_chat.scss`）**。
3. **阶段 C — 工具箱、管理端、全站 `<select>` 迁移与沙盒清退**
   - 统一 `_tool-new.scss`（标签胶囊化、清 `!important`、复选框回归全局样式 2）、`_tool-dev*.scss`、管理端卡片圆角（`30/20px`）与抽屉动效。
   - 全站 26 处原生 `<select>` 全部迁移为 `ExpandSelect`（逐处核对表单提交取值，避开 `form.elements.namedItem` 坑位）。
   - 删除 `/captcha-demo` 沙盒（页面、API、lib、`_captcha-demo.scss` 及 `main.scss` 引入）并从 `_root.scss` 彻底清除全部 `--fd-*` 别名。
4. **阶段 D — 字号/字重/断点收口与文档同步**
   - 按页收拢碎片字号、字重与非标 `@media` 断点。
   - 同步更新 `docs/design-philosophy.md`、`docs/frontend-styles.md` 与 `docs/src-lib-index.md`（运行 `npm run guards`），清理过期源码注释，保留本文件长期维护。

---

## 8. 定稿核心红线速查（维护核对单）

1. **三阶灰 + 0 常态阴影**：`L0 #F8FAFC/#131517` 仅页底、`L1 #FFFFFF/#181A1D`、`L2 #F3F5F8/#1E2227` 收编 subtle + `6%/10%` 半透；严守 0 常态投影、0 黑影、仅 3 束官方蓝光、0 `scale()`/`translateY()`。
2. **核心控件与表单**：主卡含紧凑列表 `30/20px`；样式 2 单选(`50%`)/复选(`5px`)；100% 无边框按钮 + 方案 B 每表单/弹窗至多 1 枚 `primary-solid` / `danger-solid`；全站原生 `<select>` 统一走 `ExpandSelect` 并拉齐博客下拉；`.segmented` 仅桌面悬停主墨色；4 类隐藏控件与 autofill/`::selection`/`:disabled 0.45` 同步补齐。
3. **弹窗、反馈与空态**：统一 `720ms` 升落弹窗替换原生 `confirm`/`alert`；移动端专属可点信号；Toast 自动聚焦首错格 + 5 项打磨；复制一律就地 `Copy → ✓`；通用 `<EmptyState>`；宽表横滑渐隐 + 抽屉统一（不加回顶浮钮）。
4. **招牌动效与加载**：不做骨架屏，用原彩零位移 Logo 加载 + `loading.tsx`/`error.tsx`；深浅切换在站内页走 `1450ms / 560px` 柔顺多波追击雾化、在首页走全屏柔和色变 + 活态日落月升，全站统一无缝反相圆图标动画 1 + Turnstile 深浅同步。
5. **正文、外壳与列表版式**：正文三套排版统一；贴边浮层 `20px + L1 + 蓝光`；顶栏汉堡 `50%` + 分页/页脚/表格/提示条/进度条全面拉齐；通知页及同源列表页对齐博客 `840px` + 白胶囊吸顶工具条 + 0 阴影 iOS 纸面叠层 + 格式塔 5 档间距。
6. **清退与工程纪律**：删除 `/captcha-demo` 与 `--fd-*`；移出文档行内代码星色；遵守 `CLAUDE.md`（本地 `main` 直开、无装饰副标题、纯样式不写守卫/快照、`1440/768/390` + 明暗 + 减动效目视验收）。
