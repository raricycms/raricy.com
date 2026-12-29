# DESIGN.md — Raricy（聪明山）全站 UI/UX 设计规范

> **唯一主规范**：本文件是 Raricy 主站 UI/UX 的权威设计规范与日常开发速查手册，以现行网站源码实现为准。
> 覆盖全站主站页面、业务模块、工具箱、管理端以及公共顶栏与页脚；玩具区（`/game/<slug>` 具体玩法画布）保留各自独立美术风格，其外围目录壳（`/game`、`/game/collections/*`）与系统弹窗仍遵循站点令牌。

---

## 1. 文档定位与分工

站内三份设计相关文档职责单一、互不重复：

- **`DESIGN.md`（本文件 · 唯一设计主规范）**：全站视觉红线、令牌取值、动效曲线、核心控件契约、公共原语口径、专项体验与基准页面范式。
- **`docs/frontend-styles.md`（工程实现与源码索引）**：SCSS 目录分层、`main.scss` `@use` 顺序依赖、样式/原语源码文件索引与工程避坑细则（不再平行复述本文件的视觉表格）。
- **`docs/design-philosophy.md`（设计哲学）**：可独立转发的界面看法与取舍原理（不绑定仓库源码路径）。

**代码真相源**：`src/styles-scss/base/_root.scss`、`src/styles-scss/abstracts/_variables.scss`、`src/styles-scss/abstracts/_breakpoints.scss`、`src/styles-scss/abstracts/_mixins.scss`、`src/lib/motion.ts`。

> 交互式控件实景预览见 `docs/design-system.html`（直接用浏览器打开即可查看明暗主题与各控件交互状态）。

---

## 2. 核心设计准则

1. **三阶无边纸面 + 自适应半透层**：靠「页面底（L0）→ 卡片底（L1）→ 卡内嵌底（L2）」三阶实色灰与留白建层级，深层嵌套与跨底色弱件用单一自适应半透层（`color-mix` `6% / 10%`）兜底；卡片、面板、输入框、按钮常态**无描边、无黑色阴影**。
2. **三阶同色梯度**：彩色交互统一沿 `透明灰（静默）→ 10%–16% 淡底 + 主色字（待命/选中）→ 100% 实底 + 白字（激发/确认）` 递进；每张表单或弹窗至多 1 枚终结实底按钮（`primary-solid` / `danger-solid`）。
3. **单一品牌光源与零常态阴影**：全站严守**常态 0 投影、0 黑色/中性阴影**，仅允许 `_root.scss` 中 3 束品牌蓝光（抬起 / 聚焦 / 开启态）；首页四张功能卡与个人主页积木墙按各自色相走同档柔光。
4. **形状即元素身份**：圆角只表达元素形态（单行胶囊 `999px`、主卡 `30px`、多行/内嵌/贴边浮层/限幅胶囊 `20px`、次级块与查看器 `10px`、内联微标与复选框 `5px`、同壳半高 `H/2`、头像 `8%`、图标底座/单选/纯图标钮 `50%`）。
5. **状态只动视觉、不动布局**：悬停/聚焦/按下/报错/加载严格**零 `scale()`、零 `translateY()`**、不改变尺寸，绝不挤动周围元素。
6. **两档节奏与同壳生长**：几何形变统一 `720ms cubic-bezier(0.16, 1, 0.3, 1)`，视觉反馈统一 `240ms ease-out`；下拉与展开面板必须与触发器同壳、同源、对位生长；`prefers-reduced-motion: reduce` 下所有过渡与循环装饰动画必须停止。
7. **文字只做功能**：遵守 `CLAUDE.md`，只写功能名、必要说明、操作提示与状态反馈，不主动添加装饰性副标题（首页「探索」页副标题为平衡大舞台留白的明确特例）。

---

## 3. 视觉基础令牌与全局体验

### 3.1 颜色系统（Color Tokens）

主题通过 `<html data-theme="light|dark">` 切换并同步设置 `color-scheme`。全站统一使用 `--color-*` 语义令牌，严禁引入平行别名体系（历史 `--fd-*` 已清退）或硬编码主题色值。

| 分组 | 令牌 | 浅色 (`light`) | 深色 (`dark`) | 职责与红线 |
| --- | --- | --- | --- | --- |
| **表面一阶（L0）** | `--color-background-page` | `#F8FAFC` | `#131517` | **仅作整页纸底**，不回借给卡片内字段或下拉外壳 |
| **表面二阶（L1）** | `--color-background-card` | `#FFFFFF` | `#181A1D` | 顶栏、页脚、主卡片、展开外壳、贴边浮层、弹窗 |
| **表面三阶（L2）** | `--color-background-content` | `#F3F5F8` | `#1E2227` | 一切卡内嵌件唯一实色灰：输入框、搜索框、收起态下拉外壳、滑块轨道、二级评论/分支舱、代码块、引用块、灰底标签（`--color-background-subtle` 为同档别名；切忌 L2 容器套 L2 输入框） |
| **自适应半透层** | `--color-surface-tint` / `--color-control-idle` | `color-mix(in srgb, var(--color-text-primary) 6% / 10%, transparent)` | 同公式自动反相提亮 | 穿透任意父底色（L0/L1/L2）兜底：`6%` 用于深层嵌套回复框、跨层行内 `<code>`、表格/列表行悬停、轻胶囊；`10%` 用于样式 2 单复选空闲底 |
| **高亮 / 未读** | `--color-background-highlight` / `-card-unread` | `#EEF2FF` / `color-mix(L1 94%, brand 6%)` | `#1A2040` / `color-mix(L1 91%, brand 9%)` | 选中高亮区 / 未读通知卡（深浅 1:1 同构清透品牌蓝微染；讨论区 `@我` 与跳转高亮直接用 `--color-brand-primary` 混透，避开深色偏靛紫） |
| **文字主 / 辅** | `--color-text-primary` / `-secondary` | `#0F172A` / `#64748B` | `#F1F5F9` / `#94A3B8` | 正文与标题 / 元信息、占位符、次级按钮、弱化说明 |
| **分隔与灰底** | `--color-border` / `--color-text-tertiary` | `#E2E8F0` / `#DDE4EE` | `#334155` / `#2B3036` | 表格行线与导航竖线 / 禁用轨道与灰态底。**红线：`--color-text-tertiary` 严禁用于任何可读文字 `color`** |
| **品牌蓝** | `--color-brand-primary` / `-secondary` | `#2563EB` / `rgba(37,99,235,.10)` | `#23A5FF` / `rgba(35,165,255,.10)` | 主行动、选中、聚焦、鱼干与投喂、与「我」相关的强语义 |
| **警示红** | `--color-warning-primary` / `-secondary` | `#EA3B3B` / `rgba(255,47,47,.10)` | `#FF3535` / `rgba(255,53,53,.10)` | 危险/删除、错误提示、点赞态、跌 |
| **成功绿** | `--color-success-primary` / `-secondary` | `#10B981` / `rgba(16,185,129,.10)` | `#10B981` / `rgba(16,185,129,.12)` | 成功提示、评论统计、签到徽点、涨 |
| **收藏黄** | `--color-star-primary` / `-secondary` | `#F1C40F` / `rgba(241,196,15,.12)` | `#FFD93D` / `rgba(255,217,61,.14)` | **仅限收藏星标语义**（收藏夹与每日一言私密收藏；严禁借作行内代码等非收藏装饰） |
| **分类强调色** | `--color-accent-{blue,amber,cyan,violet}` + `-soft` | `#3B82F6` / `#F59E0B` / `#06B6D4` / `#8B5CF6` (12%) | `#60A5FA` / `#FBBF24` / `#22D3EE` / `#A78BFA` (16%) | 区分并列项（首页四张功能卡、可见性标、置顶琥珀微标、警告提示条琥珀），不承载危险语义 |

