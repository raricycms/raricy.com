# 前端样式规范

> **唯一设计主规范在 `../DESIGN.md`**。
> 全站视觉红线、颜色与字阶令牌、圆角阶梯、三束品牌蓝光、两档动效曲线、控件交互契约、四级作用域加载以及各基准页面设计范式，均以 `../DESIGN.md` 为唯一权威，**本文件不再平行复述**。
>
> 本文件是面向开发者的 **SCSS 工程架构、源码文件索引与避坑手册**；交互式控件实景预览见同目录的 `docs/design-system.html`（直接用浏览器打开即可查看明暗主题与各控件交互状态）。

---

## 1. 文档分工与真相源

| 文档 / 源码 | 职责 | 什么时候读 |
| --- | --- | --- |
| `../DESIGN.md` | **全站 UI/UX 唯一主规范**：视觉准则、颜色/字阶/圆角/光晕/断点令牌、两档动效、控件契约、加载与主题切换、基准页面范式与红线速查单 | 设计或评审界面、查具体令牌取值、确认控件交互与页面规范时 |
| `docs/frontend-styles.md`（本文件） | **SCSS 工程架构与源码索引**：目录分层、`main.scss` `@use` 顺序依赖、源码与公共原语落点、复用约定与工程避坑 | 写或改 SCSS / 组件样式、查找对应源码文件与 mixin、排查样式覆盖问题时 |
| `docs/design-philosophy.md` | **可整份转发的设计哲学**：相信什么 / 拒绝什么 / 如何判断（不绑定仓库源码路径） | 遇到规范未覆盖的新场景需要自行判断设计取舍，或对外分享站内审美体系时 |
| `src/styles-scss/` & `src/lib/motion.ts` | **代码真相源**：`_root.scss`、`_variables.scss`、`_breakpoints.scss`、`_mixins.scss`、`motion.ts` | 一切运行时数值与混入实现的最终依据 |

---

## 2. SCSS 目录分层与加载顺序

站点所有样式统一由 `src/styles-scss/main.scss` 汇聚并控制 `@use` 顺序，严格按 **`abstracts → base → layout → components → utilities → pages → admin`** 分层：组件先于页面、共享基态先于页内覆写。

### 2.1 `main.scss` 顺序即行为（10 条同权依赖）

改动 `src/styles-scss/main.scss` 的 `@use` 顺序前，必须核对以下同特异性决胜链，并在 `390 / 768 / 1440` 视口实页验收：

1. `base/root` 必须早于所有消费者：CSS 变量是一切样式的前置。
2. `layout/header` 早于所有 `pages/*`：顶栏是公共外壳，页面只补自身留白。
3. `components/modal` 早于 `pages/admin/common`：后台页的 `.modal` 覆写依赖晚于组件基态。
4. `components/card` 与 `components/table` 早于 `pages/audit-logs`：`.audit-detail-card` 等同权覆写依赖后者胜出。
5. `components/markdown-editor` 早于 `pages/chat`：讨论区内 `.md-body` 的局部覆写晚于编辑器基态。
6. `components/avatar` 与 `pages/blog/blog` 声明不相交，保持独立不要误并。
7. `pages/blog/menu` 必须在 `pages/blog/blog` 之后：目录筛选条与面板覆写依赖此顺序。
8. `utilities/*` 位于 `components/*` 之后、`pages/*` 之前：工具类可压过通用组件，同时允许页面段按需覆写。
9. `pages/game/craft-*` 按玩法拆分（织布机 / 剪纸 / 湿拓画），共用外壳留 `_craft.scss`，互不串扰。
10. `pages/home` 仅使用 `.home-*` / `.hero-*` 命名空间，与公共外壳无顺序耦合。

---

## 3. 核心源码与公共原语索引

