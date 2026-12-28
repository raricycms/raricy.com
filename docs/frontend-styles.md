# 前端样式规范

本站（聪明山 / Raricy.com）的统一设计文档。覆盖全站主站页面、业务模块、工具箱、管理端以及公共顶栏与页脚，以**首页（`/`）**、**博客主页（`/blog`）**、**博客详情页（`/blog/[id]`）**与**通知中心（`/notifications`）**为核心视觉样本。玩具区（`/game/*`）保留各自独立美术风格，其外围页面壳与系统弹窗仍遵循本站令牌。

> 交互式控件实景预览见同目录的 `docs/design-system.html`（直接用浏览器打开即可查看明暗主题与各控件的真实交互状态）。

## 1. 定位与总纲

如果用一句话概括这套界面的性格：**三阶无边纸面 + 自适应半透层、同心胶囊几何、一套三阶色梯、一束品牌蓝光、两条舒展动效线。**

各功能页面虽然承担着不同的任务——首页是品牌舞台、博客主页是信息目录、博客详情页是深度阅读与讨论、通知与工具管理页是高频作业台——但它们共用同一套高度克制、彼此咬合的设计语法：

- **统一高于特例**：不按页面重新发明按钮、下拉、圆角、弹窗或阴影；页面性格只体现在版式组合与内容表达，不破坏基础语言。
- **单一真相源**：令牌位于 `src/styles-scss/base/_root.scss` 与 `src/styles-scss/abstracts/_variables.scss`，交互配方位于 `src/styles-scss/abstracts/_mixins.scss`，脚本动效常量位于 `src/lib/motion.ts`。

## 2. 整体设计理念

整套设计语言由五根支柱构成，彼此分工明确、互不越界：

1. **三阶无边纸面 + 自适应半透层（底色建层级，不用线框）**
   界面由「页面底（L0） → 卡片底（L1） → 卡内嵌底（L2）」三阶实色灰叠出空间，靠底色差与留白区分区域；深层嵌套或跨底色弱件用自适应半透层（`6% / 10%`）兜底。普通卡片常态**不描边、不投影**；版块之间不画结构分割线，线条仅保留给正文内的语义分隔（标题底线、引用块左线、表格行线）与拖放上传区虚线。
2. **三阶同色梯度（全站统一的色彩交互语法）**
   无论主要按钮、次级按钮、导航切页、点赞投喂收藏，还是统计胶囊与首页引导标签，全站所有彩色交互都归于同一条递进链：
   `透明灰（静默） → 10%–16% 淡底 + 主色字（待命 / 选中 / 标记） → 100% 实底 + 白字（激发 / 确认）`；每张表单或弹窗至多允许 1 枚终结实底主按钮（`primary-solid` / 危险确认 `danger-solid`）。
3. **单一光源（只用品牌蓝光，零常态阴影与黑色阴影）**
   全站严守**常态 0 投影、0 黑色/中性投影**，只留一束品牌蓝光，按用途分为三档：浮层/吸顶态工具条与可点卡片悬停的**抬起光**、字段与收起态下拉外壳键盘聚焦的**聚焦光**、小圆钮/单复选/未读点开启的**点亮光**（首页四张功能卡与个人主页积木墙按各自色相走同档柔光）。
4. **同心胶囊几何（圆角即元素身份）**
   圆角只用来区分「这是哪一类元素」：单行可操作物与小标记一律是**胶囊（`999px`）**，主内容容器是**大圆角卡片（`30px`，窄屏 `20px`）**，多行输入、代码块、贴边浮层与内层嵌套卡向内收一档为 **`20px`**；次级块与内容查看器为 **`10px`**；行内代码与复选框为 **`5px`**；胶囊原地展开为面板时，圆角锁死为**收起高度的一半**以维持同心感。身份形状：头像统一 **`8%` 圆角方形**（代表「人」），淡底图标底座、单选框与纯图标钮统一 **`50%` 圆形**（代表「符号/动作」）。
5. **两档节奏与同壳生长（动效长在组件上）**
   所有状态切换都配有连续过渡，且严格收束为两条线：**形变档 `720ms`**（起步极快、末段舒缓）管一切几何运动，**反馈档 `240ms`**（利落平稳）管一切颜色、光晕与透明变化。悬停、聚焦与按下**严格零 `scale()`、零 `translateY()`**；展开菜单与面板必须与触发器**同壳、同源、对位**原地长出，不凭空弹出第二个割裂浮层。

> **文案口径**：文案只服务使用（功能名、操作提示、状态反馈），不主动添加抒情或凑气氛的装饰性副标题（首页「探索」页副标题「选择你想要前往的区域」为平衡大舞台留白的明确特例）。

## 3. 基础视觉系统

### 3.1 颜色与主题

主题通过 `<html data-theme="light|dark">` 切换并同步设置 `color-scheme`。深色不是浅色的简单反相，而是保持三阶明度关系重排；历史 `--fd-*` 平行别名已全面清退。

| 层级 / 角色 | 令牌 | 浅色 | 深色 | 职责 |
| --- | --- | --- | --- | --- |
| 页面底（L0） | `--color-background-page` | `#F8FAFC` | `#131517` | **仅作整页纸底**，不再回借给卡片内字段或下拉外壳 |
| 卡片底（L1） | `--color-background-card` | `#FFFFFF` | `#181A1D` | 顶栏、页脚、主卡片、展开外壳、贴边浮层、弹窗 |
| 卡内底（L2） | `--color-background-content` | `#F3F5F8` | `#1E2227` | 一切卡内嵌件唯一实色灰：输入框、搜索框、收起态下拉外壳、滑块轨道、二级评论、代码块、引用块、主评论面板、灰底标签（`--color-background-subtle` 收编为同档别名） |
| 自适应半透层 | `--color-surface-tint` / `--color-control-idle` | `color-mix(in srgb, var(--color-text-primary) 6% / 10%, transparent)` | 同公式自动反相提亮 | 跨父底色兜底：`6%` 用于深层回复框、行内 `<code>`、表格/列表行悬停；`10%` 用于样式 2 单复选空闲底 |
| 高亮 / 未读卡 | `--color-background-highlight` / `-card-unread` | `#EEF2FF` / `color-mix(L1 94%, brand 6%)` | `#1A2040` / `color-mix(L1 91%, brand 9%)` | 选中高亮区 / 通知未读卡（废除泛黄 `#FFFDF0`，深浅 1:1 同构微染品牌蓝） |
| 主文字 / 辅文字 | `--color-text-primary` / `-secondary` | `#0F172A` / `#64748B` | `#F1F5F9` / `#94A3B8` | 标题正文 / 元信息、占位符、次级按钮 |
| 浅灰分隔 | `--color-border` / `--color-text-tertiary` | `#E2E8F0` / `#DDE4EE` | `#334155` / `#2B3036` | 内容表格线、导航竖线、禁用轨道与灰态底（**严禁将 `--color-text-tertiary` 用作可读文字 `color`**） |