- **个人主页积木墙专属色（Tone）**：`--color-tone-{blue,mint,apricot,violet,rose,graphite}` 与 `--color-tone-ink-2` / `--color-tone-inset` 仅限 `/u/[id]` 积木墙卡片使用，不外借。
- **全局微状态卫生**：
  - **Autofill**：`input:-webkit-autofill`（含 `:hover` / `:focus`）用大尺寸 `inset` 内阴影压回 `--color-background-content` 并锁定 `-webkit-text-fill-color: var(--color-text-primary)`。
  - **文本选中（`::selection`）**：柔和品牌蓝半透底 `color-mix(in srgb, var(--color-brand-primary) 20%, transparent)`，文字保持当前前景色。
  - **禁用态（`:disabled`）**：统一 `opacity: 0.45; cursor: not-allowed;`，不加灰边框。

### 3.2 排版与字号阶梯（Type Scale）

站点自托管 `.woff2` 字体（`public/static/fonts/`），**不引入重量中文字体包**：
- `--font-body`：`'Kumbh Sans', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Noto Sans', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Segoe UI', sans-serif`（`button/input/select/textarea` 显式继承）
- `--font-brand`（`Outfit`）、`--font-mono`（`JetBrains Mono`）、`--font-numeric`（`Raricy Numeric` + `tabular-nums`，`ascent-override: 96% / descent-override: 25% / line-gap-override: 0%` 对齐正文与中文基线，所有金额/计数/页码/时间必填）、`--font-reader-serif`（仅限 Cattca 书页阅读模式）。
- **无中点信息分组**：业务 UI 禁以 `·` 拼接同行信息，改用 `.meta-row` 留白间距与基线对齐、`.meta-pill` 轻灰微胶囊或自然标点表达层次；按钮内附加数值以独立内嵌轻胶囊呈现，避免 flex 混排裸文本导致空格吞并与基线错位。

**字重严格 4 档整数**（禁用 `bold / normal / 650`；`800` 仅限首页主舞台与 404/500 纯数字错误码特例）：
- `400`（正文 / 阅读 / 输入 / 辅助说明）
- `500`（轻元信息 / 表单 label / 导航项；不靠 `500` 承担主层级，防 Windows 雅黑退回 `400`）
- `600`（按钮 / 卡片标题 / H2–H3 / 弹窗标题 / 当前选中态）
- `700`（页面 H1 / 品牌名 / 关键数字强调 / 正文 `<strong>`）

**8 级标准字阶**（下限 `0.75rem`，仅顶栏多位数通知角标允许 `0.65rem` 特例）：

| 档位 | 取值 | 字重 / 行高 | 适用场景 |
| --- | --- | --- | --- |
| **Display** | 首页 `clamp(4.5rem,7.5vw,6.75rem)`；功能大 Hero `3.2rem` | 700（舞台特例 800） / 1.15 | 首页首屏、博客目录满幅 Hero |
| **H1 / 页标题** | 桌面 `1.75rem`（窄屏 `1.5rem`）；文章标题 `clamp(1.85rem,3.6vw,2.5rem)` | 700 / 1.25–1.3 | `PageHeader`、管理端标题、独立功能页标题 |
| **H2 / 区段标题** | `1.3rem`（窄屏 `1.15rem`） | 600–700 / 1.35 | 卡片主标题（`.blog-item`）、弹窗标题、设置区块标题 |
| **H3 / 子标题** | `1.05rem` | 600 / 1.4 | 紧凑列表卡标题、侧栏标题、表单分组头 |
| **Body Large** | `1.15rem`（窄屏 `1.1rem`） | 400 / 1.8–2.0 | 博客/故事/文档长文阅读正文 |
| **Body** | `0.95rem`（控件与紧凑列表 `0.9rem`） | 400–500 / 1.5–1.6 | 常规正文、摘要、按钮、输入框、表格单元（触屏输入框强制 `1rem` 防 iOS 缩放） |
| **Small / Meta** | `0.85rem`（极密辅助信息 `0.8rem`） | 400–500 / 1.45–1.5 | 表单说明、元信息、小按钮、分页、时间戳 |
| **Micro（下限）** | `0.75rem` | 500–600 / 1.3 | 胶囊标签、统计徽标、眉标、键盘快捷键提示 |

### 3.3 圆角阶梯与身份形状（Radius & Identity）

严禁使用令牌之外的零散圆角（如 `4/6/8/12/14/16/18/22/24px` 等；仅同心内嵌几何推算特例除外，如讨论区 `28px` 半高输入坞或分支舱同心高亮）：

| 令牌 | 取值 | 语义与落点 |
| --- | --- | --- |
| `$radius-max` | `999px` | **一切固定单行可操作物、单行列表/选择行、行内代码、行内用户名片与标签**：主/次/切页按钮、单行输入与只读单行框、搜索框、下拉触发、分段滑块、分页、单行榜单/选人/菜单项、单行附件条、无下划线轻胶囊链接、行内 `<code>`（配整数 `2px` 纵距 + `9–10px` 横距）、行内用户名片、栏目/状态/读数/引文/时间微胶囊、开关轨道、Toast、进度条、滚动条 |
| `$radius-card` | `30px` | **所有桌面端主卡片与容器**：博客卡、评论主楼与分支舱、通知卡、讨论区侧栏岛、剪贴板卡、投票卡、收藏夹卡、图床/音频卡、工具卡、游戏目录卡、设置卡、表单卡、管理面板、模态弹窗（`≤768px` 统一降为 `20px`；首页桌面功能卡 `36px` 为舞台特例） |
| `$radius-field` | `20px` | **多行字段、内层容器、贴边浮层与限幅胶囊**：`textarea`、`RichComposer`、代码块、卡内嵌套子卡、评论/讨论引用博客卡、讨论区会话行与多行输入坞、移动端主卡、贴边弹出菜单 / 表情面板 / `@` 提及浮层；以及**默认单行但长文案可能折行的条目**（投票选项、收藏/规则勾选行、开发者工具行、Reactive MD 徽标/图例——单行高度下几何等价完整胶囊，折行自动封顶） |
| `$radius-large` | `10px` | **次级多行块与媒体容器**：提示条（`.alert`）、两行列表项、正文引用卡、图片缩略图与评论/讨论内联图、内容/图片查看器、弹窗内 `.list-group` |
| `$radius-small` | `5px` | **内联微元素与复选框**：`<kbd>` 键盘按键、样式 2 复选框外框、极小焦点框 |
| 同壳展开 | `height / 2` | 展开后锁死半高：`42px → 21px`、`48px → 24px`、`56px → 28px` |
| 身份形状 | `8%` / `50%` | `8%` **仅用于头像**（代表「人」）；`50%` **仅用于淡底图标底座、样式 2 单选框与所有纯图标按钮**（含顶栏汉堡、关闭钮、删除/已读/返回圆钮、富文本工具条钮、折叠箭头钮） |

### 3.4 光晕、边框、遮罩与层级

