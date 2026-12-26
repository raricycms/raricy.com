# DESIGN.md — Raricy（聪明山）全站 UI/UX 设计规范

> 范围：全站主站页面、公共组件与管理端。
> 玩具区（`/game/*`）保留各自独立美术风格，不纳入强制统一；其外围页面外壳与系统弹窗仍遵循站点令牌。

---

## 1. 文档定位与分工

本文件是 Raricy 主站 UI/UX 的长期维护规范与日常开发速查手册，与仓库内两份文档分工如下：

- `DESIGN.md`（本文件）：全站视觉红线、令牌取值、核心控件契约、公共原语索引与专项体验口径。
- `docs/design-philosophy.md`：设计哲学与视觉取舍背后的原理。
- `docs/frontend-styles.md`：样式架构、目录分层、SCSS 约定与开发避坑细则。

**唯一真相源（源码）**：`src/styles-scss/base/_root.scss`、`src/styles-scss/abstracts/_variables.scss`、`src/styles-scss/abstracts/_breakpoints.scss`、`src/styles-scss/abstracts/_mixins.scss`、`src/lib/motion.ts`。

---

## 2. 核心设计准则

1. **三阶无边纸面 + 自适应半透层**：靠「页面底 → 卡片底 → 卡内嵌底」三阶实色灰与留白建层级，深层嵌套与跨底色弱件用单一自适应半透层（`color-mix`）兜底；卡片、面板、输入框、按钮常态**无描边、无黑色阴影**。
2. **三阶同色梯度**：彩色交互统一沿 `透明灰（静默） → 10%–16% 淡底 + 主色字（待命/选中） → 100% 实底 + 白字（激发/确认）` 递进。
3. **单一品牌光源与零常态阴影**：全站严守**常态 0 投影、0 黑色/中性阴影**，仅允许 `_root.scss` 中 3 束品牌蓝光（抬起 / 聚焦 / 开启态）；首页四张功能卡与个人主页积木墙按各自色相走同档柔光。
4. **形状即元素身份**：圆角只表达元素形态（单行胶囊 `999px`、主卡 `30px`、多行/内嵌/贴边浮层/限幅胶囊 `20px`、次级块与查看器 `10px`、内联微标与复选框 `5px`、同壳半高 `H/2`、头像 `8%`、图标底座/单选/纯图标钮 `50%`）。
5. **状态只动视觉、不动布局**：悬停/聚焦/按下/报错/加载严格**零 `scale()`、零 `translateY()`**、不改变尺寸，绝不挤动周围元素。
6. **两档节奏与同壳生长**：几何形变统一 `720ms cubic-bezier(0.16, 1, 0.3, 1)`，视觉反馈统一 `240ms ease-out`；下拉与展开面板必须与触发器同壳、同源、对位生长；`prefers-reduced-motion: reduce` 下所有过渡与循环装饰动画必须停止。
7. **文字只做功能**：遵守 `CLAUDE.md`，只写功能名、必要说明、操作提示与状态反馈，不写装饰性副标题。

---

## 3. 视觉基础令牌

### 3.1 颜色系统（Color Tokens）

全站统一使用 `--color-*` 语义令牌，严禁引入平行别名体系或硬编码主题色值。

| 分组 | 令牌 | 浅色 (`light`) | 深色 (`dark`) | 职责与红线 |
| --- | --- | --- | --- | --- |
| **表面一阶（L0）** | `--color-background-page` | `#F8FAFC` | `#131517` | **仅作整页纸底**，不回借给卡片内字段或下拉外壳 |
| **表面二阶（L1）** | `--color-background-card` | `#FFFFFF` | `#181A1D` | 顶栏、页脚、主卡片、展开外壳、弹窗 |
| **表面三阶（L2）** | `--color-background-content` | `#F3F5F8` | `#1E2227` | 一切卡内嵌件与弱表面唯一实色灰：输入框、搜索框、收起态下拉外壳、滑块轨道、二级评论、代码块、引用块、灰底标签（切忌 L2 表单套 L2 输入框） |
| **自适应半透层** | `--color-surface-tint` / `--color-control-idle` | `color-mix(in srgb, var(--color-text-primary) 6% / 10%, transparent)` | 同公式自动反相提亮 | 穿透任意父底色（L0/L1/L2）的兜底：`6%` 用于深层嵌套回复框、跨层行内 `<code>`、表格/列表行悬停；`10%` 用于单选/复选静默底 |
| **高亮 / 未读** | `--color-background-highlight` / `-card-unread` | `#EEF2FF` / `color-mix(L1 94%, brand 6%)` | `#1A2040` / `color-mix(L1 91%, brand 9%)` | 选中高亮区 / 未读通知卡（深浅 1:1 同构清透品牌蓝微染，与标准 L1 已读卡区分） |
| **文字主 / 辅** | `--color-text-primary` / `-secondary` | `#0F172A` / `#64748B` | `#F1F5F9` / `#94A3B8` | 正文与标题 / 元信息、占位符、次级按钮、弱化说明 |
| **分隔与灰底** | `--color-border` / `--color-text-tertiary` | `#E2E8F0` / `#DDE4EE` | `#334155` / `#2B3036` | 表格行线与导航竖线 / 禁用轨道与灰态底。**红线：`--color-text-tertiary` 严禁用于任何可读文字 `color`** |
| **品牌蓝** | `--color-brand-primary` / `-secondary` | `#2563EB` / `rgba(37,99,235,.10)` | `#23A5FF` / `rgba(35,165,255,.10)` | 主行动、选中、聚焦、鱼干投喂 |
| **警示红** | `--color-warning-primary` / `-secondary` | `#EA3B3B` / `rgba(255,47,47,.10)` | `#FF3535` / `rgba(255,53,53,.10)` | 危险/删除、错误提示、点赞态、跌 |
| **成功绿** | `--color-success-primary` / `-secondary` | `#10B981` / `rgba(16,185,129,.10)` | `#10B981` / `rgba(16,185,129,.12)` | 成功提示、评论统计、签到徽点、涨 |
| **收藏黄** | `--color-star-primary` / `-secondary` | `#F1C40F` / `rgba(241,196,15,.12)` | `#FFD93D` / `rgba(255,217,61,.14)` | **仅限收藏星标语义**（收藏夹与每日一言私密收藏；严禁借作行内代码等非收藏装饰） |
| **分类强调色** | `--color-accent-{blue,amber,cyan,violet}` + `-soft` | `#3B82F6` / `#F59E0B` / `#06B6D4` / `#8B5CF6` (12%) | `#60A5FA` / `#FBBF24` / `#22D3EE` / `#A78BFA` (16%) | 区分并列项（功能卡、可见性标签、警告提示条琥珀），不承载危险语义 |