**色相分工**（每组均为「主色 + 10%–16% 淡底」成对定义）：

| 分组 | 令牌 | 浅色主色 | 深色主色 | 唯一职责 |
| --- | --- | --- | --- | --- |
| 品牌蓝 | `--color-brand-primary / -secondary` | `#2563EB` | `#23A5FF` | 全站主行动、聚焦、选中、鱼干与投喂 |
| 警示红 | `--color-warning-primary / -secondary` | `#EA3B3B` | `#FF3535` | 危险/删除操作、错误提示、点赞状态、跌 |
| 成功绿 | `--color-success-primary / -secondary` | `#10B981` | `#10B981` | 成功提示、评论统计、签到徽点、涨 |
| 收藏黄 | `--color-star-primary / -secondary` | `#F1C40F` | `#FFD93D` | 仅用于收藏星标语义（含收藏夹与每日一言私密收藏；禁止用于文档行内代码等非收藏装饰） |
| 分类强调色 | `--color-accent-{blue,amber,cyan,violet}` + `-soft` | `#3B82F6` / `#F59E0B` / `#06B6D4` / `#8B5CF6` | `#60A5FA` / `#FBBF24` / `#22D3EE` / `#A78BFA` | 区分并列项（首页四张功能卡、对外可见性标、警告提示条琥珀），不承载褒贬 |

**全局微状态卫生**：覆写 `input:-webkit-autofill`（压回 L2 底色与主文字色）；全局 `::selection` 使用 `20%` 品牌蓝半透底；表单控件与按钮 `:disabled` 统一 `opacity: 0.45; cursor: not-allowed;`。

### 3.2 字体与排版

站点自托管 `.woff2` 字体（`public/static/fonts/`），不引入重量中文字体包，`--font-body` 显式补齐跨平台系统中文无衬线回退栈（优先 `Noto Sans SC / Noto Sans`，再回退微软雅黑）：

| 角色 | 令牌 | 字体 | 用途 |
| --- | --- | --- | --- |
| 界面与正文 | `--font-body` | `'Kumbh Sans', 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Noto Sans', 'Microsoft YaHei UI', 'Microsoft YaHei', 'Segoe UI', sans-serif` | 全局默认；`button/input/select/textarea` 显式继承 |
| 品牌英文 | `--font-brand` | `Outfit` | 顶栏品牌英文标准字 `Raricy` |
| 代码 | `--font-mono` | `JetBrains Mono` | 行内代码、代码块与代码编辑器 |
| 数据数字 | `--font-numeric` | `Raricy Numeric` | 裁剪自 JetBrains Mono 的等宽数字子集（`0` 取无斜杠 `O` 轮廓，`ascent-override: 96% / descent-override: 25%` 对齐正文与中文基线），配合 `tabular-nums`，只用于 `.numeric`、`<time>` 与数字输入 |

**字重与 8 级字阶**：
- **四档整数字重**：全站严格收束为 `400`（正文/输入/说明）、`500`（轻元信息/标签/导航）、`600`（按钮/卡片标题/H2-H3/弹窗标题/选中态）、`700`（页 H1/品牌名/关键数字/`<strong>`），弃用 `bold / normal / 650`；仅首页主舞台与 404/500 纯数字错误码保留 `800` 舞台特例。
- **8 级标准字阶**：Display（首页 `clamp(4.5rem, 7.5vw, 6.75rem)` / 功能大 Hero `3.2rem`）→ H1（`1.75rem`，窄屏 `1.5rem`；文章标题 `clamp(1.75rem, 3.4vw, 2.625rem)` / `700`）→ H2（`1.3rem`，窄屏 `1.15rem`）→ H3（`1.05rem`）→ 长文阅读（`1.15rem`，窄屏 `1.1rem`）→ 常规正文与控件（`0.95rem / 0.9rem`；触屏可编辑输入固定 `1rem` 防 iOS 缩放）→ 辅助信息（`0.85rem / 0.8rem`）→ Micro 下限（`0.75rem`，全站仅顶栏多位数通知角标允许 `0.65rem` 特例）。

### 3.3 圆角与形状

全站核心几何严格收束为 **5 档令牌 + 同壳半高 + 两类身份形状**：