- **光晕三束（唯一合法阴影；全站常态 0 投影、0 黑影）**：
  - `--shadow-card-brand`（Light `0 2px 25px rgba(37, 99, 235, 0.15)` / Dark `0 2px 20px rgba(35, 165, 255, 0.1)`）：固定顶栏、页脚、吸顶态工具条（常态 0 投影）、展开中的同壳面板、贴边浮层菜单、**整卡可点**卡片的 `:hover`（绝不给静态卡、讨论区顶部悬浮栏、L2 嵌入控件悬停或叠层常态卡片加常驻阴影）。
  - `--shadow-focus-brand`（Light `0 0 25px rgba(37, 99, 235, 0.28)` / Dark `0 0 20px rgba(35, 165, 255, 0.32)`）：0 偏移均匀散光；所有表单字段、搜索框、分页跳页框、收起态下拉外壳键盘聚焦（`:focus-visible`）与可聚焦卡片的焦点反馈。
  - `--shadow-glow-brand`（Light `0 2px 14px rgba(37, 99, 235, 0.35)` / Dark `0 2px 14px rgba(35, 165, 255, 0.38)`）：小型圆形开关、样式 2 单复选、未读蓝点、滑杆拇指的开启态发光，以及 `primary-solid` 悬停柔光。
- **两个刻意无阴影的浮层**：模态弹窗（遮罩与卡片底色已交代层级）与右上角 Toast（`78%` 卡底混 `16%` 状态色 + `backdrop-filter: blur(14px)`）。
- **边框白名单（除此以外一律 `border: none`）**：
  1. 正文内容语义线：表格单元格底线、`blockquote` 左线、正文 `hr`、正文标题底线、顶栏品牌与导航间竖线。
  2. 拖放上传区：`2px dashed var(--color-border)`。
  3. 聊天气泡商品皮肤（如 `blue-outline-square`）。
  4. 焦点无障碍轮廓：`:focus-visible { outline: 2px solid var(--color-brand-primary); outline-offset: 2px; }`（`overflow: hidden` 容器内用负偏移 `-2px` 防裁切）。
- **遮罩两档**：统一引用 `$scrim-modal`（`rgba(0,0,0,0.5)`）与 `$scrim-viewer`（`rgba(0,0,0,0.8)`），禁止裸写 `rgba(0,0,0,...)`。
- **Z-Index 两层阶梯**：
  - 页内局部层：`$z-sticky: 40`（吸顶条）、`$z-drawer: 80`（窄屏抽屉/侧栏/管理端 dock）。
  - 全局浮层：`$z-header: 1030`（移动蒙版 `1029`）、`$z-modal: 1050`、`$z-viewer: 1060`、`$z-alert: 1100`。

### 3.5 布局、间距、列宽与断点

- **间距令牌（4px 基准）**：`$space-1: 4px` · `$space-2: 8px` · `$space-3: 12px` · `$space-4: 16px` · `$space-5: 20px` · `$space-6: 24px` · `$space-8: 32px`。桌面标准主卡内距 `$space-6` 或 `22px 24–26px`，大表单/设置卡 `$space-8`，窄屏收一档（`$space-4` 或 `$space-6`）。
- **容器与列宽**：常规页面统一 `@include m.site-width-ladder`（`<992px` 全幅 / `≥992px` `960px` / `≥1200px` `1140px`，左右页边距统一 `$space-4` = `16px`）；博客详情外层 `940px`（阅读卡 `900px`）；单列列表页（如通知中心）`~840px` 对齐博客正文栏；窄单列表单页 `max-width: 600px`（投票详情 `720px`）。**页边距归容器，行宽归内层上限**，不混叠。
- **断点统一**：严格使用 `abstracts/_breakpoints.scss` 的 4 档（`576 / 768 / 992 / 1200px`）+ 顶栏专属 `808px`，禁止新增非标裸写断点。

### 3.6 动效节奏、滚动条与平滑滚动

- **两档标准曲线（SCSS 与 TS 双端对齐，严禁野曲线与非标毫秒）**：