- **个人主页积木墙专属色（Tone）**：`--color-tone-{blue,mint,apricot,violet,rose,graphite}` 与 `--color-tone-ink-2` / `--color-tone-inset` 仅限 `/u/[id]` 积木墙卡片使用，不外借。
- **全局微状态与卫生**：
  - **Autofill**：`input:-webkit-autofill`（含 `:hover` / `:focus`）用大尺寸 `inset` 内阴影压回 `--color-background-content` 并锁定 `-webkit-text-fill-color: var(--color-text-primary)`。
  - **文本选中（`::selection`）**：柔和品牌蓝半透底 `color-mix(in srgb, var(--color-brand-primary) 20%, transparent)`，文字保持当前前景色。
  - **禁用态（`:disabled`）**：统一 `opacity: 0.45; cursor: not-allowed;`，不加灰边框。
  - **图标、滚动条与头像**：`lucide-react` 图标统一 `strokeWidth={1.75}`（`≤14px` 微标允许 `2`），按钮图文间距 `6px–8px`；自定义滚动条复用 `@include m.custom-scrollbar`；全站头像圆角统一 `8%`。

### 3.2 排版与字号阶梯（Type Scale）

字体家族保持自托管四栈，**不引入中文字体包**：
- `--font-body`：`'Kumbh Sans', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Noto Sans', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Segoe UI', sans-serif`
- `--font-brand`（Outfit）、`--font-mono`（JetBrains Mono）、`--font-numeric`（Raricy Numeric + `tabular-nums`，`ascent-override: 96% / descent-override: 25% / line-gap-override: 0%` 校准垂直度量与正文/中文基线齐平，所有金额/计数/页码/时间必填）。
- **无中点信息分组**：业务 UI 禁以 `·` 拼接同行信息，改用 `.meta-row` 留白间距与基线对齐、`.meta-pill` 轻灰微胶囊或自然标点表达层次；按钮内附加数值以独立内嵌轻胶囊呈现（如签到按钮 `+3`），避免 flex 混排裸文本导致空格吞并与基线错位。

**字重严格 4 档整数**（禁用 `bold / normal / 650`，`800` 仅限首页/404/500 舞台标题特例）：
- `400`（正文 / 阅读 / 输入 / 辅助说明）
- `500`（轻元信息 / 表单 label / 导航项；不靠 `500` 承担主层级，防 Windows 雅黑退回 `400`）
- `600`（按钮 / 卡片标题 / H2-H3 / 弹窗标题 / 当前选中态）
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

### 3.3 圆角阶梯（Radius Scale）

严禁使用令牌之外的零散圆角（如 `4/6/8/12/14/16/18/22/24px` 等）：