| 形态 | 取值 | 对应语义与落点 |
| --- | --- | --- |
| **胶囊** | `$radius-max` (`999px`) | 一切固定单行可操作物、单行列表/选择行、行内代码与标记：按钮、单行输入与只读单行框、搜索框、导航切页、单行榜单/选人/菜单项、单行附件条、轻胶囊链接、行内 `<code>`、滑块与开关轨道、统计/栏目/工具/读数胶囊、Toast、进度条、滚动条 |
| **主卡片** | `$radius-card` (`30px`) | 全站桌面端主卡片与容器（含通用 `.card`、博客卡、通知卡、投票/收藏/剪贴板/鱼干/工具/管理面板、弹窗卡片；首页四卡 `36px` 为舞台特例；`≤768px` 统一降为 `20px`） |
| **内层 / 多行 / 浮层 / 限幅胶囊** | `$radius-field` (`20px`) | 多行输入（`textarea` / `RichComposer`）、正文代码块（与右上角 `28px` 复制圆钮 + `6px` 边距 `14+6=20px` 同心契合）、楼中楼子评论卡、贴边浮层/弹出菜单、移动端主卡；以及默认单行但窄屏可能折行的条目（投票选项、勾选行、开发者工具行、Reactive MD 徽标/图例——单行高度下几何等价于胶囊，折行时自动封顶不畸变） |
| **同壳展开** | 收起高度的一半 | 展开后锁死该曲率不退回椭圆：顶栏用户菜单 `24px`（高 `48px`）、栏目/通用下拉 `21px`（高 `42px`）、文章操作胶囊 `24px`（高 `48px`） |
| **次级与内联** | `$radius-large` (`10px`) / `$radius-small` (`5px`) | 多行提示条、两行列表项（标题+摘要/副标题）、引用卡、评论内联图、3 个图片/内容查看器（`10px`）；`<kbd>` 键盘按键、样式 2 复选框（`5px`） |
| **身份形状** | `8%` 方形 / `50%` 圆形 | `8%` **仅用于头像**；`50%` **仅用于淡底图标底座、样式 2 单选框与所有纯图标按钮**（含顶栏汉堡 `.site-navbar-toggler`、关闭钮、折叠箭头钮、富文本工具条钮），同页永不混淆 |

### 3.4 头像与图标

- **头像（`Avatar.tsx` / `components/_avatar.scss`）**：全站统一 **`border-radius: 8%`** 圆角方形，组件自身不写死宽高，由场景按比例指定：`20px`（博客列表）、`28px`（楼中楼子评论）、`32px`（顶栏与文章页眉）、`38px`（根评论）、`44px → 48px`（个人侧栏收起→展开）、`120px`（个人主页）。头像框贴图以绝对定位 `<img>`（`object-fit: contain`）叠放，由 `overflow: hidden` 精确裁切在 `8%` 圆角内。
- **图标（`components/_icons.scss`）**：站内专属 SVG 使用 `.icon` + `mask-image` + `currentColor`（参与缩放动画时用整数 `px` 防栅格变形）；通用界面图标采用 `lucide-react` 内联 SVG（全站统一线宽 `strokeWidth={1.75}`，`≤14px` 微标允许 `2`，按钮图文间距 `6–8px`）。同一视觉组内保持同一图标风格（首页四张功能卡统一使用实心面性图标）。

### 3.5 光晕、遮罩与层级

| 光晕令牌 | 浅色 | 深色 | 职责 |
| --- | --- | --- | --- |
| `--shadow-card-brand`（抬起） | `0 2px 25px rgba(37,99,235,.15)` | `0 2px 20px rgba(35,165,255,.1)` | 固定顶栏、页脚、吸顶态工具条（常态 0 投影）、展开中的同壳面板、贴边浮层菜单、整卡可点的悬停态 |
| `--shadow-focus-brand`（聚焦） | `0 0 25px rgba(37,99,235,.28)` | `0 0 20px rgba(35,165,255,.32)` | 偏移为 0；单行/多行字段、搜索框、富文本面板、收起态下拉外壳键盘聚焦（`:focus-visible`）反馈 |
| `--shadow-glow-brand`（点亮） | `0 2px 14px rgba(37,99,235,.35)` | `0 2px 14px rgba(35,165,255,.38)` | 小型圆钮/样式 2 单复选/滑杆拇指/未读蓝点开启态发光 |

- **两个刻意无阴影的浮层**：模态弹窗（遮罩与卡片底色已明确层级）、右上角 Toast（`78%` 卡片底混 `16%` 状态色 + `backdrop-filter: blur(14px)`）。
- **遮罩两档**：`$scrim-modal` (`rgba(0,0,0,0.5)`) 用于弹窗、移动端顶栏与窄屏抽屉/侧栏；`$scrim-viewer` (`rgba(0,0,0,0.8)`) 用于图片与图床查看器。禁止裸写 `rgba(0,0,0,0.45/0.5/0.55)`。
- **浮层两层阶梯**：页内局部层 `$z-sticky: 40`（吸顶筛选条）、`$z-drawer: 80`（窄屏侧栏/抽屉/管理端 dock）；全局浮层 `$z-header: 1030`（移动蒙版 `1029`）、`$z-modal: 1050`、`$z-viewer: 1060`、`$z-alert: 1100`。

## 4. 布局、框架与响应式

### 4.1 容器、页边距与断点

- **对齐阶梯（`site-width-ladder`）**：`<992px` 全幅、`≥992px` 最大 `960px`、`≥1200px` 最大 `1140px`，统一左右页边距 `16px`（`$space-4`）。顶栏 `.site-container`、正文 `.container`、页脚 `.site-footer-container` 共用此阶梯，保证纵向左缘严丝合缝。
- **阅读与单列行宽**：博客详情页外层 `.blog-detail` 上限 `940px`（阅读卡 `900px`）；通知中心与同源单列列表对齐博客主栏 `840px`；窄单列表单（登录/OAuth/投票创建）上限 `600–720px`。
- **间距与断点**：间距按 `4px` 倍数递增（`$space-1..8`：`4 / 8 / 12 / 16 / 20 / 24 / 32px`）；全站统一 4 档断点（`576 / 768 / 992 / 1200px`）+ 顶栏专属 `808px`（`809–899px` 为用户胶囊紧凑档）。

### 4.2 顶栏、页脚与滚动体验