| 关注点 | 源码入口 |
| --- | --- |
| 根布局、防闪烁主题与雾波切换脚本 | [src/app/layout.tsx](../src/app/layout.tsx)、`public/static/js/core/base.js` |
| SCSS 总入口（控制 `@use` 顺序） | `src/styles-scss/main.scss` |
| 主题颜色令牌、安全区与 View Transitions | `src/styles-scss/base/_root.scss` |
| 字体、基础重置、排版、表单与触屏吸附 | `src/styles-scss/base/_fonts.scss`、`_reset.scss`、`_typography.scss`、`_forms.scss`、`_scroll-snap.scss` |
| 圆角、间距、两档动效、遮罩、层级与断点 | `src/styles-scss/abstracts/_variables.scss`、`_breakpoints.scss`、`src/lib/motion.ts` |
| 按钮配方、字段表面、同壳展开、热区、滚动条、模态与容器 | `src/styles-scss/abstracts/_mixins.scss` |
| 公共外壳、自绘滚动条与平滑滚轮 | `src/styles-scss/layout/`、`src/app/components/Scrollbars.tsx`、`SmoothWheelScroll.tsx` |
| 标准控件与三套正文排版样式 | `src/styles-scss/components/`（含 `_markdown-body.scss`、`_doc-prose.scss`、`_loader.scss`、`_avatar.scss`） |
| 弹窗、退场保活与确认对话框 | `Modal.tsx`、`ModalOverlay.tsx`、`ConfirmModal.tsx`、`useExitTransition.ts` |
| 加载、导航进度条、空态与错误兜底 | `RaricyLoader.tsx`、`RouteProgress.tsx`、`PageStage.tsx`、`SubShellPendingRegion.tsx`、`InlinePendingRegion.tsx`、`useOpticalCenter.ts`、`ButtonSpinner.tsx`、`EmptyState.tsx`、`src/app/error.tsx` |
| 表单、选择器、复制与时间原语 | `ExpandSelect.tsx`、`BlogCategorySelect.tsx`、`RichComposer.tsx`、`PasswordInput.tsx`、`MediaDropZone.tsx`、`CopyButton.tsx`、`ProseCodeCopy.tsx`、`BlogTimestamps.tsx`、`BlogTimestampsDetail.tsx` |
| 首页与舞台视差 | `src/app/page.tsx`、`HomeStage.tsx`、`HeroLandscape.tsx`、`src/styles-scss/pages/_home.scss` |
| 博客目录、详情、评论与创作工作台 | `src/styles-scss/pages/blog/`（`_directory.scss`、`_menu.scss`、`_blog.scss`、`_comments.scss`、`_reactive-md.scss`、`_upload_blog.scss`）、`CommentSection.tsx`、`BlogForm.tsx`、`ReadingProgress.tsx` |
| 通知中心 | `src/app/notifications/`、`NotificationItems.tsx`、`src/styles-scss/pages/_notifications.scss` |
| 讨论区（`/chat` & `/chat/saved`） | `src/app/chat/`（`ChatApp` / `ChatSidebar` / `ChatMessageList` / `ChatMessageItem` 等）、`src/styles-scss/pages/_chat.scss` |
| 工具箱、游戏目录与管理端 | `src/styles-scss/pages/_tool-*.scss`、`src/styles-scss/pages/_game.scss`、`src/styles-scss/pages/admin/` |

---

## 4. 复用约定与工程避坑

- **复用 mixin 与公共原语，不手抄样式**：按钮 5 档配方（`btn-primary-solid` / `btn-danger-solid` / `btn-primary` / `btn-secondary` / `btn-tab`）、字段表面（`field-surface`）、同壳展开（`expand-shell` / `expand-shell-hover` / `expand-panel`）、吸顶渐隐蒙版（`sticky-bar-mask`）、无下划线链接（`inline-link`）、44px 隐形触控热区（`hit-target-44`）、触屏可点卡提示（`clickable-card-cue`）、共享滚动条（`custom-scrollbar`）与容器阶梯（`site-width-ladder`）统一 `@include` 自 `abstracts/_mixins.scss`；弹窗、确认、下拉、加载、空态、密码框与就地复制直接复用既有组件。
- **引用 CSS 变量前先核对 `_root.scss`**：`var(--x)` 拼错或不存在不会报编译错，而是整条声明静默失效（历史踩过 `--color-brand-primary-rgb`、`--color-bg-primary`、`--r-pill` 等坑）。
- **正文通用 `.类 img` 会穿透内联引用**：`.chat-msg__md img`、`.comment-content__md img` 等通用图片规则会落到行内表情、黄脸与用户名片头像/头像框上；新增行内引用组件时须逐条归零 `margin` / `border` / `border-radius` / `background` / `cursor`（参见 `_markdown-body.scss` 中 `a.rich-user-ref` 的写法）。
- **断点 `bp.down($size)` 为含端点 `max-width`**：在恰好等于 `768px` / `992px` 的 1px 上会与 `bp.up($size)` 同时命中，由源码顺序决胜；新代码如需严格小于断点，请写 `max-width: ($size - 0.02px)`，不要改 `_breakpoints.scss` 的既有公式。
- **作用域隔离与工具类慎用**：页面覆写必须挂在本页语义类名下，不反向污染全局 `.search-input`、`.modal`、`.container`；`utilities/_text.scss` 含 `!important`，避免将其混用到依赖状态变色的组件元素上。
- **验证口径**：纯样式改动（颜色、圆角、间距、装饰布局）不新增或运行样式守卫与截图快照测试，通过在 `1440 / 768 / 390` 视口及浅色 / 深色 / `prefers-reduced-motion: reduce` 下的实页目视验收；改动本文档或源码索引后运行 `npm run guards`。