| 令牌 | 取值 | 语义与落点 |
| --- | --- | --- |
| `$radius-max` | `999px` | **一切固定单行可操作物、单行列表/选择行、行内代码与标签**：主/次/切页按钮、单行输入与只读单行框、搜索框、下拉触发、分段滑块、分页、单行榜单/选人/菜单项、单行附件条、无下划线轻胶囊链接、行内 `<code>`（配整数 `2px` 纵距 + `9–10px` 横距防错位拥挤）、栏目/状态/读数胶囊、开关轨道、Toast、滚动条 |
| `$radius-card` | `30px` | **所有桌面端主卡片与容器**：博客卡、通知卡、剪贴板卡、投票卡、收藏夹卡、图床/音频卡、工具卡、设置卡、表单卡、管理面板、模态弹窗（`≤768px` 统一降为 `20px`；首页桌面功能卡 `36px` 为舞台特例） |
| `$radius-field` | `20px` | **多行字段、内层容器、贴边浮层与限幅胶囊**：`textarea`、`RichComposer`、代码块、楼中楼子评论卡、卡内嵌套子卡、移动端主卡、贴边弹出菜单 / 表情面板 / `@` 提及浮层；以及**默认单行但长文案可能折行的条目**（投票选项、收藏/规则勾选行、开发者工具行、Reactive MD 徽标/图例——单行 `≤44px` 时几何等价完整胶囊，折行自动封顶） |
| `$radius-large` | `10px` | **次级多行块与媒体容器**：提示条（`.alert`）、两行列表项、正文引用卡、图片缩略图与评论内联图、内容/图片查看器、弹窗内 `.list-group` |
| `$radius-small` | `5px` | **内联微元素与复选框**：`<kbd>` 键盘按键、复选框外框、极小焦点框 |
| 同壳展开 | `height / 2` | 展开后锁死半高：`42px → 21px`、`48px → 24px` |
| 身份形状 | `8%` / `50%` | `8%` **仅用于头像**；`50%` **仅用于淡底图标底座、单选框与所有纯图标按钮**（含顶栏汉堡、关闭钮、删除/已读图标钮、富文本工具条钮、折叠箭头钮） |

### 3.4 光晕、边框、遮罩与层级

- **光晕三束（唯一合法阴影；全站常态 0 投影、0 黑影）**：
  - `--shadow-card-brand`（Light `0 2px 25px rgba(37, 99, 235, 0.15)` / Dark `0 2px 20px rgba(35, 165, 255, 0.1)`）：固定顶栏、页脚、吸顶态工具条（常态 0 投影）、展开中的同壳面板、贴边浮层菜单、**整卡可点**卡片的 `:hover`（绝不给静态、L2 嵌入控件悬停或叠层常态卡片加阴影）。
  - `--shadow-focus-brand`（Light `0 0 25px rgba(37, 99, 235, 0.28)` / Dark `0 0 20px rgba(35, 165, 255, 0.32)`）：0 偏移均匀散光；所有表单字段、搜索框、分页输入、收起态下拉外壳键盘聚焦（`:focus-visible`）与可聚焦卡片的焦点反馈。
  - `--shadow-glow-brand`（Light `0 2px 14px rgba(37, 99, 235, 0.35)` / Dark `0 2px 14px rgba(35, 165, 255, 0.38)`）：小型圆形开关、勾选钮、未读蓝点、滑杆拇指的开启态发光，以及 `primary-solid` 悬停柔光。
- **边框白名单（除此以外一律 `border: none`）**：
  1. 正文内容语义线：表格单元格底线、`blockquote` 左线、正文 `hr`、正文标题底线、顶栏品牌与导航间竖线。
  2. 拖放上传区：`2px dashed var(--color-border)`。
  3. 聊天气泡商品皮肤（如 `blue-outline-square`）。
  4. 焦点无障碍轮廓：`:focus-visible { outline: 2px solid var(--color-brand-primary); outline-offset: 2px; }`（`overflow: hidden` 容器内使用负偏移 `-2px` 防裁切）。
- **遮罩两档**：统一引用 `$scrim-modal`（`rgba(0,0,0,0.5)`）与 `$scrim-viewer`（`rgba(0,0,0,0.8)`），禁止裸写 `rgba(0,0,0,...)`。
- **Z-Index 两层阶梯**：
  - 页内局部层：`$z-sticky: 40`（吸顶条）、`$z-drawer: 80`（窄屏抽屉/侧栏）。
  - 全局浮层：`$z-header: 1030`（移动蒙版 `1029`）、`$z-modal: 1050`、`$z-viewer: 1060`、`$z-alert: 1100`。

### 3.5 间距、列宽与断点

- **间距令牌（4px 基准）**：`$space-1: 4px` · `$space-2: 8px` · `$space-3: 12px` · `$space-4: 16px` · `$space-5: 20px` · `$space-6: 24px` · `$space-8: 32px`。桌面标准主卡内距 `$space-6` 或 `22px 24–26px`，大表单/设置卡 `$space-8`，窄屏收一档（`$space-4` 或 `$space-6`）。
- **容器与列宽**：常规页面统一 `@include m.site-width-ladder`（`<992px` 全幅 / `≥992px` `960px` / `≥1200px` `1140px`，左右内距 `$space-4`）；长文阅读页 `max-width: 900px`；单列列表页（如通知中心）`~840px` 对齐博客正文栏；窄单列表单页 `max-width: 600px`（投票详情 `720px`）。
- **断点统一**：严格使用 `abstracts/_breakpoints.scss` 的 4 档（`576 / 768 / 992 / 1200px`）+ 顶栏专属 `808px`，禁止新增非标裸写断点。

### 3.6 动效规范

- 仅允许使用 `$motion-duration`（`720ms`）+ `$motion-easing`（`cubic-bezier(0.16, 1, 0.3, 1)`）与 `$feedback-duration`（`240ms`）+ `$feedback-easing`（`ease-out`）。
- **严禁 `transition: all`**，一律显式列出过渡属性。
- **可打断与无障碍**：所有动画可随时打断、关闭瞬间 `pointer-events: none` 不锁交互；`@media (prefers-reduced-motion: reduce)` 必须停用全部过渡（含 `_reset.scss` 全局 `*` 过渡）与循环装饰动画（含顶栏 3 颗 `pulse` 徽点）。