- **固定顶栏与安全区**：`viewport-fit=cover` 配合 `--navbar-height: calc(62px + var(--safe-top))`，`body` 以 `padding-top: var(--navbar-height)` 与 `100dvh` 成对适配移动端动态地址栏。桌面端左品牌（图标 + `6px` 距 `Outfit` 英文 + `0.5em` 距中文）→ 竖线 → 胶囊导航 → 右侧双层同心反相圆主题钮、通知/签到与同壳用户菜单；`≤808px` 圆形 `50%` 汉堡钮变形为 `×`，菜单 `0fr → 1fr` 同壳展开，紧邻兄弟蒙版 `.site-navbar-scrim` 压暗页面但不暗顶栏。**首页首屏未进入「探索」界面时**顶栏切换为半透明毛玻璃融天态（无阴影），下滑进入「探索」界面后平滑恢复实体卡片底色与抬起光。
- **页脚与移动抽屉**：页脚为卡片底色 + `--shadow-card-brand`，底部让出 `--safe-bottom`，`≥769px` 两栏基线对齐，移动端字号不低于 `0.75rem` 且社交图标补足 `44×44px` 隐形热区。全站移动端抽屉与蒙版统一 `720ms` 滑入滑出与安全区留白；明确不增设悬浮回顶按钮。
- **自绘与共享滚动条（`layout/_scrollbar.scss`、`Scrollbars.tsx` & `SmoothWheelScroll.tsx`）**：精确指针桌面端隐藏原生滚动条并自绘半透明胶囊滑块（页面 `10px → hover 20px`，局部 `6px → hover 12px`；自动跳过 `[inert]` 子树与 `scrollbar-width: none` 容器，每次同步先归零旧滑块高度防内容缩容死锁）；整页与标注 `[data-smooth-scroll]` 的局部滚动容器共享帧率无关指数阻尼滚轮平滑（触控板、嵌套代码块与减动效自动放行）；另有共享滚动条 mixin `custom-scrollbar` 供轻量局部容器使用；非精确指针设备保留原生。
- **窄屏触屏吸附（`base/_scroll-snap.scss` & `HomeStage.tsx`）**：对外列表（`/explore`）在窄屏粗指针且允许动效时启用 `scroll-snap-type: y mandatory` + `scroll-snap-stop: always`；首页在常规竖屏窄屏下由 `HomeStage` 接管触屏分段切换。

## 5. 标准控件样式

所有标准控件都直接落地自「三阶同色梯度 + 同心胶囊几何 + 两档同壳动效」的统一语言。

### 5.1 按钮、单复选与状态开关

全站按钮 **100% 无边框**、严格零 `scale()` / `translateY()`，统一复用 `abstracts/_mixins.scss` 配方：

| 档位 | 空闲 | 悬停 | 按下 | 典型落点 |
| --- | --- | --- | --- | --- |
| **终结主 CTA**（`btn-primary-solid`） | 品牌实底 + 白字 | 微亮/深 + `--shadow-glow-brand` | 压暗 | 每表单/弹窗至多 1 枚：发布、保存、提交、登录、确认 |
| **终结危险 CTA**（`btn-danger-solid`） | 警示红实底 + 白字 | 微亮/深 + 柔红光 | 压暗 | 仅限危险确认弹窗唯一终结确认按钮（每弹窗至多 1 枚） |
| **行内轻主要**（`btn-primary`） | 品牌淡底 + 品牌粗字 | 品牌实底 + 白字 | `brightness(0.5)` | 创建、搜索框内嵌搜索、添加项、卡片轻主操作 |
| **次级操作**（`btn-secondary`） | 透明底 + 辅助灰字 | 品牌淡底 + 品牌字 | 品牌实底 + 白字 | 下拉项、评论操作、取消、关闭圆钮、代码块复制钮 |
| **切页 / 选项**（`btn-tab`） | 同次级；`.is-active` 常驻品牌淡底 + 品牌字 | 当前项保持淡底 | 保持淡底，不闪实底 | 顶栏导航、个人范围、下拉选项、分页页码、浮层菜单项 |

- **三色状态互动钮**（文章点赞红 / 投喂蓝 / 收藏黄）：复用 `btn-secondary($pointer-hover-only: true)` 并局部替换品牌色变量——未激活透明灰，激活停手态常驻淡底彩字，激活后悬停/按下转实底白图标。
- **样式 2 单选框与复选框**：统一桌面 `20px` / 触屏 `24px`、无边框、`--color-control-idle`（`10%` 透明灰）空闲底 → 悬停 `--color-brand-secondary` → 按下 `--color-brand-primary` → 选中态品牌实底 + 居中白色 `✓` + `--shadow-glow-brand`；**唯一区别在于形状**——单选框 `border-radius: 50%`，复选框 `border-radius: 5px`（`$radius-small`）。
- **纯图标圆钮与触控热区**：一律 `50%` 圆形无边框，视觉维持 `28–36px` 精致尺寸同时通过 `@include m.hit-target-44` 用透明伪元素外扩命中区至 `≥44×44px`。
- **禁用态与提交定宽**：统一 `opacity: 0.45; cursor: not-allowed`；异步提交态使用 `currentColor` 细圆环并保持按钮定宽不挤动相邻控件。

### 5.2 输入框、搜索框、隐藏控件与富文本面板

- **统一表面（`field-surface`）**：无边框 + **`--color-background-content`（L2）** + 辅助字占位符；聚焦只亮 `--shadow-focus-brand`，绝不加边框。若处于 L2 嵌套区（如选人卡片内）需与背景拉出层级，则改用 L1 卡底。
- **圆角与防缩放**：单行一律 `999px` 胶囊，多行一律 `20px`（`textarea` / `RichComposer`）。触屏（`hover: none, pointer: coarse`）统一抬至 `1rem` 防 iOS 自动缩放。
- **内嵌按钮搜索框（`.search-field`）**：胶囊输入框右侧内嵌 `btn-primary` 搜索按钮（距边 `4px`）；输入非空时统一展示内嵌 `×` 清空圆钮（`.search-clear-icon` + 44px 隐形热区）。
- **隐藏表单控件补齐**：
  - **密码输入框（`PasswordInput`）**：全站密码输入统一内嵌无边框 `50%` 显隐眼切换圆钮（44px 触控热区）。
  - **文件选择条（`.filepick`）与拖放区（`MediaDropZone`）**：`.filepick` 走 L2 底色 + 44px 清空热区；`MediaDropZone` 补齐键盘可达（`role="button" tabIndex={0}` + `Enter/Space` + `:focus-visible`）与拖入淡蓝高亮。
  - **原生态折叠（`:where(details)`）与滑杆（`input[type="range"]`）**：统一隐藏原生黑三角，改用左侧旋转箭头（`90deg / 240ms`）与胶囊悬停；滑杆走无边框 L2 轨道 + 品牌蓝圆拇指与 `--shadow-glow-brand`。