| 档位 | 时长 | 曲线 | 符号 | 用途 |
| --- | --- | --- | --- | --- |
| **形变档** | `720ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | `$motion-duration` / `$motion-easing` / `MOTION_MS` | 展开收起、宽高伸缩、位移、滑块、旋转、弹窗双向升降、叠层扇形展开、FLIP 重排、滚动条加宽 |
| **反馈档** | `240ms` | `ease-out` | `$feedback-duration` / `$feedback-easing` / `FEEDBACK_MS` | 颜色、底色、光晕、透明度、遮罩显隐、菜单淡出 |

- **动效纪律**：`base/_reset.scss` 仅对 `*` 过渡 `color` 与 `background-color`（`240ms`）；全站严禁 `transition: all` 与 `max-height` 猜高度；所有过渡可随时打断，关闭瞬间立即释放 `pointer-events: none`；`@media (prefers-reduced-motion: reduce)` 下停用全部过渡（含 `_reset.scss` 全局换色）、循环装饰（含顶栏呼吸点、Logo 加载动画）与主题扩散，保留完整功能与终态。
- **自绘滚动条与平滑滚轮（`Scrollbars.tsx`、`SmoothWheelScroll.tsx`、`_scrollbar.scss`）**：
  - 精确指针桌面端隐藏原生滚动条并自绘半透明胶囊滑块（页面 `10px → hover 20px`，局部 `6px → hover 12px`；自动跳过 `[inert]` 与 `scrollbar-width: none`，每次 `sync()` 读 `scrollHeight` 前先归零滑块 `transform/height` 并去掉写死 `min-height`，根治内容缩容时的滚动条死锁）；轻量局部容器另提供 `@include m.custom-scrollbar`；非精确指针设备保留原生。
  - `SmoothWheelScroll.tsx` 同时驱动整页与标注 `[data-smooth-scroll]` 的局部滚动容器（帧率无关指数阻尼 `DAMPING_SPEED = 11`，自动放行触控板、嵌套代码块与减动效，外部改 `scrollTop`/拖滑块/切容器立即释放）。
- **窄屏触屏吸附（`_scroll-snap.scss` & `HomeStage.tsx`）**：`/explore` 在窄屏粗指针且允许动效时启用 `scroll-snap-type: y mandatory` + `scroll-snap-stop: always`；首页竖屏窄屏由 `HomeStage` 接管触屏分段切换。

---

## 4. 核心控件与公共原语

> 原则：新页面与新功能直接复用已有公共原语与 mixin，绝不重复造轮子。

### 4.1 按钮、单复选与状态开关

- **100% 无边框 + 唯一交互配方**：所有按钮通过 `@include m.btn-primary-solid`、`m.btn-danger-solid`、`m.btn-primary`、`m.btn-secondary` 或 `m.btn-tab` 生成，严禁描边、悬停位移或 `scale()`。
- **语义变体**：
  - `primary-solid`（**唯一终结主 CTA**）：实蓝底白字 + 悬停微亮与 `--shadow-glow-brand`；**每表单 / 每弹窗至多 1 枚**（发布、保存、提交、登录、确认）。
  - `danger-solid`（**对称终结危险 CTA**）：实红底白字 + 悬停微亮与柔红光；**仅限高危确认弹窗唯一终结确认按钮，每弹窗至多 1 枚**。
  - `primary`（行内轻主操作）：淡蓝底蓝字 → 悬停实蓝白字（内嵌搜索钮、创建、添加项、卡片轻主操作）。
  - `secondary`（次级）：透明灰字 → 淡蓝底蓝字 → 按下实蓝白字；`tab`（切页/选项）：同次级，`.is-active` 常驻淡蓝底蓝字且按下不闪实底。
  - 三色状态互动钮（点赞红 / 投喂蓝 / 收藏黄）：复用 `btn-secondary($pointer-hover-only: true)` 并局部覆写色系变量——未激活透明灰，激活常驻淡底彩字，悬停/按下转实底白图标。
- **尺寸、热区与加载**：`sm`（`32px` / `0.85rem`）、`md`（默认 `40px` / 触屏 `44px` / `0.9rem`）、`lg`（`44px` / `0.95rem`）；纯图标钮一律 `50%` 圆形 + `@include m.hit-target-44` 保证 `≥44×44px` 命中区；异步提交态使用 `.is-btn-loading` + `ButtonSpinner`（`currentColor` 细圆环 + 原位锁宽不挤动相邻控件）。
- **样式 2 单选与复选**：无边框、同尺寸（桌面 `20px` / 触屏 `24px`）、同居中白 `✓`、同开启态 `--shadow-glow-brand`，仅形状区分——**单选 `50%`、复选 `5px`**；空闲底 `--color-control-idle (10%)` → 悬停 `--color-brand-secondary` → 按下/选中 `--color-brand-primary`；整行 `<label>` 可点。

### 4.2 表单、同壳选择器与富文本面板

- **统一表面（`@include m.field-surface`）**：无边框 + `L2`（`--color-background-content`）+ 辅助字占位符，聚焦只亮 `--shadow-focus-brand`（处于 L2 容器内部时改用 L1 拉开层级）。单行 `999px`（高 `42–44px`），多行 `20px`（内距 `12px 16px`）；触屏可编辑输入固定 `1rem` 防 iOS 缩放。
- **专用表单原语**：
  - 搜索框 `.search-field`：胶囊输入右嵌 `btn-primary` 搜索钮，非空带 `.search-clear-icon` 圆形 `×` 清空钮（44px 热区）；
  - 密码输入 `PasswordInput.tsx`：内置无边框 `50%` 显隐眼圆钮 + `44px` 热区；
  - 文件选择条 `.filepick`（L2 + 44px 清空）与拖放上传 `MediaDropZone`（键盘 `Enter`/`Space` 可达、`:focus-visible`、拖入品牌淡蓝高亮）；
  - 原生折叠 `:where(details)`（自动去原生黑三角，统一左侧旋转箭头与胶囊悬停）与滑杆 `input[type="range"]`（无边框 L2 胶囊轨道 + 品牌蓝圆拇指 + `--shadow-glow-brand`）。
- **同壳下拉与选择菜单（标准选择框，禁止原生 `<select>`）**：
  - 全站同壳选择器（`ExpandSelect.tsx`、`BlogCategorySelect.tsx`、顶栏用户菜单 `.site-user-dropdown`、正文 Reactive MD 下拉/日期选择器）统一交互：收起态在精确指针悬停时**零阴影**，切不透明品牌淡蓝底 `@include m.expand-shell-hover`（首页毛玻璃顶栏走 `--color-brand-secondary`）+ `--color-brand-primary` 品牌蓝字/箭头（不闪实蓝），仅键盘聚焦（`:focus-visible`）时在外壳亮 `--shadow-focus-brand`；展开态锁死半高圆角（`21px / 24px`）平滑切 L1 + `--shadow-card-brand`，内容按 `grid-template-rows: 0fr → 1fr` 展开，选项沿 `btn-tab` 口径。
  - 特例：博客详情底栏 `BlogManageMenu`（`48px / 24px`）原地向右展开，全程保持 L2 与零阴影；窄屏博客个人悬浮球（`129×70px`）同壳向左上展开成 `280px` 面板。
- **分段滑块（`.segmented`）**：仅用于固定互斥视图切换（如「发布时间 / 更新时间」「最新 / 最热」「全部 / 未读」）。L2 胶囊轨道 + 等宽按钮 + `720ms` 淡蓝滑块，桌面悬停未选项柔和转主墨色，触屏防粘连。
- **报错定位**：延续零边框、零错误 div 的纯 Toast 口径，多字段校验复用 `focusInvalidField` / `validateFormWithToast` 自动滚动聚焦首错格并闪现警示红光晕。
- **富文本输入面板（`RichComposer.tsx` / `.md-editor`）**：
  - 默认态：`20px` L2 面板 + 顶部幽灵工具条；
  - 评论态（`variant="comment"`）：`30px` L1 主写作卡（就地回复 `20px` L2）+ 左右对称双 `44px` 同心底栏胶囊（左 5 工具圆钮 / 右样式 2 匿名复选框 + `primary-solid` 提交，手机 `≤576px` 收为 `36px/30px`、`≤385px` 收为 `34px/28px` 单行零折行）；
  - 讨论态（`variant="chat"`）：`56px`（手机 `52px`）单行 L1 大胶囊输入坞，精确半高 `28px`（手机 `26px`）↔ 多行/附件 `20px` `720ms` 顺滑过渡，`+` 旋 `45°` 展开 4 工具浮层、表情直达、三阶梯度发送钮（空态 L2 静默灰 → 有内容淡蓝待命 → 悬停实蓝，发送中 `.is-btn-loading` 锁宽细环）；待发引用博客与发出态共用同款 `20px` 纯净 L1 嵌入卡。

### 4.3 卡片、表格、头像与图标

- **主内容卡**：L1 底色、无边无影、`$radius-card (30px)`（`≤768px` 降为 `20px`）；卡内嵌套卡走 L2 + `20px`（紧凑媒体/摘要块 `10px`）。仅在整卡为可点热区时于桌面 `:hover` 亮 `--shadow-card-brand`，并挂 `@include m.clickable-card-cue` 在触屏端右下角呈现轻箭头提示。
- **表格（`_table.scss`）**：行悬停使用 `6%` `--color-surface-tint`，数值列右对齐 + `tabular-nums`，`.table-responsive` 可横滑边缘柔和渐隐。
- **头像（`Avatar.tsx` / `_avatar.scss`）**：全站统一 **`border-radius: 8%`** 圆角方形，不写死固定宽高，按场景配比：`20px`（博客列表）、`26px`（博客详情页眉）、`28px`（评论子层）、`30px`（讨论区顶栏）、`32px`（顶栏）、`36–38px`（根评论与讨论区侧栏/消息流）、`44px → 48px`（个人侧栏收起→展开）、`120px`（个人主页）。头像框贴图以 `<img>`（`object-fit: contain`）绝对定位叠放并由 `overflow: hidden` 精确裁切于 `8%` 圆角内。
- **图标（`_icons.scss`）**：站内专属 SVG 走 `.icon` + `mask-image` + `currentColor`；通用界面图标统一 `lucide-react` 内联 SVG，线宽 `strokeWidth={1.75}`（`≤14px` 微标允许 `2`），按钮图文间距 `6–8px`；同一视觉组保持统一图标风格（如首页四张功能卡统一使用实心面性图标）。

### 4.4 弹窗、对话框与查看器

- **常规弹窗（`Modal.tsx` & `ModalOverlay.tsx` + `usePresence`）**：桌面 `30px` / 窄屏 `20px`、无阴影、内部靠留白分段不画分割线、关闭钮为 `50%` 无边框圆钮；具备 `720ms` 完整升起 + `720ms` 落回、遮罩 `240ms` 淡入淡出、关闭瞬间释放 `pointer-events: none`、Escape 栈、焦点定位与归还；条件挂载弹窗/灯箱/弹出菜单通过 `ModalOverlay` 或 `usePresence` 补齐对称退场。
- **确认对话（`ConfirmModal.tsx` / `confirmDialog()`）**：全面禁止原生 `confirm()` / `alert()`，常规确认配 `primary-solid`，高危删除配 `danger-solid`。
- **内容/图片查看器**：使用 `$scrim-viewer` + `$z-viewer` + `$radius-large (10px)`。

### 4.5 标签、提示条、进度条、浮层菜单、分页、Toast 与提示气泡

- **标签 / 徽标**：一律 `$radius-max (999px)` + 无边框 + 淡底彩字（常规灰用 L2 或 `6%` tint + 次级字，分类/状态用 `-soft / -secondary` + 主色）。
- **提示条（`.alert`）与进度条（`.progress`）**：`.alert` 为无边框 `10px` 淡底 + 左侧 `lucide-react` 图标（info / success / warning / danger 四态）；`.progress` 为无边框 L2 轨道上的纯净胶囊填充（无条纹）。
- **贴边浮层与弹出菜单**：统一 `$radius-field (20px)` + L1 卡底 + `--shadow-card-brand` + 零分割线 + `btn-tab` 胶囊选项 + `Esc`/外部点击关闭；讨论区三类上下文弹出菜单按鼠标/触发角精确计算 `--menu-ox / --menu-oy` 实现锚角绽放与 `240ms` 对称收回。
- **分页（`SitePager` / `AdminPager` + `PagerShell`）**：L1 大胶囊底座（窄屏 `26px`，常态 0 阴影）；`±2` 页码窗口 + 居中 `<MoreHorizontal />` + 首末页常驻禁用态 `<` / `>` 防跳动 + `btn-tab` 等宽数字 + `44px` 触控热区；跳页采用 `36px`（触屏 `40px`）L2 复合胶囊（左纯数字输入 + 右 `30×30px` 同心 `btn-primary` 右箭头钮，聚焦蓝光挂 `:focus-within`）。翻页期间选页栏原地稳停并 0ms 乐观高亮目标页码（可随时打断重选），正文卡片区整体水平淡出移出 → 超 `95ms` 在纯净舞台避让选页栏淡入 `RaricyLoader` → 首帧前静默归顶（长列表同步让在屏选页栏平滑滑出底沿）→ `RaricyLoader` 原位淡出 → 新页同向水平滑入淡入。
- **Toast、就地复制与桌面 Tooltip**：
  - Toast：右上角 `≤360px` 毛玻璃胶囊（多行退让 `20px`），`color-mix(card 78%, accent 16%)` + `blur(14px)`，移动端避让顶栏、`44px` 关闭热区、悬停暂停倒计时、同屏上限 `3` 条；
  - 就地复制：全站统一复用 **`CopyButton.tsx` / `useCopyFeedback` / `ProseCodeCopy.tsx`**，原地切换 `Copy → ✓`（`1.5s` 复位），不再刷 Toast；
  - 桌面胶囊 Tooltip：`[data-tooltip]` 仅在 `@media (hover: hover) and (pointer: fine)` 生效，触屏不触发。

---

## 5. 全站专项体验与正文排版

### 5.1 严格四级作用域加载、顶沿发光进度条与出入场动效

- **不做骨架屏、零无关占位卡片**：全站统一复用 **`RaricyLoader.tsx`**（原彩四色零位移「空隙互补」Logo 动画，提供 `inline / compact / block / page` 四档，全局单调连续相位与首帧布局同步定位）。严禁在 `RaricyLoader` 背后套无关空卡片，清零纯文字「加载中…」占位；被动首屏默认 `delayMs = 80`，主动点击进入的弹窗/选择器/评论区/设置页与列表筛选统一 `delayMs={0}`（`320ms` 柔显、`280ms` 原位淡出）。
- **顶沿发光 GPU 进度条（`RouteProgress.tsx` & `ReadingProgress.tsx`）**：
  - 全站路由进度条（`2.5px`）与文章阅读进度条（`3px`）统一采用**满宽条体 + 纯 GPU `transform: translate3d((p - 100)%, 0, 0)` + 连续三层品牌蓝柔和外发光**（零伪元素断层、零浅色洗白）。
  - `RouteProgress` 走 rAF 双指数 $C^\infty$ 连续曲线（0% 起步平滑逼近 90%，零 `setInterval` 跳步，落地三次缓出扫至 100% 轻停 40ms 后淡出归位零回弹）；`ReadingProgress` 走 `18/s` 指数阻尼 rAF 跟随并在 `0%` 自动隐去。
- **严格四级加载管辖边界（「只动将要变化的那一块区域，绝不越界波及不变外壳」）**：
  1. **全局全屏毛玻璃舞台（`scope: 'global'` —— `RouteProgress` + `PageStage`）**：**仅限跨顶层页面跳转**（`nextUrl.pathname !== curUrl.pathname` 且不处于同一共享子壳内）。0ms 启动顶沿发光进度条并轻降底层透明度至 `0.92`（不加 `transform` 以保护 `sticky`/`fixed`）；不设提前清空旧页的分段 `loading.tsx`；超 `90ms` 在顶栏下浮起全视口无切边毛玻璃层（浅色 `64% + blur(12px)` / 深色 `54% + blur(14px)`），`64px` `RaricyLoader` 落于可视舞台 `~45%` 心理学视觉中心。
  2. **共享子壳内容区原生高斯虚化（`scope: 'subshell'` —— `SubShellPendingRegion` + `useOpticalCenter`）**：**仅限共享固定外壳下的子路由切换**（管理端 `/admin/*` ↔ `/audit`、每日一言 `/quotes/*`）。禁止盖带硬边的矩形毛玻璃补丁，直接对 `.__body` 本体施加原生高斯虚化（浅色 `blur(8px) + opacity: 0.48` / 深色 `blur(10px) + opacity: 0.42`），固定外壳保持清晰可点，`RaricyLoader` 定位于可见区 `45%` 视觉中心。
  3. **页内列表/局部数据区原生高斯虚化（`scope: 'inline'` —— `InlinePendingRegion` + `useOpticalCenter`）**：**所有同路径查询参数变化**（搜索、栏目、排序、筛选、翻页）归属 `inline`，绝不升级触发全屏毛玻璃；保留旧列表不卸载，原地高斯虚化并将 `56px` `RaricyLoader` 定位于可见区 `45%` 视觉中心（讨论区 `/chat` 切频道由工作台自身承接）。
  4. **弹窗 / 卡片局部与单按钮行内**：异步弹窗与区块保持透明画布放 `RaricyLoader`；轻量可逆开关走 0ms 乐观更新；提交按钮走 `.is-btn-loading` + `ButtonSpinner` 定宽细环。
- **全站完整出入场动效**：
  - `PageStage` 覆盖全站内容页（含 `/game` 与 `/game/collections/*`；仅首页 `/` 与具体玩法页 `/game/<slug>` 走裸画布独立动效）；高频网格与卡片流叠加 `.stagger-enter` / `.fade-enter`（位移 `18px` / `680ms cubic-bezier(0.22, 0.68, 0.32, 1)` 与透明度 `480ms cubic-bezier(0.35, 0, 0.45, 1)` 分离曲线，前 7 项 `56ms` 错峰、第 8 项起封顶 `360ms`）。
  - 弹窗（`Modal` / `ModalOverlay`）、图片灯箱（`ImageLightbox`）、表情面板（`StickerPicker`）与讨论区三类弹出菜单均具备对称退场与 `pointer-events: none` 瞬释。

### 5.2 空状态与异常兜底

- **空状态（`EmptyState.tsx`）**：`page`（整页空态：`50%` 圆形淡底图标底座 + 简洁功能说明 + 可选行动钮）与 `compact`（卡内轻量居中，适配表格、评论区、侧栏与子区块）。
- **异常兜底（`src/app/error.tsx`）**：无边白卡 + 简洁功能文案 + 唯一 `primary-solid` 重试钮。

### 5.3 深浅色切换动效与首页日落月升

- **站内内容页（多波追击大雾化 View Transitions，`public/static/js/core/base.js`）**：定档 `1450ms` 轻缓入柔长缓出曲线 `cubic-bezier(0.28, 0.08, 0.22, 1)` + `48px` 起手柔晕 + `560px` C1 smoothstep 羽化雾宽；连点持续从按钮中心释放同心柔雾波向前追击，绝不倒流；配合 `.theme-instant-swap`、`mask-size: 100%` 零跳闪、手型光标锁定、防双击选字，并放行滚动与 `resize`。
- **首页 `/`（全屏柔和色变 + 100% 活态日落月升）**：不拍冻结截屏，直接通过 `@property --hero-sky / --hero-sky-blue`、SVG 山景 `fill/stroke` 与临时 `html.home-theme-morph` 实现 `1100ms` 全屏柔和色变，同时由 `base.js` 同一脉冲栈写入 `--vt-hero-orbit / --vt-hero-sun-opacity / --vt-hero-moon-opacity` 逐帧驱动日月逆时针旋落升起（高速连点零重影、奇偶落位稳定）。
- **无缝 Apple 双层同心反相圆图标**：内外反向旋流与脉冲栈同频，独立顶层活态渲染，严格零 `scale()`。
- **第三方同步**：`TurnstileWidget.tsx` 实时监听 `data-theme` 切换明暗皮肤。

### 5.4 正文三套排版、行内用户名片与智能时间

- **三套正文统一**（`_blog.scss`、`_doc-prose.scss`、`_markdown-body.scss`）：
  - 主容器卡 `30px`（窄屏 `20px`）；
  - 代码块统一 `20px` 圆角 + L2 底色 + `ProseCodeCopy` 右上角就地 `Copy → ✓` 复制钮（`btn-secondary` 透明底、`28px` 高 + 距边 `6px` 与 `20px` 圆弧精确同心）；
  - 行内 `<code>` 统一 `999px` 胶囊 + `6%` `--color-surface-tint` + 整数 `2px` 纵距与 `9–10px` 横距（`pre code` 归零，严禁借收藏黄）；
  - **行内用户名片（`a.rich-user-ref`，全站博客/评论/讨论共用）**：`999px` 无边轻胶囊内嵌 `1.12em` `8%` 方头像（含头像框），左内距 `0.42em` 避让胶囊圆弧、`vertical-align: -0.16em` 校准文字中线、悬停切品牌淡蓝底 + 品牌蓝字；
  - 评论/讨论内联图去框、统一 `10px` 圆角；正文 `h1–h6` 设 `scroll-margin-top: 96px`；
  - 全站正文与元信息链接统一使用 `@mixin inline-link`（无下划线轻胶囊：常态品牌蓝 → 悬停淡蓝胶囊 → 按下实蓝白字，显式清零 `background-image`，整数 `2px` 纵距，`box-decoration-break: clone` 支持折行）。
- **博客页眉与统一智能时间**（`BlogTimestamps.tsx`、`BlogTimestampsDetail.tsx`）：
  - 详情页眉采用居中倒金字塔自然 DOM/Tab 顺序：居中 `<h1>` → 无常驻底色 `26px` `8%` 头像作者署名（悬停淡蓝胶囊）→ 透明闲置时间胶囊收底；
  - 列表卡（`/blog` & `/explore`）与详情常态共享 `--font-numeric` + `500` 字重 + 次级灰连续中文智能相对时间（`刚刚 / N分钟前 / N小时前 / 昨天 HH:MM / N天前 / M月D日 / YYYY年M月D日` + `发布`；24 小时内编辑显示相对时间 + `编辑`，满 1 天为 `已编辑`；按更新排序直接展示智能编辑时间），列表态纯服务端零 JS；
  - 详情页点击以 `720ms` 单舞台定心水平变形为 L2 水平时间带（`● 发布于` / `● 最后编辑于` 精确到秒 + 发光蓝点标记最新节点 + 右侧同心 `26px` 收起圆钮，0px 标题位移，失焦/点空白/Esc 自动缩回）。

### 5.5 顶栏、页脚与移动端安全区

- **固定顶栏与安全区**：`viewport-fit=cover` 配合 `--navbar-height: calc(62px + var(--safe-top))`（唯一真相源），`body` 以 `padding-top: var(--navbar-height)` 与 `100dvh` 适配动态地址栏。桌面端左品牌（图标 + `6px` 距 `Outfit` 英文 + `0.5em` 距中文）→ 竖线 → 胶囊导航 → 右侧双层反相圆主题钮、通知/签到与同壳用户菜单（1–8 项错峰展开）；`≤808px` 圆形 `50%` 汉堡钮变形为 `×`，菜单 `0fr → 1fr` 同壳展开，兄弟蒙版 `.site-navbar-scrim` 压暗页面但不暗顶栏。
- **页脚与移动抽屉**：页脚为 L1 + `--shadow-card-brand` 并让出 `--safe-bottom`，`≥769px` 两栏基线对齐，移动端字号 `≥0.75rem`、无 `!important`、社交图标带 `44×44px` 触控热区；面包屑与 `PageHeader` 左对齐；全站移动端抽屉与蒙版统一 `720ms` 滑入滑出；**明确不新增全站「回到顶部」悬浮按钮**。

---

## 6. 基准页面规范

### 6.1 首页（`/`）

- **双幕临界阻尼弹簧舞台**：`100svh + 65vh` 滚动行程驱动吸顶全屏舞台（窄屏 `100lvh` 防地址栏跳动），6 层原创 SVG 山景基于站点令牌 `color-mix()` 混色。推进至第二幕时通过闭式临界阻尼弹簧（$\omega = 7.4$，无过冲、随时打断速度连续）围绕主峰消逝点 `(1330, 350)` 对数缩放 `(1 + depth × 1.7)^push` 并横向对中锁定主峰。
- **视差与传感器边界**：保留桌面精确指针微视差与全端滚动视差；**移动端刻意不启用陀螺仪（`DeviceOrientationEvent`）感应**，避免系统弹出传感器权限提示框打断首屏体验。
- **融天顶栏与第二幕功能卡**：第一幕顶栏为半透明毛玻璃融天态（无投影），进入「探索」第二幕切回实体 L1 + `--shadow-card-brand`；左栏 `510px` 展示品牌信息与同 Toast 配方毛玻璃按钮「开始探索」；第二幕覆盖柔雾蒙层并错峰升起四张分类色功能卡（桌面 `36px` 四列并排、移动 `30px` 横向条形卡，全系实心面性图标），继续下滑由底端叠入页脚。

### 6.2 博客主页与对外目录（`/blog` & `/explore`）

- **双栏骨架与吸顶渐隐蒙版**：满幅白底 Hero 下，左侧 `280px` 吸顶个人侧栏 + `30px` 间距 + 右列内容区；L1 大胶囊筛选条内控件统一 `42px` 高（搜索框 + 同壳伸展栏目下拉 + `.segmented` 排序滑块），常态 0 投影，吸顶亮 `--shadow-card-brand`。全站所有吸顶横栏（博客/探索、通知中心、管理端工具条与移动导航、个人主页编辑栏）统一通过 `@mixin sticky-bar-mask` 铺设常驻 `opacity: 1` 的 L0 渐隐蒙版（精确像素停点 `calc(100% - $fade)`，狂滑 0ms 零露底且静止不压首卡）。
- **窄屏与卡片**：`≤992px` 筛选条收为两行，个人侧栏收为右下角 `129×70px` 悬浮胶囊并同壳向左上展开；文章卡片为 `30px / 20px` 整卡可点无边白卡 + 纯服务端智能时间，翻页走 `PagerShell` 水平衔接、筛选走 `InlinePendingRegion` 原地虚化。

### 6.3 博客详情页与分支成舱评论区（`/blog/[id]`）

- **阅读卡与底部 `48px` 操作条**：顶沿 `3px` 发光阅读进度条；`900px` L1 阅读卡（外层 `.blog-detail` `940px` + `overflow-x: clip`）内居中页眉 + 正文；底部居中单行排列 `48px` 圆形返回钮 + `48px` L2 互动胶囊（红赞 / 蓝投喂 / 黄收藏）+ `48px` 原地向右同壳展开的管理齿轮胶囊。
- **零竖线零套娃「分支成舱」评论区**：
  - 抬头左置极简「评论」+ 柔和计数微胶囊、右置 `.segmented`「最新 / 最热」排序；主写作卡走 `RichComposer variant="comment"`（双 `44px` 同心底栏胶囊）；
  - 架构为「L1 主楼卡（`30px`）→ 独立 L2 分支舱（`30px`，左缘对齐主楼文本左基线，内距 `10px` 配 `20px` 同心高亮块；手机收紧为 `18×16 / 8px / 12px` 同心）→ 舱内追问统一缩进一档封顶（对齐层主文本左基线）」，全部追问统一展示 `999px` 单行引文溯源胶囊（指向已删评论显示「原评论已删除」，悬停点亮原评论含软删条，点击滚闪定位），支持原生 `interpolate-size` `720ms` 折叠展开；
  - 评论操作栏复用文章底栏同源 `38px` 胶囊底座（`30px` 同心正圆：红赞伸缩计数 / 气泡回复 / 琥珀置顶 / 克制灰删除，0px 对齐正文左基线）；就地回复框桌面按 `grid-column: 2` 0px 对齐，移动端 `≤768px` 跨全宽；
  - 支持文章作者置顶多条未删除根评论（身份行亮琥珀 `Pin + 置顶` 微胶囊，置顶组永远在前，置顶组与普通组内部分别按当前所选「最新 / 最热」排序，切换/置顶伴随 `640ms` FLIP 滑移重排）；软删显示 `30px` 轻胶囊，空态复用 `EmptyState compact`，删除确认走标准 `Modal + danger-solid`。
- **整页 5 拍联动入场**：`0ms` 正文卡 → `80ms` 底栏互动条 `.__bar`（保护 `fixed` 弹窗）→ `140ms` 评论抬头 → `195ms` 写作卡 → 评论到达 `40ms + 56ms` 错峰波浪（全 `backwards` 零锁死）。

### 6.4 博客发布与编辑工作台（`/blog/upload` & `/blog/[id]/edit`）

- **双栏工作台**：桌面（`≥993px`）左侧为 L1 `30px` 主创作纸面（大胶囊标题输入 + 右上专注切换钮 + `MarkdownEditor`），右侧为 `316px` 随行「发布设置」L1 卡片（唯一 `primary-solid` 提交钮固定于设置卡底）；页面由 `FooterGate` 免页脚，空态下常规与专注模式均稳落一屏零滚动。
- **全隐专注模式（`html[data-blog-focus='true']`）**：开启后平滑折叠站点顶栏、页头、发布设置卡（含发布钮防误发）与页脚；纯编辑/预览态柔和居中 `960px` 护眼行宽，切换「并排」时 `720ms` 平滑延展至 `1240px`。

### 6.5 通知中心与单列列表（`/notifications`）

- **840px 骨架与吸顶工具条**：左对齐简洁 `PageHeader`；无背景吸顶壳 `.notifications-toolbar-wrap` 承接 `@mixin sticky-bar-mask`，内嵌 L1 大胶囊筛选工具条（`.segmented` + 静默批量操作，常态 0 投影）。
- **独立卡流与 0 阴影 3 层纸面叠层**：`30px / 20px` 独立卡流，未读卡走深浅 1:1 同构 `--color-background-card-unread` + 发光品牌蓝点，已读卡走标准 L1；2×2 空间分区中「标为已读」原地淡隐保 `0px` 位移零误触；已读自动叠层与手动整天折叠严守 **0 常态阴影**（纯靠三阶纸色微差分层，仅悬停顶卡亮 `--shadow-card-brand`），持久 DOM 驱动双向可打断 `720ms` 错峰扇形展开/收回与 `0fr` 整天折叠；遵循格式塔 5 档间距：`6 < 8 < 12 < 24 < 40px`。

### 6.6 讨论区（`/chat` & `/chat/saved`）

- **双栏几何齐平**：居中 `1140px` 与顶栏 `0px` 齐平（外框 `20px` 顶底 + `24px` 栏距）；左侧 `288px`（折叠精确 `72px` 零横跳）L1 `30px` 会话岛与右侧纯净 L1 顶部悬浮大胶囊（**无常驻蓝光**）、底部 `RichComposer variant="chat"` 输入坞统一 `56px` 等高（`0.0px` 齐平，移动端收紧至 `50px` 顶栏 / `52px` 输入坞）；顶底采用 `z-index: -1` L0 渐隐蒙版零投影硬切边；手机 `≤992px` 侧栏退为带 `$scrim-modal` 抽屉（关闭态零阴影防漏光）。
- **左侧会话岛**：顶部 L2 搜索胶囊（`Ctrl/Cmd+K`）+ 品牌淡蓝 `+` 发起私聊圆钮；次行 `.segmented`「全部 / 未读」+「全部标为已读」双勾圆钮；`20px` 同心会话条配轻毛玻璃红字未读数字角标、后置 `18px` 置顶琥珀 / 静音中性微胶囊、中文短时间（`刚刚 / HH:mm / 昨天 / M月D日 / YYYY/M/D`）在桌面悬停/聚焦时于顶行右端原位交叉淡显为 `⋯`（触屏右留 `28px` 零重叠），释放下方 `22px` 整行预览胶囊 100% 宽度（讨论大区发送者以冒号文本形式直嵌外层胶囊，不套内层胶囊，私聊省略冗余发送者；草稿 / 有人@你 / 图片·博客·表情·音频等组件消息仍以 `2px` 同心内嵌 `18px` 微胶囊区分，纯媒体私聊单层显示不套娃）；支持私聊置顶与 WAAPI `720ms` FLIP 滑移重排；清零所有深色悬停反切 L1 变黑坑，统一叠加通透品牌蓝或 `8–9%` 自适应浅底。
- **单轨中轴时间与简洁消息流**：
  - 撤除头像旁常驻时间戳，仅在首条、跨日或间隔 `> 5` 分钟时于中轴插一颗轻胶囊（`今天 HH:mm` / `HH:mm` / `昨天 HH:mm` / `M月D日 HH:mm`）；同人连续消息仅在换人或中间隔了任意中轴胶囊（时间 / 拍一拍 / 新消息）时重新发起头像；
  - 仅讨论大区他人簇首保留昵称，私聊双方与大区自己右侧省略昵称；气泡外侧 `.chat-msg__own-blocks > .chat-msg__meta` 常显私聊「已读 / 未读」，桌面悬停气泡 `240ms` 柔显 `HH:mm`（`[time, receipt]` 顺序零位移，触屏隐藏）；
  - 语义色彩统一：**品牌淡蓝 = 与我有关，中性柔灰 = 他人**（回复引文作者微胶囊、输入坞回复预览、拍一拍与正文 `@提及` 胶囊全线同源：他人气泡保持纯净 L1 纸色不因 `@我` 整泡染蓝，正文内 `@我` 亮品牌淡蓝胶囊、`@他人` 走中性柔灰胶囊）；跳转命中高亮仅点亮消息本体并统一用 `--color-brand-primary` 混透清透蓝；「该消息已删除」视图层去方括号收为 `24px` 轻胶囊；拍一拍为无外框轻胶囊（本人被拍亮 `10%` 淡蓝）；兼容商城蓝边直角皮肤。
- **全页两档标准动效与滚动物理**：全页 100% 收归 `720ms / 240ms` 两档标准曲线；工作台三拍入场（侧栏 `0ms` → 顶栏 `60ms` → 输入坞 `120ms`）；切频道由最底 `24` 条可见项自下而上波浪错峰入场；发收消息与拍一拍接入闭式临界阻尼弹簧平滑滚底（$\omega = 18$，用户滚轮/触摸立断）；三类弹出菜单（消息/会话/头像）桌面精准锚角绽放与 `240ms` 对称退场；`[data-smooth-scroll]` 接入局部滚轮阻尼；RMD 预取绑定 `.chat-list`（`2000px`）根治滚动文字样式跳变；`/chat/saved` 补齐入场与 `.stagger-enter`。
- **移动端原生化触屏交互（`≤992px / ≤768px`）**：
  - **抽屉手势与顶栏瘦身**：讨论区顶栏左侧以 `ChevronLeft`（带未读红点）取代双重汉堡，移动端会话标题在顶栏内绝对几何居中，私聊右侧「个人资料」在 `≤768px` 收为 `36×36` 图标圆钮把宽度还给对方昵称；支持左缘 `28px` 右滑跟手拉出抽屉与抽屉左滑关闭，抽屉高度跟随 `--chat-vv-bottom` 适配软键盘，关闭抽屉/切频道自动清理会话菜单；消息流与侧栏列表统一启用 `overscroll-behavior-y: contain` 与 `-webkit-overflow-scrolling: touch`，避免穿透拉动整页并保留 iOS / Android 真机原生滚动回弹手感；
  - **消息触屏手势与底部动作表**：触屏轻点气泡/空白收起软键盘与面板（不误弹消息详情）；水平滑动气泡（对手右滑、自己左滑）跟手浮现回复微标并快速进入引用回复；`350ms` 长按（`12px` 容差）以及移动端会话/头像操作统一升起 `20px` 顶圆角贴底动作表（支持下拉关闭，消息表附摘要预览与「详情与选字」入口）；
  - **软键盘协同与底部 Sheet 弹窗**：讨论区表情面板遵循双端合规动效——移动端（`≤768px`）以贴底 Bottom Sheet 沿 `720ms` 完整升起/落回（含全屏遮罩与下拉关闭），桌面端以脱离文档流的真实 `width / height` 外壳从 `☺` 按钮左下角 `720ms` 原地展开/对称折回（与 `.chat-menu` 同源，零 `scale()`、零消息流重排、贴边蓝光完整）；触屏打开表情/`+` 面板主动收起软键盘、聚焦输入框自动收起面板（杜绝双叠挤屏），列表监听 `ResizeObserver` 在软键盘/附件条收缩高度时自动贴底防遮挡最新消息；`≤576px` `+` 展开为输入坞等宽 `2×2` 宫格，`@` 提及浮层拉通全宽并切换触屏提示语；搜索/发起私聊/引用博客/消息详情与三类移动端动作表在 `≤768px` 统一贴底呈 Bottom Sheet 走 `720ms` 对称升落，且搜索类弹窗不首帧强抢焦点。

### 6.7 工具箱与游戏目录页（`/tool`、`/game` & `/game/collections/*`）

- **工具箱（`/tool`）**：遵循标准 `30px / 20px` 整卡可点卡片网格与搜索筛选；「理科工具」区以横跨全行的外链入口卡呈现「聪明山在线理科实验室」（`https://tool.raricy.com`，品牌蓝图标 + 域名微胶囊 + 品牌淡蓝规模主标签 + 单行能力标签 + 右侧外链按钮，桌面舒展横排、移动纵向回落）。
- **游戏主页与合集目录（`/game` & `/game/collections/*`）**：外围目录遵循站点 L1 `30px` 卡片、品牌蓝悬停光与 `PageStage` 入场，并铺设三拍错峰入场（`0ms` 标题/面包屑 → `48ms + 56ms` 主网格波浪 → `180ms / 228ms` 合集区，全 `backwards` 零锁死）；具体玩法页 `/game/<slug>` 保留各自独立画布与美术风格。

---

## 7. 维护红线速查单

1. **三阶灰 + 0 常态阴影**：`L0` 仅页底、`L1` 主卡、`L2` 卡内嵌件/输入 + `6%/10%` 自适应半透；严守 0 常态投影、0 黑影、仅 3 束官方蓝光、0 `scale()`/`translateY()`、0 处 `transition: all`。
2. **令牌边界**：严禁引入 `--fd-*` 等平行令牌；严禁把 `--color-text-tertiary` 用作可读文字色；`--color-star-primary` 仅限收藏星标语义；遮罩只用 `$scrim-modal / $scrim-viewer`。
3. **控件纪律**：100% 无边框按钮，每表单/弹窗至多 1 枚 `primary-solid` / `danger-solid`；单行固定元素用 `999px`、可能折行条目用 `20px` 限幅胶囊、主卡 `30/20px`；样式 2 单选（`50%`）/ 复选（`5px`）；严禁原生 `<select>` / `confirm()` / `alert()`，一律复用公共原语。
4. **排版与链接**：严格 4 档字重（`400/500/600/700`）、8 级字阶（下限 `0.75rem`）、4+1 档断点（`576/768/992/1200` + `808px`）；正文链接走 `@mixin inline-link` 无下划线轻胶囊、行内代码走 `999px` 胶囊、行内用户名片走 `a.rich-user-ref`。
5. **动效与加载**：不做骨架屏，统一 `RaricyLoader` + `EmptyState` + 顶沿发光 GPU 进度条；交互严格两档曲线（`720ms / 240ms`）；深浅切换站内走 `1450ms / 560px` 多波雾化、首页走柔和色变 + 活态日落月升（移动取消陀螺仪）；全量兼容 `prefers-reduced-motion: reduce`。
6. **工程纪律**：遵守 `CLAUDE.md`——本地 `main` 直接开发、无装饰性副标题、纯样式不新增样式守卫或截图测试、改文档/索引后运行 `npm run guards`、视觉调整在 `1440 / 768 / 390` + 明暗 + 减动效下实机目视验收。