---

## 4. 核心控件与公共原语

> 原则：新页面与新功能直接复用已有公共原语，绝不重复造轮子。

### 4.1 按钮（Button）

- **100% 无边框 + 唯一交互配方**：所有按钮通过 `@include m.btn-primary-solid`、`m.btn-danger-solid`、`m.btn-primary`、`m.btn-secondary` 或 `m.btn-tab` 生成，严禁描边、悬停位移或 `scale()`。
- **语义变体**：
  - `primary-solid`（**唯一终结主 CTA**）：实蓝底白字 + 悬停微亮与 `--shadow-glow-brand`；**铁律：每表单 / 每弹窗至多 1 枚**（仅用于发布、保存、提交、登录、确认等落槌动作）。
  - `danger-solid`（**对称终结危险 CTA**）：实红底白字 + 悬停微亮与柔红光；**仅限高危确认弹窗唯一终结确认按钮，每弹窗至多 1 枚**。
  - `primary`（行内轻主操作）：淡蓝底蓝字 → 悬停实蓝白字（如内嵌搜索钮、添加项、卡片轻主操作）。
  - `secondary`（次级）：透明灰字 → 淡蓝底蓝字 → 按下实蓝白字；`tab`（切页/筛选）：同次级，`.is-active` 常驻淡蓝底蓝字且按下不闪实底。
  - `danger` / `danger-secondary` / `success`：分别沿警示红与成功绿三阶递进。
- **尺寸档位**：`sm`（高 `32px`，`0.85rem`）、`md`（默认，高 `40px` / 触屏 `44px`，`0.9rem`）、`lg`（高 `44px`，`0.95rem`）；纯图标按钮一律 `border-radius: 50%` + `@include m.hit-target-44` 保证 `≥44×44px` 触控热区；异步提交态锁定按钮等宽不挤动邻近控件。

### 4.2 表单、选择器与开关（Form Controls）

- **单行输入 / 搜索框**：`@include m.field-surface`，`$radius-max (999px)`，`L2` 底色（`--color-background-content`），高 `42–44px`，聚焦亮 `--shadow-focus-brand`；内嵌按钮搜索框复用 `.search-field`，非空态带 `.search-clear-icon` 圆形 `×` 清空钮。
- **多行输入**：`@include m.field-surface`，`$radius-field (20px)`，内距 `12px 16px`。
- **专用表单控件**：
  - 文件选择条 `.filepick`：`L2` 底色 + `44px` 清空热区；
  - 密码输入：复用 `PasswordInput.tsx`（内置无边框圆形显隐眼 + `44px` 热区 + `aria-label`）；
  - 折叠区：全局 `:where(details)` 自动隐藏浏览器黑三角，统一左侧 `ChevronRight` 旋转图标与胶囊悬停；
  - 滑杆 `input[type="range"]`：无边框 `L2` 胶囊轨道 + 品牌蓝圆拇指 + 拖动/聚焦 `--shadow-glow-brand`；
  - 拖放上传：复用 `MediaDropZone`（键盘 `Enter`/`Space` 可达、`:focus-visible`、拖入品牌淡蓝高亮）。
- **下拉选择器与同壳菜单（标准选择框样式，禁止原生 `<select>`）**：
  - 通用字段下拉统一使用 **`ExpandSelect.tsx`**（支持 `ariaDescribedBy`、`data-value`、空间不足自动向上 `.is-up`、完整键盘导航）；博客目录筛选使用 **`BlogCategorySelect.tsx`**（支持文字自适应宽度与二级子栏目）；
  - 全站同壳下拉与选择触发器（`ExpandSelect`、`BlogCategorySelect`、顶栏用户菜单 `.site-user-dropdown`、正文 Reactive MD 下拉/日期选择器）严格统一标准交互：收起态在精确指针悬停时**零阴影**，切不透明品牌淡蓝底 `@include m.expand-shell-hover`（首页毛玻璃顶栏走 `--color-brand-secondary`）+ `--color-brand-primary` 品牌蓝字/箭头（不闪实蓝），仅键盘聚焦（`:focus-visible`）时在外壳亮 `--shadow-focus-brand`；展开态平滑切 `L1` + `--shadow-card-brand`，选项一律沿 `btn-tab` 口径。
- **单选与复选（样式 2）**：无边框、同尺寸（桌面 `20px` / 触屏 `24px`）、同白 `✓`、同开启态 `--shadow-glow-brand`，仅形状区分——**单选 `50%`、复选 `5px`**；空闲底 `--color-control-idle (10%)` → 悬停 `--color-brand-secondary` → 按下/选中 `--color-brand-primary`；整行 `<label>` 可点。
- **分段滑块（`Segmented`）**：仅用于固定互斥视图切换，L2 胶囊轨道 + 等宽按钮 + `720ms` 淡蓝滑块，桌面端悬停未选项柔和转主墨色，触屏端防粘连。
- **报错定位**：保持零边框、零错误 div 的纯 Toast 口径，多字段表单校验复用 `toast.ts` 的 `focusInvalidField` / `validateFormWithToast` 自动聚焦首错格并闪现警示红光晕。