- **多字段表单校验定位**：延续零边框、零错误 div 的纯 Toast 口径，由 `focusInvalidField` / `validateFormWithToast` 在校验失败时自动滚动聚焦首错字段并闪烁警示红光晕。
- **富文本输入面板（`RichComposer` / `.md-editor`）**：提供三种场景形态——默认 `20px` L2 面板 + 顶部幽灵工具条；评论区 `variant="comment"` 为 `30px` L1 主写作卡（就地回复 `20px` L2）+ 左右对称双 `44px` 同心底栏胶囊；讨论区 `variant="chat"` 为 `56px` 单行 L1 大胶囊输入坞（半高 `28px` ↔ 多行/附件 `20px` 顺滑过渡、`+` 旋 45° 工具浮层 + 表情直达 + 三阶梯度发送钮，发送中定宽细环）。待发引用博客与发出态共用同款 `20px` 嵌入式卡片。

### 5.3 卡片、表格、统计胶囊与标签

- **无边内容卡**：`--color-background-card` + `30px` 圆角（`≤768px` 降为 `20px`），常态无边框无阴影。仅整卡可点时桌面悬停亮 `--shadow-card-brand`，移动端通过 `@include m.clickable-card-cue` 补充触屏专属轻箭头信号。
- **三色统计胶囊与属性标签**：一律 `999px` 无边框胶囊（淘汰描边方框 `.tag` / `.devtool-badge`），统计胶囊用淡底 + 同色粗体 `.numeric` 数字与图标。
- **表格（`components/_table.scss`）**：行悬停使用 `6%` `--color-surface-tint`，数值列右对齐并开启 `tabular-nums`；`.table-responsive` 在可横滑边缘叠加柔和底色渐隐。
- **分支成舱评论流**：根评论为 `30px` L1 主楼卡，每个一级回复及其追问各占独立 `30px` L2 分支舱（左缘对齐主楼文本左基线），舱内追问统一缩进一档封顶（对齐层主文本左基线）并全显单行引文溯源胶囊，零竖线、零斑马套娃与零内部滚动条。

### 5.4 同壳展开控件与贴边浮层

触发器与展开内容共享同一个圆角外壳（`expand-shell` + `expand-shell-hover` + `expand-panel`），作为全站**标准选择框与下拉菜单样式**（同时覆盖正文 Reactive MD 下拉与日期选择器）：收起态外壳在精确指针悬停时**零阴影**，改切**不透明 10% 品牌淡蓝底（`@include m.expand-shell-hover`，首页毛玻璃顶栏走 `--color-brand-secondary`）+ `--color-brand-primary` 品牌蓝字/箭头**（不闪实蓝，保持清晰胶囊轮廓，且收起动画期间不透出底下内容），仅键盘聚焦（`:focus-visible`）时亮 `--shadow-focus-brand`；展开时锁死半高圆角并平滑切换为 L1 卡底 + `--shadow-card-brand`，选项一律沿 `btn-tab` 口径（未选辅灰字，悬停/当前品牌淡底蓝字），面板按真实内容高度以 `grid-template-rows: 0fr → 1fr` 展开。这套机制覆盖全站五个核心场景：

1. **顶栏用户菜单**：高 `48px` / 圆角 `24px`，向下展开并错峰浮现菜单项。
2. **博客栏目下拉（`BlogCategorySelect`）**：高 `42px` / 圆角 `21px`，按内容宽度横向伸缩，支持二级子栏目嵌套展开。
3. **通用字段下拉（`ExpandSelect`）**：全站已清零原生 `<select>` 并统一迁移为 `ExpandSelect`（等宽 `42px / 21px`、空间不足自动向上 `.is-up`、完整键盘导航、`data-value` 与 `ariaDescribedBy` 支持）。
4. **博客详情管理胶囊（`BlogManageMenu`）**：高 `48px` / 圆角 `24px`，齿轮旋转 `-180°` 并以 `grid-template-columns: 48px 0fr → 1fr` 在底栏内原地向右同壳展开，全程保持 L2 底色与零阴影，不浮起。
5. **窄屏个人悬浮球（`BlogPersonalSidebar`）**：右下角 `129×70` 胶囊原地向左上线性展开成 `280px` 面板，同壳同源对位变形。

**贴边浮层菜单**（表情面板、提及补全、编辑器弹层）：统一 `$radius-field (20px)` + L1 卡底 + `--shadow-card-brand` + 零分割线 + `btn-tab` 胶囊选项 + `Esc`/外部点击关闭。

### 5.5 胶囊滑块（`Segmented`）

仅用于**固定互斥视图切换**（如「发布时间 / 更新时间」「全部 / 未读」）。L2 胶囊轨道 + 等宽按钮（`flex: 1 1 0`）+ 品牌淡底滑块按 `--seg-i / --seg-n` 平移 `720ms`；选中项品牌蓝字，桌面端悬停未选项柔和转主墨色（`--color-text-primary`），触屏端保持辅灰不黏连、绝不双高亮。

### 5.6 分页、弹窗、反馈、空态与加载