### 4.3 卡片（Card）

- **主内容卡**：`L1` 底色、无边无影、`$radius-card (30px)`（`≤768px` 降为 `20px`）；卡内嵌套卡走 `L2` + `20px`（紧凑媒体/摘要块用 `10px`）。
- **整卡可点态**：仅在整卡为可点热区时加 `transition: box-shadow $feedback-duration $feedback-easing`，`:hover` 仅亮 `--shadow-card-brand`（不换底色、不描边、不位移），并挂 `@include m.clickable-card-cue` 在触屏端右下角呈现轻箭头提示，桌面端保持纯净纸面。

### 4.4 弹窗与对话框（Modal & Dialog）

- **统一外壳**：常规弹窗复用 **`Modal.tsx`**（`720ms` 完整升起 + `720ms` 落回、遮罩 `240ms` 淡入淡出、关闭瞬间 `pointer-events: none`、Escape 栈、焦点归还与 `initialFocusRef`，桌面 `30px` / 窄屏 `20px`，内部靠留白分段不画分割线，关闭钮为 `50%` 无边框圆钮）。
- **确认对话（严禁原生 `confirm()` / `alert()`）**：统一调用 **`ConfirmModal.tsx` / `confirmDialog()`**（常规确认配 `primary-solid`，删除/高危配 `danger-solid`）。
- **内容查看器**：使用 `$scrim-viewer` + `$z-viewer` + `$radius-large (10px)`。

### 4.5 标签、提示条、进度条、浮层菜单、分页、Toast 与提示气泡

- **标签 / 徽标**：一律 `$radius-max (999px)` + 无边框 + 淡底彩字（常规灰用 `L2` + 次级字，分类/状态用 `-soft / -secondary` + 主色）。
- **提示条（`.alert`）**：无边框、`$radius-large (10px)`、四态（info / success / warning / danger）淡底同色字 + 左侧 `lucide-react` 图标。
- **进度条（`.progress`）**：无边框 `L2` 胶囊轨道 + 纯净胶囊进度填充（无斜条纹）。
- **贴边浮层菜单**（`_sticker-picker.scss`、`_composer.scss`、`_markdown-editor.scss`）：统一 `$radius-field (20px)` + `L1` 卡底 + `--shadow-card-brand` + 零分割线 + `btn-tab` 胶囊选项 + `Esc`/外部点击关闭；`.md-editor` 外壳底色为 `L2`。
  - 例外：博客详情底栏 **`BlogManageMenu`** 属于操作条内原地横向展开的 `L2` 胶囊（`48px / 24px`），全程保持 `L2` 底色与零阴影，不浮起。
- **分页（`SitePager` / `AdminPager` + `PagerShell`）**：作为与顶部筛选条、左侧栏同级的高一级列表控制器，采用 L1 卡片底大胶囊底座（窄屏 `26px` 限幅圆角，常态 0 阴影）；`±2` 页码窗口 + 居中 `<MoreHorizontal />` + 首末页常驻禁用态 `<` / `>` 防横向跳动 + `btn-tab` 等宽数字页码 + `44px` 触控热区；跳页采用与 `.search-field` 同源的 `36px`（触屏 `40px`）L2 复合胶囊（左 `输入页码` 纯数字输入 + 右 `30×30px` 同心正圆 `btn-primary` 向右小箭头钮 `ChevronRight`，焦点蓝光挂 `:focus-within`）。翻页时选页栏原地稳停、0ms 乐观高亮目标页码且全程可打断重选，仅上方正文内容区无错峰整体水平移出淡出（零高斯模糊）→ 请求超 `95ms` 在纯净 L0 舞台自动避让选页栏淡入 `RaricyLoader` → 首帧绘制前静默归位至列表顶端（短列表 0px 不滚动；长列表归顶时在屏选页栏同步平滑向下滑出屏幕底沿并归回新页底）→ `RaricyLoader` 按实测透明度原位 0px 柔隐淡出 → 新页正文无错峰同向水平滑入淡入；同页筛选/搜索/排序仍保持原地高斯虚化。
- **Toast 与就地复制**：
  - Toast 走右上角毛玻璃胶囊（`color-mix(card 78%, accent 16%)` + `blur(14px)`），具备移动端避让顶栏、多行自动退让 `20px`、`44px` 关闭热区、悬停暂停倒计时、同屏上限 `3` 条；
  - 所有复制操作统一复用 **`CopyButton.tsx` / `useCopyFeedback`**，在按钮原地切换 `Copy → ✓`（`1.5s` 自动复位），不再刷 Toast。
- **桌面轻量胶囊 Tooltip**：通过 `data-tooltip` 提供，仅在 `@media (hover: hover) and (pointer: fine)` 生效，触屏不触发。

---

## 5. 全站专项体验与版式规范

### 5.1 即时点击反馈、严格作用域加载与全站出入场动效