- **分页（`SitePager` / `AdminPager` + `PagerShell`）**：与顶部筛选条同级的高一级控制器，采用 L1 卡片底大胶囊底座（窄屏 `26px`，常态 0 阴影）；`±2` 窗口页码走 `btn-tab` 与 `tabular-nums` 等宽数字、首末页保留禁用态 `<` / `>` 防跳动、居中 `<MoreHorizontal />` 省略图标、触屏统一 `44px` 隐形命中区；跳页采用与 `.search-field` 同源的 `36px`（触屏 `40px`）L2 复合胶囊（左侧 `输入页码` 纯数字输入 + 右侧 `30×30px` 同心正圆 `btn-primary` 向右小箭头钮 `ChevronRight`，聚焦光晕挂 `:focus-within`）；翻页期间选页栏原地稳停且 0ms 乐观高亮目标页码（支持中途打断重选），仅正文卡片区无错峰水平移出淡出（零高斯模糊）→ 超 `95ms` 衔接纯净舞台 `RaricyLoader` → 首帧绘制前静默归顶（长列表同步让在屏选页栏向下平滑滑出屏幕底沿，短列表原地不动）并按实测透明度原位 0px 淡出 → 新页正文无错峰同向水平滑入淡入（同页筛选/搜索/排序仍保留原地高斯虚化）。
- **统一弹窗（`Modal.tsx` & `ConfirmModal.tsx`）**：全站统一具备完整 `720ms` 升起 + `720ms` 落回、遮罩 `240ms` 淡入淡出、关闭瞬间释放指针、Escape 栈管理、焦点自动定位与归还的弹窗外壳（移动端卡片圆角降为 `20px`）。通过 `confirmDialog()` / `ConfirmDialogHost` 全面替代原生 `confirm()` / `alert()`（常规配 `primary-solid`，高危删除配 `danger-solid`）。
- **Toast、就地复制与桌面 Tooltip**：
  - Toast：右上角 `≤360px` 长胶囊（多行退让为 `20px`），`78%` 卡底混 `16%` 状态色 + `blur(14px)`，无阴影无边框；移动端避让固定顶栏，关闭钮 `44×44px` 隐形热区，悬停暂停倒计时，同屏上限 `3` 条。
  - **就地复制（`CopyButton` / `ProseCodeCopy`）**：全站复制操作在触发钮就地切换 `Copy → ✓`（`1.5s` 自动复位），不再刷全局 Toast。
  - **桌面胶囊 Tooltip**：精确指针端支持 `[data-tooltip]` 无边框柔和发光胶囊提示，触屏端不触发。
- **提示条（`.alert`）与进度条（`.progress`）**：`.alert` 为无边框 `10px` 淡底 + 左侧 `lucide-react` 图标，四态齐备（info / success / warning / danger）；`.progress` 为 L2 轨道上的无条纹纯净胶囊进度条。
- **空状态（`EmptyState.tsx`）**：提供 `page`（50% 淡底图标底座 + 功能说明 + 可选 CTA）与 `compact`（卡内轻量居中）两档。
- **严格作用域加载与全站出入场动效（`RouteProgress.tsx` / `PageStage.tsx` / `SubShellPendingRegion.tsx` / `InlinePendingRegion.tsx` / `useOpticalCenter.ts` / `ModalOverlay.tsx` / `ButtonSpinner.tsx` / `RaricyLoader.tsx` / `error.tsx`）**：全站**不做骨架屏**，不设会提前清空旧页面的分段 `loading.tsx`，且**禁止在加载动画背后套无关空卡片**；按「只动变化区域、不越界波及外壳」严格划分四级边界——跨顶层页跳转（`global`）触发顶沿 `2.5px` 进度条与顶栏下全视口毛玻璃 `RaricyLoader`（浅色 `64% + blur(12px)` / 深色 `54% + blur(14px)`，`300ms` 淡入、`280ms` 淡出）；共享子壳内切页（`subshell`，如 `/admin/*` ↔ `/audit`、`/quotes/*`）与同路径列表筛选/排序/搜索/翻页（`inline`）统一对内容本体施加无切边原生高斯虚化（浅色 `blur(8px) + opacity: 0.48` / 深色 `blur(10px) + opacity: 0.42`），绝不盖生硬矩形毛玻璃补丁，且全站各级加载动画均精准落于加载可见区的 `45%` 心理学视觉中心；行内按钮统一 `ButtonSpinner` 单色细环；条件挂载型弹窗（`.modal-overlay`）、图片灯箱与表情面板补齐对称退场。

## 6. 交互状态与动效

### 6.1 状态表达与无障碍

- **焦点可见**：字段用 `--shadow-focus-brand`；按钮/链接键盘聚焦统一 `:focus-visible` `2px` 轮廓，避免鼠标点击残留焦点框。
- **隐藏态隔离**：折叠与非当前幕的面板同步挂 `inert`，键盘焦点不掉入不可见区域。
- **触控底线**：移动端主要操作区与纯图标关闭/操作钮命中区不小于 `44×44px`（必要时用 `hit-target-44` 伪元素外扩）。
- **多通道表达**：任何状态不只靠颜色传达，同时配合图标、文字、数字或 ARIA 状态。

### 6.2 动效节奏、主题切换与减动效

全站只有两条时间线，SCSS 与 TS 双端对齐：

| 档位 | 时长 | 曲线 | 符号 | 用途 |
| --- | --- | --- | --- | --- |
| **形变档** | `720ms` | `cubic-bezier(0.16, 1, 0.3, 1)` | `$motion-duration` / `$motion-easing` / `MOTION_MS` | 展开收起、宽高伸缩、位移、滑块、旋转、弹窗双向升降、叠层扇形展开、滚动条加宽 |
| **反馈档** | `240ms` | `ease-out` | `$feedback-duration` / `$feedback-easing` / `FEEDBACK_MS` | 颜色、底色、光晕、透明度、遮罩显隐 |

- **全局规则**：`base/_reset.scss` 仅对 `*` 过渡 `color` 与 `background-color`（`240ms`）；全站零 `transition: all` 与 `max-height` 猜高度；所有动效可随时打断。
- **招牌深浅色切换（`base.js`）**：站内内容页基于 View Transitions 实现从主题按钮中心扩散的**多波追击大雾化**（`1450ms` 轻缓入柔长缓出曲线 `cubic-bezier(0.28, 0.08, 0.22, 1)`、`48px` 起手柔晕、`560px` C1 平滑羽化雾宽，连点持续放新波追击不倒流；配合 `.theme-instant-swap` 零跳闪、手型光标锁定与防双击选字）；**首页 `/` 不拍冻结截屏**，直接走 `@property` 天空渐变与山景 SVG `1100ms` 全屏柔和色变 + 100% 活态日落月升（连点逆时针单向续转零重影）；全站共享同频**无缝双层同心反相圆图标**（内外反向旋流，零 `scale()`）；`TurnstileWidget` 实时跟随 `data-theme` 同步切换主题。
- **减少动态效果**：`prefers-reduced-motion: reduce` 下所有过渡、`_reset.scss` 全局换色、顶栏呼吸点、Logo 加载动画与主题切换扩散均自动停用，终态与功能保持完整。