- **严格四级加载管辖边界（「只动将要变化的那一块区域，绝不越界波及不变外壳」）**：
  1. **全局全屏毛玻璃舞台（`scope: 'global'` —— `RouteProgress.tsx` + `PageStage.tsx`）**：**仅限跨顶层页面跳转**（`nextUrl.pathname !== curUrl.pathname` 且不处于同一共享子壳内）。0ms 启动顶部 `2.5px` 品牌蓝进度条并轻降底层透明度至 `0.92`（绝不加 `transform` 以保护 `sticky`/`fixed`）；不设会提前清空旧页面的分段 `loading.tsx`，超过 `90ms` 统一在顶栏下方浮起全视口无切边高斯毛玻璃层（浅色 `64% + blur(12px)` / 深色 `54% + blur(14px)`），`64px` `RaricyLoader` 经底部光学抬升落于可见舞台 `~45%` 心理学视觉中心（`300ms` 淡入、`280ms` 平滑淡出并衔接 `360ms` 入场）。**绝对禁止**介入任何同路径查询刷新或共享子壳内切页。
  2. **共享子壳内容区原生高斯虚化（`scope: 'subshell'` —— `SubShellPendingRegion.tsx` + `useOpticalCenter.ts`）**：**仅限共享固定外壳下的子路由切换**——管理端（`/admin/*` ↔ `/audit`）只作用于 `.admin-content` 右侧内容列（左侧固定侧栏保持清晰可点）；每日一言（`/quotes` ↔ `/quotes/history` / `saved` / `submissions`）只作用于 `DailyQuoteNav` 下方正文区（页眉与导航标签栏保持清晰可点）。**禁止**在局部内容上盖带圆角硬边的矩形 `backdrop-filter` 补丁块，统一对 `.__body` 本体施加原生高斯虚化（浅色 `blur(8px) + opacity: 0.48` / 深色 `blur(10px) + opacity: 0.42`）自然融入页底，`RaricyLoader` 精准悬停于可见区域的 `45%` 心理学视觉中心。
  3. **页内列表/局部数据区原生高斯虚化（`scope: 'inline'` —— `InlinePendingRegion.tsx` + `useOpticalCenter.ts`）**：**所有同路径查询参数变化**（搜索、栏目、排序、侧栏范围、状态筛、翻页/跳页）严格归属 `inline`，绝不升级触发全屏毛玻璃；保留旧列表不卸载（`/blog` 与 `/explore` 的 `<Suspense>` 不设随筛选变化的重挂 `key`），直接对列表本体施加原地高斯虚化（浅色 `blur(8px) + opacity: 0.48` / 深色 `blur(10px) + opacity: 0.42`），并将 `56px` `RaricyLoader` 动态定位于可见列表区的 `45%` 心理学视觉中心（与首屏空区 `<Suspense fallback>` 0.0px 同心），保留 `PageHeader`、筛选条与侧栏清晰不动。全面覆盖博客目录、对外目录、通知列表翻页（通知「全部/未读」自带 0ms 本地乐观切换并标 `data-no-progress` 不干扰）、小鱼干流水、交易记录、邀请码记录、图床/音频床管理、往期/收藏一言及管理端/公示列表。讨论区 `/chat` 频道切换由工作台自身承接，不触发导航遮罩。
  4. **弹窗 / 卡片局部与单按钮行内（零无意义占位卡片）**：严禁在 `RaricyLoader` 背后套与加载完界面毫无关联的孤立空卡片（`/settings` 整页加载、评论区加载、K 线图加载均保持透明画布，仅错误/空态保留提示卡片）；弹窗/选择器/评论区/设置页异步取数统一复用 `RaricyLoader`（`delayMs={0}`，`320ms` 柔显 + 卸载前自动交由全局层完成 `280ms` 原位连续相位淡出）并统一落于容器 `~45%` 心理学视觉中心；轻量可逆开关走 0ms 乐观更新；行内提交按钮统一内嵌 `ButtonSpinner.tsx`（方案 A `currentColor` 细环 + `aria-busy` + 锁宽防抖）。
- **不做骨架屏，让 `RaricyLoader` 唱主角**：区块、弹窗、筛选刷新与跨页毛玻璃舞台统一复用 **`RaricyLoader.tsx`**（`size` 传像素 `number`，提供 `inline / compact / block / page` 四档；原彩四色、零位移「空隙互补」Logo 动画，采用全局单调连续相位与首帧布局同步定位）。被动首屏默认 `delayMs = 80`，**所有主动点击进入的弹窗/选择器/评论区/设置页与列表筛选统一 `delayMs={0}`**（`320ms` 柔显、`280ms` 原位淡出），清零纯文字「加载中…」占位；异常兜底由全局 `src/app/error.tsx`（无边白卡 + 功能文案 + `primary-solid` 重试钮）承接。
- **全站完整入场与出场动效**：
  - **页面与卡片入场**：全局 `PageStage` 保证全站 110+ 页面均具备跨页平滑衔接与 `360ms` 入场显影（首页 `/` 与 `/game/*` 保留独立动效）；高频内容页与网格叠加 `.stagger-enter` / `.fade-enter`（位移 `18px` / `680ms cubic-bezier(0.22, 0.68, 0.32, 1)` 与透明度 `480ms cubic-bezier(0.35, 0, 0.45, 1)` 分离曲线，前 7 项 `56ms` 错峰、第 8 项起封顶 `360ms`），覆盖博客目录/详情/评论、探索、签到、小鱼干、设置、故事、邀请码、图床/音频床、剪贴板、投票、收藏、每日一言、文档、工具目录、认证与联系页。
  - **弹窗与浮层对称出场**：`Modal.tsx`（常驻过渡）、`ModalOverlay.tsx`（退场保活）与 `useExitTransition.ts` 为全站弹窗（`.modal` 与 `.modal-overlay`）、图片灯箱（`ImageLightbox`）与贴边表情面板（`StickerPicker`）统一补齐对称退场动效，关闭瞬间立即释放 `pointer-events: none`，播完退场再卸载；`prefers-reduced-motion: reduce` 下全部归 `none` 瞬达。