## 7. 基准页面与正文范式

### 7.1 首页（`/`）

> `src/app/page.tsx` · `HomeStage.tsx` · `HeroLandscape.tsx` · `styles-scss/pages/_home.scss`

以**双幕镜头推进**将品牌叙事与入口导航融于一幅全屏矢量山景：
- **舞台与山景**：`100svh + 65vh` 滚动行程驱动吸顶全屏舞台（窄屏 `100lvh` 防地址栏跳动）。6 层原创 SVG 山景基于站点令牌 `color-mix()` 混色并随指针/滚动分层视差；推进至第二幕时围绕主峰消逝点 `(1330, 350)` 按对数比例 `(1 + depth × 1.7)^push` 分层拉近并锁定主峰居中；切换主题时日月绕山脊下圆心逆时针续转 `180°`。
- **第一幕 → 第二幕与底栏叠入**：未进入第二幕前顶栏保持半透明毛玻璃融天态（无投影），下滑进入「探索」界面或点击探索后切回实体卡片底色与抬起光。左栏 `510px` 展示品牌眉标、超大标题、标语、简介与同 Toast 配方毛玻璃主按钮「开始探索」；进入第二幕后山景覆盖柔雾蒙层，四张分类色功能卡（桌面 `36px` 四列并排、移动端 `30px` 横向条形卡，全系实心面性图标）错峰升起；继续下滑时页脚从底端叠入。

### 7.2 博客主页（`/blog`）

> `src/app/blog/page.tsx` · `BlogFilters.tsx` · `BlogCategorySelect.tsx` · `BlogSort.tsx` · `BlogPersonalSidebar.tsx` · `styles-scss/pages/blog/_directory.scss` & `_menu.scss`

列表与筛选交互的核心样本：
- **双栏骨架**：满幅白底 Hero 下，左侧 `280px` 吸顶个人侧栏 + `30px` 间距 + 右列内容区。
- **吸顶胶囊筛选条**：L1 白底大胶囊内控件统一 `42px` 高（内嵌搜索框 + 同壳伸展栏目下拉 + 2 选 1 排序滑块），常态 0 投影；全站吸顶横栏（博客/探索筛选条、通知工具条、管理端工具条与移动导航条、个人主页编辑栏）统一复用 `@mixin sticky-bar-mask` 常驻像素锚点渐隐蒙版，快速下滑 0ms 零露底且静止时不压首卡；`≤992px` 收为两行，个人侧栏收拢为右下角 `129×70` 悬浮胶囊并同壳向左上展开。
- **文章卡片与加载态**：`30px`（窄屏 `20px`）无边白卡整卡可点，卡片右下时间戳与详情页常态统一（智能相对发布时间 + 6% 浅灰编辑微胶囊，纯服务端零 JS），加载态使用 `RaricyLoader` 与 `.stagger-enter` 平滑衔接。

### 7.3 博客详情页（`/blog/[id]`）

> `src/app/blog/[id]/page.tsx` · `FeedButton.tsx` · `BlogReactions.tsx` · `BlogManageMenu.tsx` · `FavoriteButton.tsx` · `CommentSection.tsx` · `styles-scss/pages/blog/_blog.scss` & `_comments.scss` & `_reactive-md.scss`

长文阅读、底部聚合互动与嵌套评论的标准样本：
- **阅读卡与进度条**：视口顶端 `3px` 品牌蓝阅读进度条；`900px` 阅读卡片内为居中大标题、`32px` 头像作者链与 `<details>` 可展开时间戳浮卡，正文映射 ReactiveMD 主题至站点令牌。
- **底部 `48px` 等高操作条**：居中单行排列 `48px` 圆形返回主按钮 + `48px` L2 互动胶囊（红赞/蓝投喂/黄收藏三颗状态钮）+ `48px` 横向同壳展开的管理齿轮胶囊。
- **分支成舱评论区**：抬头左侧为极简「评论」+ 柔和计数微胶囊、右侧配原生 `.segmented`「最新 / 最热」排序；主写作卡为 `30px` L1 纸面 + 双 `44px` 同心底栏胶囊（左 5 工具圆钮 / 右样式 2 `5px` 匿名复选框 + `primary-solid` 提交）；评论采用「L1 主楼卡 → 独立 L2 分支舱（`30px`，内距 `10px` 配 `20px` 同心高亮）→ 舱内封顶追问 + 全显 `999px` 单行引文溯源胶囊」；每条评论操作栏复用文章底栏同源 `38px` 胶囊底座（`30px` 同心红赞伸缩 / 气泡回复 / 琥珀置顶 / 删除圆钮），支持作者置顶多条根评论（置顶组在前且组内按当前所选排序）。

### 7.4 通知中心与同源单列列表（`/notifications`）

> `src/app/notifications/page.tsx` · `NotificationsClient.tsx` · `styles-scss/pages/_notifications.scss`

- **840px 博客对齐骨架**：左对齐简洁 `PageHeader`；无背景吸顶壳 `.notifications-toolbar-wrap` 隔离顶部页面底色渐隐蒙版，内嵌 L1 白底大胶囊筛选工具条（`.segmented` + 静默批量操作），常态 0 投影。
- **独立卡流与 0 阴影 3 层纸面叠层**：`30px / 20px` 独立卡流，未读卡走 1:1 深浅同构的 `--color-background-card-unread` + 发光蓝点，已读卡走标准 L1；2×2 空间分区中「标为已读」动作原地淡隐保 `0px` 位移零误触；支持已读自动叠层与手动堆叠某天，三层叠纸严守常态 0 阴影（纯靠 L1 → L2 → 微深纸色分层，仅悬停顶卡亮 `--shadow-card-brand`），持久 DOM 驱动双向可打断 `720ms` 错峰扇形展开/收回与 `0fr` 整天折叠，遵循 `6 < 8 < 12 < 24 < 40px` 格式塔接近律阶梯。

### 7.5 讨论区（`/chat` & `/chat/saved`）