### 5.2 空状态（`<EmptyState>`）

统一复用 **`EmptyState.tsx`**，分两档尺寸：
- `page`（整页空态）：`50%` 圆形淡底图标底座 + 简洁功能说明 + 可选主行动按钮（无装饰性副标题）；
- `compact`（卡内紧凑空态）：轻间距居中排布，适配表格、评论区、侧栏与子区块。

### 5.3 深浅色切换动效与首页日落月升（`public/static/js/core/base.js`）

- **站内内容页（多波追击大雾化 View Transitions）**：定档 **`1450ms` 轻缓入柔长缓出曲线 `cubic-bezier(0.28, 0.08, 0.22, 1)` + `48px` 起手柔晕 + `560px` C1 平滑（smoothstep）羽化雾宽**；连点持续从按钮中心释放新的同心柔雾波向前追击，绝不倒流回收；配合 `.theme-instant-swap` 与 `mask-size: 100%` 零跳闪、手型光标锁定、防连点双击选字，并放行滚动与 `resize`。
- **首页 `/`（全屏柔和色变 + 100% 活态日落月升）**：不拍 View Transition 冻结截屏，直接通过 `@property --hero-sky / --hero-sky-blue`、SVG 山景 `fill/stroke` 与临时 `html.home-theme-morph` 同步顶栏实现 `1100ms` 全屏柔和色变，同时由 `base.js` 同一脉冲栈写入 `<html>` 的 `--vt-hero-orbit / --vt-hero-sun-opacity / --vt-hero-moon-opacity` 逐帧驱动日月逆时针旋落升起（高速连点零重影、零穿帮、奇偶落位严格不变）。
- **无缝 Apple 双层同心反相圆图标**：内外反向旋流与同一脉冲栈完全同频；外弧 `r=9.45` 埋入外环、内弧 `4.78/4.98` 微叠零缝隙；独立顶层活态渲染，严格零 `scale()`。
- **第三方同步**：`TurnstileWidget.tsx` 实时监听 `data-theme` 切换明暗皮肤。

### 5.4 正文三套排版与博客详情页眉

- **三套正文统一**（`_blog.scss`、`_doc-prose.scss`、`_markdown-body.scss`）：
  - 主容器卡 `30px`（窄屏 `20px`）；
  - 代码块统一 `20px` 圆角（`$radius-field`）+ `L2` 底色 + **`ProseCodeCopy.tsx`** 右上角就地 `Copy → ✓` 复制钮（`btn-secondary` 透明底、`28px` 高 + 距边 `6px` 与 `20px` 圆弧精确同心）；
  - 行内 `<code>` 统一 `$radius-max (999px)` 胶囊 + `6%` `--color-surface-tint` + 整数 `2px` 纵距与 `9–10px` 横距（`pre code` 归零）；
  - 评论/讨论内联图去框、统一 `10px` 圆角；正文 `h1–h6` 设 `scroll-margin-top: 96px`；
  - 全站正文与元信息链接统一使用 **`@mixin inline-link`**（无下划线轻胶囊：常态品牌蓝 → 悬停淡蓝胶囊 → 按下实蓝白字，显式清零 `background-image`，整数 `2px` 纵距消除高 DPR 像素错位，`box-decoration-break: clone` 支持折行；独立行动入口走 `btn-secondary` 胶囊）。
- **博客页眉与列表/详情统一智能时间**（`_blog.scss`、`BlogTimestamps.tsx`、`BlogTimestampsDetail.tsx`）：
  - 详情页眉采用居中倒金字塔自然 DOM / Tab 顺序：居中 `<h1>` → 无常驻底色 `26px` `8%` 头像作者署名（悬停淡蓝胶囊）→ 透明闲置时间胶囊收底；
  - 列表卡片（`/blog` 与 `/explore`）与详情常态共享同一套 `--font-numeric` + `500` 字重 + 次级灰连续中文智能相对时间（`刚刚/N分钟前/N小时前/昨天 HH:MM /N天前/M月D日/YYYY年M月D日` + `发布`；24 小时内编辑胶囊显示 `刚刚/N分钟前/N小时前编辑`，满 1 天为 `已编辑`；按更新排序直接展示智能编辑时间），列表态保持纯服务端零客户端 JS 与整卡点击零冲突（`title` 悬停可见精确双时间）；
  - 详情页点击以 `720ms` 单舞台定心水平变形为 `L2` 水平时间带（`● 发布于` / `● 最后编辑于` 精确到秒 + 发光蓝点标记最新节点 + 右侧同心 `26px` 收起圆钮，0px 标题位移、先淡出后淡入无重影、失焦/点空白/Esc 自动缩回）。