> `src/app/chat/ChatApp.tsx` · `ChatSidebar.tsx` · `ChatMessageList.tsx` · `ChatMessageItem.tsx` · `RichComposer.tsx` · `styles-scss/pages/_chat.scss`

实时双栏工作台的基准样本：
- **双栏几何对齐**：居中 `1140px` 与顶栏 `0px` 齐平；左侧 `288px`（折叠 `72px`）L1 `30px` 会话岛与右侧主区顶栏、底部 `variant="chat"` 输入坞统一 `56px` 等高（`0.0px` 齐平），顶底采用 `z-index: -1` 渐隐蒙版零投影硬切边；手机 `≤992px` 侧栏退为带 `$scrim-modal` 的抽屉。
- **左侧会话岛**：顶部 L2 搜索胶囊（`Ctrl/Cmd+K`）+ 品牌淡蓝 `+` 发起私聊圆钮；次行标准 `.segmented`「全部 / 未读」+「全部标为已读」双勾圆钮；`20px` 同心会话条配轻毛玻璃未读数字角标、后置 `18px` 置顶琥珀/静音灰微胶囊、中文短时间（悬停原位交叉淡显为顶行 `⋯` 按钮，释放预览胶囊 100% 宽度）与 `22px` 整行预览胶囊（支持置顶私聊与 WAAPI `720ms` FLIP 滑移重排）。
- **单轨中轴时间与简洁消息流**：撤除头像旁常驻时间戳，仅在首条、跨日或间隔 `> 5` 分钟时于中轴插一颗轻胶囊（`今天 HH:mm` / `HH:mm` / `昨天 HH:mm` / `M月D日 HH:mm`）；同人连续消息仅在换人或中间隔了任意中轴胶囊（时间 / 拍一拍 / 新消息）时重新发起头像；私聊双方与大区自己右侧消息均省略昵称，桌面悬停气泡时于 `.chat-msg__own-blocks` 外侧柔显 `HH:mm`（与私聊「已读 / 未读」同轨零位移）。
- **两档动效与滚动物理**：全页严守 `720ms / 240ms` 两档标准曲线，频道切换走底向顶 24 条波浪入场、新消息发收采用闭式临界阻尼弹簧平滑滚底、三类弹出菜单按鼠标/触发角精准展开收回、`[data-smooth-scroll]` 接入局部滚轮阻尼。

### 7.6 正文三套排版统一

`_blog.scss`、`_doc-prose.scss` 与 `_markdown-body.scss` 遵循一致阅读细节：主容器 `30px / 20px`；代码块统一 `20px` 圆角（`$radius-field`）+ L2 底色 + 右上角透明无补丁 `28px` `ProseCodeCopy` 复制圆钮（同心契合 `14+6=20px`，就地 `Copy → ✓`）；行内 `<code>` 为 `$radius-max (999px)` 胶囊 + `6%` `--color-surface-tint` + `2px 10px` 充裕内距（不含星色）；行内用户名片（`a.rich-user-ref`）为 `999px` 胶囊内嵌 `1.12em` 8% 方头像（悬停切品牌淡蓝+蓝字）；评论内联图片无框 `10px`；标题 `h1–h6` 设 `scroll-margin-top: 96px` 避让固定顶栏；全站正文与元信息链接统一采用无下划线轻胶囊（`@mixin inline-link`：常态品牌蓝、悬停品牌淡蓝胶囊、按下实蓝白字，整数 `2px 10px` 内距防纵向错位，彻底取消下划线与上游模拟底线）。

## 8. 样式入口与复用约定

### 8.1 核心文件索引

| 关注点 | 源码入口 |
| --- | --- |
| 根布局、防闪烁主题与雾波切换脚本 | [src/app/layout.tsx](../src/app/layout.tsx)、`public/static/js/core/base.js` |
| SCSS 总入口（控制 `@use` 顺序） | `src/styles-scss/main.scss` |
| 主题令牌、字体、重置与安全区 | `src/styles-scss/base/_root.scss`、`_fonts.scss`、`_reset.scss` |
| 圆角、间距、动效、遮罩、层级与断点 | `src/styles-scss/abstracts/_variables.scss`、`_breakpoints.scss`、`src/lib/motion.ts` |
| 按钮配方、字段表面、同壳展开、热区、滚动条、模态与容器 | `src/styles-scss/abstracts/_mixins.scss` |
| 公共框架与标准控件样式 | `src/styles-scss/layout/` 与 `src/styles-scss/components/` |
| 公共交互原语组件 | `Modal.tsx`、`ModalOverlay.tsx`、`ConfirmModal.tsx`、`ExpandSelect.tsx`、`RaricyLoader.tsx`、`RouteProgress.tsx`、`PageStage.tsx`、`SubShellPendingRegion.tsx`、`InlinePendingRegion.tsx`、`useOpticalCenter.ts`、`ButtonSpinner.tsx`、`EmptyState.tsx`、`CopyButton.tsx`、`PasswordInput.tsx`、`ProseCodeCopy.tsx`、`error.tsx` |
| 核心页面样式 | `pages/_home.scss`、`pages/blog/`、`pages/_chat.scss`、`pages/_notifications.scss`、`pages/admin/`、`pages/_tool-*.scss` |

### 8.2 复用与样式边界

- **复用原语与 mixin 不抄写**：按钮配方、字段表面、同壳展开、44px 隐形热区、共享滚动条、模态外壳与容器阶梯统一 `@include` `abstracts/_mixins.scss`；确认弹窗、加载态、空态、下拉、密码框、就地复制直接复用既有原语组件。
- **变量先验存在**：CSS 变量拼错会静默失效，引用 `--color-*` / `--shadow-*` 前确认 `base/_root.scss` 已有定义。
- **作用域隔离**：页面覆写挂在本页语义类名下，不反向污染全局 `.search-input`、`.modal`、`.container`；调整 `main.scss` 引入顺序前先核对其顶部注释。
- **验证口径**：纯样式通过桌面与移动视口（`1440 / 768 / 390`）及浅色/深色/减少动态效果的实页目视验收，不新增样式扫描或快照测试。