### 5.5 外壳、表格、抽屉与移动端适配

- **顶栏与页脚**：顶栏汉堡 `50%` 圆形无边框按钮，用户下拉菜单统一 `1.2rem` 图标槽宽与 1–8 项错峰展开；移动端页脚字号 `≥0.75rem`、无 `!important`、社交图标带 `44×44px` 触控热区；面包屑与 `PageHeader` 统一左对齐。
- **表格**：`_table.scss` 悬停用 `6%` `--color-surface-tint`，数值列右对齐 + `tabular-nums`，`.table-responsive` 可横滑边缘柔和渐隐。
- **抽屉与回顶**：移动端抽屉与蒙版统一 `720ms` 滑入滑出与安全区留白；**不新增全站「回到顶部」悬浮按钮**。

### 5.6 通知中心与单列列表页版式语言

以博客主页为视觉锚点，统一通知中心及同源单列列表页骨架：
- **840px 骨架与零滞后吸顶渐隐蒙版**：全站所有吸顶横栏（博客/探索 `.blog-filters`、通知 `.notifications-toolbar-wrap`、管理端 `.admin-toolbar` 与移动导航条、个人主页编辑态 `.bento-toolbar`）统一通过 `@mixin sticky-bar-mask` 铺设常驻 `opacity: 1` 的页面底色 `L0` 渐隐蒙版：以精确像素停点 `calc(100% - $fade)` 覆盖顶栏缝隙至栏底（100% 实色不透底），仅在下方留白带内平滑溶隐（静止时不压首卡、任意速度狂滑 0ms 零露底）；通知页单列宽 `~840px`、内嵌 `L1` 纯白大胶囊工具条（常态 0 投影，吸顶亮 `--shadow-card-brand`）。
- **独立卡流与 2×2 空间纪律**：独立 `30px/20px` 卡片流；未读卡走深浅 1:1 同构 `--color-background-card-unread` + 发光品牌蓝点，已读卡走标准 `L1`；`8%` 头像叠加 `50%` 镂空微标；右上纯时间戳、左下来源胶囊、右下固定 `标为已读 / 删除` 槽位（0ms 乐观更新，单点已读原地淡隐零位移防误触）。
- **0 常态阴影 3 层 iOS 纸面叠层**：已读自动叠层与手动整天折叠均严守 **0 常态阴影**，纯靠三阶纸色微差区分叠纸（仅悬停顶卡亮 `--shadow-card-brand`），持久 DOM 双向可打断 `720ms` 错峰扇形展开/收回 + 单轨 `0fr` 整天折叠。
- **格式塔接近律 5 档间距**：左置一体化分组头内部 `6px` `<` 分组头到首卡 `8px` `<` 同组卡距 `12px` `<` 未读与已读分区 `24px` `<` 天与天之间 `40px`。

---

## 6. 维护红线速查单

1. **三阶灰 + 0 常态阴影**：`L0` 仅页底、`L1` 主卡、`L2` 卡内嵌件/输入 + `6%/10%` 自适应半透；严守 0 常态投影、0 黑影、仅 3 束官方蓝光、0 `scale()`/`translateY()`、0 处 `transition: all`。
2. **令牌边界**：严禁引入 `--fd-*` 或其他平行令牌；严禁把 `--color-text-tertiary` 用作可读文字色；`--color-star-primary` 仅限收藏星标语义；遮罩只用 `$scrim-modal / $scrim-viewer`。
3. **控件纪律**：100% 无边框按钮，每表单/弹窗至多 1 枚 `primary-solid` / `danger-solid`；单行固定元素用 `999px`、可能折行条目用 `20px` 限幅胶囊、主卡 `30/20px`；样式 2 单选(`50%`)/复选(`5px`)；严禁原生 `<select>` / `confirm()` / `alert()`，一律复用公共原语。
4. **排版与链接**：严格 4 档字重（`400/500/600/700`）、8 级字阶（下限 `0.75rem`）、4 档断点（`576/768/992/1200` + 顶栏 `808px`）；正文链接走 `@mixin inline-link` 无下划线轻胶囊、行内代码走 `999px` 胶囊。
5. **招牌动效与加载**：不做骨架屏，统一 `RaricyLoader` + `EmptyState`；深浅切换站内走 `1450ms / 560px` 轻缓入多波雾化、首页走全屏柔和色变 + 活态日落月升，全站统一无缝反相圆图标与 Turnstile 深浅同步；全量兼容 `prefers-reduced-motion: reduce`。
6. **工程纪律**：遵守 `CLAUDE.md`——本地 `main` 直接开发、无装饰性副标题、纯样式不新增样式守卫或截图测试、改动 `docs/` 时运行 `npm run guards`、视觉调整在 `1440 / 768 / 390` + 明暗 + 减动效下目视验收。
