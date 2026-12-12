# Blog UI 页面创作设计

**作者可以改变一篇博客详情页里几乎所有看得见的东西。** 改一个导航词、给 Markdown 标题加框、把真实点赞数显示成负数、将整个评论区排成终端记录，都可以在文章开头写。读者随时能从右上角恢复聪明山原来的界面，接着读、接着玩。

本文是设计提案。语法、公开名称和阅读入口尚未上线。完整解谜作品见 `docs/plan/blogui/README.md` §2.3，多文件写法见 `docs/plan/blogui/tooling.md`。

**初版读法。** 按 `docs/plan/blogui/MVP.md` §2/§5 验收。先用 §1 完成四项局部修改，再用 §2 组合整页布局，按 §2.2 保住右上角的原文入口。多窗口、自定义组件体系与逐条重写评论模板留作后续能力。

| 想做什么 | 直接看 |
| --- | --- |
| 给现有页面改几处，原有功能全保留 | §1，复制一个页头 |
| 重写整页或单独重排真实评论区 | §2、§2.5 |
| 了解右上角控件和切换时的进度 | §2.2 |
| 查可修改的文案、数字与日期 | §2.3、§2.4 |
| 写 CSS，查 Markdown、RMD 和站点部件 | §3、§3.1 |

## 1. 从一段可选的文档头开始

把下面的文本交给原博客表单，标题仍在表单里填写。这个例子沿用详情页默认结构，只改四处。

```markdown
<blog-ui>
<style>
  [blogui="markdown"] h1 {
    border: 2px solid currentColor;
    padding: .6em;
  }
  [blogui="comments"] {
    background: #101b17;
    color: #baf4d5;
    font-family: monospace;
    padding: 1rem;
  }
  [blogui="comment"] {
    background: transparent;
    color: inherit;
    border: 0;
    border-inline-start: 2px solid #68cd97;
    border-radius: 0;
    padding-inline-start: 1rem;
  }
</style>
<texts>
  nav.story = "传说"
</texts>
<formatters>
  article.likes = "-${value}"
</formatters>
</blog-ui>

# 夜间记录

凌晨两点，西侧天线收到重复信号。

# 复核

值班员在记录纸上画了三个圆。
```

两个一级标题都有边框，表单填写的博客标题没有。顶栏显示「传说」，链接仍指向 `/story`。成员看到终端风格的评论和回复，点一次赞，作品读数从 `-42` 更新为 `-43`。切回原文，读数为 `43`，刚才的赞还在。访客不会因为样式表里写了评论或点赞就得到这些功能。

**四种能力相互独立。** 只想改一个词，保留 `blog-ui` 和 `texts` 就够了。不需要选择模板、列插件清单或重写整个顶栏。

| 作者手段 | 可控制的内容 | 保留的默认行为 |
| --- | --- | --- |
| 样式 `style` | 选择公开元素、RMD 部件和自有组件，调整颜色、排版、响应式布局、动画 | 数据来源、语义和控件状态 |
| 文案 `texts` | 导航、品牌、操作标题、提示、占位符、空态、自定义作品词条 | 真实链接、动作和用户写下的内容 |
| 数据呈现 `formatters` | 计数、日期、单位、称呼、条件表达式和自定义计算 | 原始类型、数值、权限与写入规则 |
| 结构 `replace / layout` | 覆盖局部模板或自行组织整页，组合站点部件和作者组件 | 正文运行时、站点业务与读者控制层 |

文档头的 `mode` 只决定**作者从哪种布局开始写**。读者始终只有作品和原文两种模式。

| 头部 | 起始布局与范围 |
| --- | --- |
| `<blog-ui>` | 无 `layout` 时从完整的站点详情页开始，允许修改导航到页脚。写了 `layout` 就从自定义整页开始 |
| `<blog-ui mode="article">` | 作者主动把改动限定在正文容器，其他部件沿用站点样式。写了 `layout` 时仅替换正文布局 |
| `<blog-ui mode="immersive">` | 使用整个作品视口。可以自行组织导航、题头、正文、评论与页脚，省略布局时以主文铺满视口 |
| 无声明 | 常规博客详情页。没有「查看原文」按钮，也不加载 BlogUI 运行时 |

可选的 `theme` 指定本篇 RMD 默认主题名，`version` 指定 BlogUI 语法主版本。省略时由宿主按文章保存时的兼容规则解释。页面声明不控制插件安装或授权。

### 1.1 由谁决定页面

| 读取场景 | 采用哪一份 BlogUI | 正文怎么办 |
| --- | --- | --- |
| 直达 A 的博客详情页或整页预览 | A 的根声明 | 主文和 A 的附件按 A 布局挂载 |
| A 引用具有独立页面声明的 B | 仍然是 A | 对 B 按引用权限读取后只挂载正文。B 的正文组件与自己的文档主题仍可工作 |
| 在新页面独立打开 B | 由 B 的宿主重新判权并采用 B 的声明 | B 的阅读历史与 A 分开 |
| 在同一页面并排比较 A 与 B | 页面宿主拥有导航，各预览视口可显式作为独立根 | 每个根的 CSS、导航、进度、弹层和事件互不越界 |
| 原文模式或只支持 RMD 的阅读器 | 跳过根声明 | 按正文自己的主题、组件和文档入口运行，不显示页头代码，不枚举附件 |
| 不支持本协议的普通 Markdown 阅读器 | 无兼容保证 | 作者可用本地工具导出去头的 RMD 源文，详见 `docs/plan/blogui/tooling.md` §3 |

例如档案 A 引入桌面 B，B 不会让 A 的顶栏消失。关闭 B 只移除 B 的内容实例，不必恢复 A 的导航。需要沉浸展示 B 时，宿主可让读者独立打开 B，或在由宿主明确隔离的预览窗口应用 B 的布局。

### 1.2 头部识别与渲染时机

1. 读取器记录原始坐标，跳过开头 BOM、空白和可选的 RMD 版本声明，在第一个内容位置识别独占一行的 `<blog-ui …>`。一个根最多一份声明，闭合标签独占一行。已有 RMD 版本声明保留给正文编译器。文档主题等正文前导语法放在 BlogUI 块之后。
2. 只在入口位置解析头部。按语法识别引号、注释、子块和原始代码区域，不能全文正则查找或直接截到第一个闭合串。围栏、引用、行内代码、CanvasKit 或 Cattca 字符串内的例子保持字面值。正文中未转义的第二个页面声明给出位置诊断。嵌套的独立文档只在自己的入口解析，不升级为父页声明。
3. 输出页面声明、正文输入和行列映射。实现可由宿主前置读取器承担，也可挂在 RMD 的文档级扩展点。它只产出声明数据，不创建正文控件、不直接操作 DOM。原文请求只需可靠识别边界，不求值页头或加载其资源。版本与授权策略由宿主选定。
4. 正文沿用统一 RMD 编译链路。布局得到已编译的命名视图，`article-content` 不会把整篇含头部的源文件再次送进页面解析器。首屏先确定外框与样式，再输出完整页面，客户端按同一布局接管。
5. 新发布遇到重复声明、未闭合块、不合法样式或无法解析的视图时，报原文坐标并保留输入。阅读已发布作品时如能可靠分离正文，布局失败就回到原文模式。若连边界也无法确认，不猜测、不执行残片，沿用不可用状态并保留源码供修复。

## 2. 页面语言和组件

在 `<blog-ui>` 内放入以下片段，整页就会变成观测站工作台。`layout` 使用 HTML 风格的结构语法，支持语义元素、普通属性、命名插槽、自定义组件、条件、循环和局部状态。宿主解析为受控视图。

```html
<style>
  .desk {
    display: grid;
    grid-template-columns: 14rem minmax(0, 1fr);
    gap: 1rem;
    background: #15272b;
    color: #e2f3eb;
    padding: 1rem;
  }
  .desk header, .desk footer { grid-column: 1 / -1; }
  .desk header { padding-inline-end: var(--reader-inset-right); }
  .desk article { background: #f5f2e8; color: #232421; padding: 2rem; }
  @media (max-width: 640px) {
    .desk { grid-template-columns: minmax(0, 1fr); }
  }
</style>
<layout>
  <div class="desk">
    <header>第七观测站</header>
    <aside><article-toc /></aside>
    <article>
      <h1><article-title /></h1>
      <article-content />
    </article>
    <footer>
      <site-actions />
      <site-comments />
    </footer>
  </div>
</layout>
```

| 插槽或元素 | 作用 |
| --- | --- |
| `<article-content />` | 挂载主文。`section` 可选择一个作者命名区段。重复挂载支持镜像或独立状态 |
| `<article-content doc="log" />` | 挂载 FlowKit 的 `log` 文档。以 ID 解析经过授权的编译结果，不读取任意路径 |
| `<article-title />`、`<article-author />`、`<article-time />`、`<article-toc />` | 使用博客真实字段和正文结构，作者自由决定位置、样式与旁边的自定义文案 |
| `<site-nav />`、`<site-footer />` | 复用原站的响应式导航与页脚，自动采用本篇文案和样式。也可以自写导航 |
| `<site-actions />`、`<site-comments />` | 复用当前读者可用的互动与评论区，接受样式、文案、格式和结构覆盖。省略时可通过原文访问 |
| `<replace target="…">` | 在页头声明一个区域的替换模板，所有该区域的挂载点都使用它。保留默认页面时无需写 `layout` |
| `<component name="…">`、`<slot />` | 自定义结构和可复用内容。支持参数、命名插槽、公开事件、继承和组合，局部标识按实例隔离 |

主文可放在窗口中、分拆到多个区域、由封面按钮打开或仅通过原文模式访问。可创建任意数量的文档视图，包括同时打开两种布局、并排对读或以交互画布为中心。每个挂载点有自己的焦点、锚点与生命周期。镜像共享状态时，投票等业务写入仍由同一个宿主动作处理。

| 能力 | 可组合的内容 |
| --- | --- |
| 组织空间 | 行列、网格、叠层、分栏、吸附、任意坐标、缩放平移、滚动区、固定工具条、分页、浮窗、抽屉、对话框、标签栈 |
| 呈现内容 | 标题、正文片段、目录、引用、富文本、图片、图标、音视频、代码、公式、时间线、列表、树、表格、画布、剧情和任意获准的 RMD 组件 |
| 输入 | 按钮、文本框、滑块、选择器、旋钮、拖放、作品快捷键、指针和触控手势、焦点、悬停、滚动进度与可见性事件 |
| 表达状态 | 局部或共享变量、计算属性、条件、列表渲染、双向表单绑定、撤销与重做、命名快照、动画时间线 |
| 创作组件 | 用 `component` 定义名称、类型参数、默认值、命名插槽、内部树、样式、事件和公开方法。允许组件嵌套、继承、组合、变体及模块导入 |

`style`、`texts`、`formatters`、`replace`、`layout` 和 `logic` 可以并用。先由宿主按权限提供数据与可用动作，再选取布局和区域模板，填入文案与格式化后的显示值，最后应用作者样式。站点操作始终绑定原始对象。页面脚本只接触公开接口。

### 2.1 行为与自定义逻辑

用下面的布局替换总览档案例子中的 `layout`，把 `logic` 一并放入页头。页面按钮能打开独立窗口，正文的 `doc-link` 仍可单独使用。

```html
<layout>
  <workspace id="desktop" arrange="free" narrow="tabs">
    <button on:activate="showLog">调阅交接记录</button>
    <window id="report" title="卷宗" movable resizable>
      <article-content />
    </window>
    <window id="records" title="交接记录" movable resizable open="false">
      <article-content doc="log" />
    </window>
  </workspace>
</layout>
<logic>
fn showLog() {
  ui.invoke("records", "open", {})
}
</logic>
```

- `on:activate` 表示点击或等价键盘激活。还可监听焦点、滚动、拖放、手势、媒体、组件输出和剧情事件，调用作者函数。动作可顺序、并发、等待、取消和复用。
- 允许编写自己的处理函数、计算字段和组件。使用与画布相同的受限语言核心，按需提供 `ui.get(path)`、`ui.set(path,value)`、`ui.invoke(target,action,args)`、`ui.emit(name,payload)`、`ui.animate(target,frames,options)` 和 `ui.cancel(handle)`。`ui.get("article.likes")` 可读取获准的原值，`ui.set` 只写作者自己的可写字段。站点数据的变更通过具名部件和真实读者操作完成。读取当前快照，变更和事件在本次成功后批量提交，卸载取消未完成操作。跨模块约定见 `docs/plan/blogui/README.md` §5.2。
- 导航与链接可由作者构造，支持历史栈、内部路由、可分享的页面与片段。浏览器外链仍走站点 URL 策略。可做虚构终端与解谜输入，不能冒充站点身份验证、收集凭据或自动代替读者确认真实操作。
- 支持从工程复用组件、数据、矢量图、字体、样式和脚本，打包为同一文件中的声明。用户可改写所有实例和定义，无须网站新增模板。
- 页面监听正文时使用公开的组件路径与事件。示例 `<on from="case/desk/radio" event="solved" call="showLog" />` 放在页面头内即可响应调谐成功。正文的解锁逻辑保留在 `flow` 内，移除页头不会破坏剧情。正文向页面提出导航请求时，宿主判定能否执行。

### 2.2 站点边界

**作者负责本篇页面的表达，站点负责事实、权限与读者的选择。** 顶栏、标题、正文、互动条、评论树和页脚都在可创作范围内。站点另有一层独立的读者控件。

```text
博客详情页
├─ 站点控制层
│  ├─ 右上角「查看原文」和更多菜单
│  ├─ 真实文章信息、阅读偏好、举报和站点入口
│  └─ 登录、身份选择、金额与删除等敏感确认
└─ 当前文章的页面
   ├─ 导航、题头、正文视图、互动区、评论区、页脚
   └─ 作者的窗口、弹层、画布和自定义组件
```

**右上角的具体形态。** 桌面、窄屏、横屏都在视口右上角显示站点绘制的小胶囊。左侧为有文字的「查看原文」，右侧是独立的更多按钮。无需悬停、滚到页尾或展开菜单。操作区常驻，避开刘海、圆角与系统安全区。高对比度、焦点环和键盘顺序由站点负责。更多菜单提供真实文章信息、声音与动效设置、返回聪明山和举报入口。读者可选择「总是使用原文」，以后默认不加载 BlogUI，仍可在单篇选择「返回作品」。访客只得到访客可用项。菜单收起后焦点回到触发按钮。

```text
┌──────────────────────────────────────────┐
│  SCP 基金会                  [查看原文│⋯] │
│  档案室    传说    内部通讯                │
│  ──────────────────────────────────────  │
│  项目编号    SCP-041                      │
│                                          │
└──────────────────────────────────────────┘
```

- **何时出现。** 只要采用 BlogUI，哪怕只改一个词也显示。整页预览固定在预览视口内，嵌入正文不再生成一个按钮。原文模式在站点界面提供「返回作品」。普通文章和已停用的作品外观不显示无效切换项。
- **作者如何避让。** 宿主发布只读的 `--reader-inset-right` 和 `--reader-inset-top`，分别表示从右边和顶边到胶囊另一侧的距离，含安全区及间距。靠右的导航留出前者，整行下移用后者。默认顶栏自动避让，窗口和画布可以读取同一矩形。缩放、旋转和字号变化后更新。作者改自己的留白不影响胶囊。
- **谁控制入口。** 控件先于作品脚本输出，是作品视口外的兄弟节点。站点独立管理样式、层叠、焦点、命中测试和导航。作品不能选中、改名、移动、调暗、裁掉或遮挡它，不能拦截点击、接管键盘焦点或取消模式切换。作品的固定元素、弹窗、菜单、指针捕获和全屏效果都受作品视口约束。全屏由宿主连同读者控件一起呈现。仅提高按钮的 `z-index` 不足以实现这些要求。
- **直达与故障。** 「查看原文」是同一文章加 `?view=original` 的真实链接。保留合法的附件参数和锚点。站点接管后在同一阅读会话内切换并更新地址，避免整页刷新。直接打开链接时由服务端重新判权，跳过 BlogUI 布局、样式、数据变换和逻辑。页面脚本崩溃、未接管首屏或被禁用时也能使用。返回作品移除该参数，本次明确选择优先于默认偏好。站点不接受作品脚本代选模式。浏览器标题、分享卡、搜索摘要和结构化数据沿用站点字段。

**同一篇文章内的切换过程。** 正文运行时由宿主持有，生命周期长于某一套页面布局。模式与菜单不进入故事存档。

1. 宿主在一次已提交的事件或画面之后暂停调度，解除旧界面的输入捕获、浮层和滚动锁。记录正文实例、锚点、附件路径、焦点和当前运行状态。断开页面专有监听与计时器，不等作者回调同意。
2. 切到原文时移除整份 BlogUI 的效果，恢复站点导航、题头、互动条、真实计数和评论。保留正文自带的 RMD 主题、Cattca、FlowKit、CanvasKit 及它们之间的事件连接。正文状态按作品版本、文档和逻辑实例标识保留，不能把布局节点路径用作存档键。
3. 把仍可见的正文实例接到新视图，优先定位到同一段或当前附件。仅在作品布局出现的窗口暂挂，返回时再接回。原文不为隐藏窗口生成目录、不强开附件。没有对应位置时回到最近可见的正文锚点。切换不触发首次访问、选择、开局、解锁或交易。
4. 恢复原先运行的组件，保留暂停状态和未提交的站点评论草稿。返回作品重新接入页面样式与监听，按当前快照同步，禁止补发过去的完成事件。同页前进后退执行同一流程。整页刷新或在另一台设备直达时，只恢复读者允许保存且版本兼容的进度。单次切换不强制持久化。

**接入现有站点。** `src/app/layout.tsx` 负责 `Navbar`、蒙版、通知、页脚和跨站嵌入提示。建议让宿主在有声明的详情页组合这些组件的公开视图，原站默认布局和作品布局共享同一套菜单数据与操作。不为单篇作品在顶栏里加分支。自绘导航时撤下原导航与蒙版，收回占位并重算吸顶位置。顶栏订阅、账号会话、跨站提示和真实确认层留在站点。离开文章时清理本篇覆盖，恢复下一页的站点界面。

### 2.3 文案覆盖

`texts` 内每行把一个稳定的键映射到一段文本。修改默认视图和复用的站点部件，移动菜单与桌面导航共用语义键。自写的文字只在显式引用对应键时跟随替换。

```html
<texts>
  site.name = "SCP 基金会"
  nav.story = "传说"
  nav.blog = "档案"
  nav.game = "实验设施"
  nav.chat = "内部通讯"
  article.author = "记录员"
  article.published = "归档时间"
  comments.title = "补充调查记录"
  comments.reply = "追加记录"
  comments.placeholder = "输入调查报告……"
  actions.like = "认可"
  actions.favorite = "收录"
</texts>
```

- 只写 `nav.story` 就只改导航中的「故事」。文章里写到「故事」、别人的评论、浏览器标题和其他页面都保持原样。菜单条目原来的链接、显示条件和当前项状态继续生效。
- 允许实例、组件、视图、作品和语言变体，按从具体到通用的顺序回退到宿主原词。作者也可以新增作品词条，按状态改变提示、按钮和日期说明。
- 文案按纯文本输出。改 `actions.like` 会改变按钮的可见用词，宿主仍向辅助技术说明真实动作与选中状态。站点独立的身份提示、真实确认、错误说明和「查看原文」不进入可覆盖词表。

### 2.4 数据呈现

`formatters` 的左侧是数据键，右侧是显示模板。`${value}` 取本次未经展示转换的值，支持算术、条件、单位、日期和作者定义的纯函数。每个表达式产生文本，不能提交操作。下列写法互为独立选择，同一作用域每个键只定义一次。

| 想呈现的效果 | 一行声明 | 当真实点赞为 42 |
| --- | --- | --- |
| 负号 | `article.likes = "-${value}"` | `-42` |
| 档案体文案 | `article.likes = "已感染 ${value} 人"` | 已感染 42 人 |
| 剩余比例 | `article.likes = "${100 - value}%"` | 58% |

**原值、显示、操作分别处理。** `article.likes` 始终是只读数字，默认计数部件消费格式化结果。布局中的 `{{ article.likes }}` 取原值，`{{ display(article.likes) }}` 取显示字符串。作品可按原值改变颜色、剧情提示、音乐或游戏难度。日期部件同样允许换成作者自己的纪年。格式化结果不会再次作为输入，避免重复加负号。

点赞动作仍走站点原有写入。站点确认后，所有镜像、按钮和依赖表达式从同一份新值刷新。请求失败保留或恢复已确认的值。失败的格式化只让对应字段恢复站点显示。切到原文立即使用真实读数，不重复提交。未获授权或尚未加载的字段不调用格式化器，不用零伪装缺失值。

### 2.5 结构重写与评论

只改卡片、字体、缩进，用 §1 的 CSS 即可。要把评论树移进通讯终端，可以只换 `comments` 区域，其他部分继续使用默认页面。下面这段放在页头内，与 `style`、`texts` 并列。

```html
<replace target="comments">
  <section class="terminal">
    <h2>内部通讯记录</h2>
    <comment-status />
    <for each="comment in comments" key="comment.id">
      <article class="message">
        <time>{{ comment.time }}</time>
        <strong>{{ comment.author.name }}</strong>
        <comment-content />
        <comment-reply />
        <comment-like />
        <comment-children />
      </article>
    </for>
    <comment-pagination />
    <comment-composer />
  </section>
</replace>
```

- `comments` 是当前读者已获准加载的顶层评论集合。循环内的站点部件绑定当前评论。`comment-children` 复用本条模板递归呈现可见回复，支持折叠和按需加载。作者也可对公开的 `comment.children` 自写循环。状态、分页和输入区每个列表各挂载一次。
- `comment-content` 使用站点已处理的正文视图，尊重删除、折叠、引用与资源规则。作者可以修改排版、头像滤镜、时间格式和回复位置。不得替换他人发言或借匿名评论取得真实账号。匿名的 `comment.author.name` 只提供化名。
- `comment-reply`、`comment-like`、`comment-composer` 等部件调用站点原动作，读者的草稿、身份选择与提交由站点管理。自定义界面允许改变输入区外观。实名或匿名的当前状态、切换和最终提交由独立的站点控件清晰呈现。页面程序不能读取草稿、替读者发言或直接调用写接口。访客没有评论区时不挂载模板，不请求评论数据。
- `replace` 还可替换导航、题头、元信息、目录、互动条、单个动作、单条评论与页脚。局部重写和整页布局可以并存。使用 `<original />` 在模板内复用该区域的默认结构，避免再次进入自身替换。循环替换、重名模板和不适用的上下文都给出位置诊断。
- 对同一条评论的多个视图复用一份业务状态。真实账号、投喂金额、删除目标和授权范围由独立站点界面显示与确认。真实点赞、收藏、回复等写操作必须由读者主动触发，不接受剧情事件、定时器或自动播放代为执行。

## 3. 样式和 ReactiveMD 主题

作者可以从空白样式表开始，也可以继承、覆盖或组合主题。支持主题变量、组件属性、作用域 CSS 和响应式规则。作用域覆盖整个作品，允许在作品内部使用自定义类和部件、伪类、伪元素、组合选择器、网格、自由定位、字体、渐变、滤镜、遮罩、混合、变换、容器查询、媒体查询、关键帧、滚动和过渡动画。

```css
[blogui="avatar"] { filter: grayscale(1); border-radius: 0; }
[blogui="navbar"] { background: #800000; }
[blogui="like-icon"] { transform: rotate(180deg); }
.workdesk { display: grid; grid-template-columns: 16rem minmax(0, 1fr); }
.workdesk .stamp { transform: rotate(-7deg); color: var(--work-accent); }
@container (width < 42rem) {
  .workdesk { grid-template-columns: 1fr; }
}
```

默认页面和自绘页面都提供同一套公开标识。可换装区域的默认样式优先级低于作者规则，改样式无需猜宿主类名或堆叠 `!important`。作者规则之间按 CSS 层、选择器优先级与源顺序处理。`[blogui="markdown"] h1` 匹配本篇正文中所有 Markdown 一级标题，包括同一作品里后来打开的附件和场景。博客题头、评论里的标题和引用的外部文档分别归属自己的作用域。只改主文可写 `[blogui="markdown"][data-doc="main"] h1`。宿主把选择器分发到每个符合范围的文档根，不能依靠最终碰巧生成的层级。代码块里的 `# 标题` 不参与匹配。

作者 CSS 以作品实例根为边界。样式由宿主解析为语法树，校验选择器、规则、变量展开及资源引用，给类、关键帧和字体加实例作用域。独立样式根、裁剪与层叠上下文共同限制作品，浮层、全屏效果与固定定位均在作品视口内。所有资源经授权别名解析。作者可修改公开操作部件的外观。选择器不得读取未公开数据、越过站点控制层或发起任意外部请求。解析失败指向具体行列。主题源码独立于 RMD 正文的原生 CSS 和 JS 开关。安全背景见 [OWASP 的 CSS 上下文说明](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html#css-contexts)。

当前仓库使用 `reactive-md@0.9.3`。它已有 `reactive-md-theme-1` 主题协议和 `reactive-md-styles-1` 样式契约。站点的 `_reactive-md.scss` 和 `_reactive-md-controls.scss` 已区分默认主题和自定义外观。可以直接利用这些接口。

| 作者编辑的值 | 页面用途 | RMD 适配示例 |
| --- | --- | --- |
| `paper`、`ink`、`accent` | 纸张、主文字、链接和印章 | `--paper`、`--document-bg`、`--ink`、`--accent`，配齐悬停、对比文字和焦点色 |
| `font`、`measure` | 作品字体组、正文行宽（ch） | 正文排版与 `--font-sans`、`--font-mono` 分开映射，代码保持等宽 |
| `radius` | 卡片、按钮、输入框圆角（px） | `--radius-card`、`--radius-control`、`--radius-field` |
| 组件细节 | 方角标签、表格刻度、滑块指针 | `--rmd-slider-track-height`、`data-rmd-component` 和 `data-rmd-part` |

作者可在页头以 `theme="archive"` 为本篇样式命名，并写亮暗配色。宿主校验后在本作品范围登记名称、协议和配色方案，加载 CSS，向服务端首屏和客户端的 `LocalDocumentView` 传同一组 `themes` 与 `colorScheme`。作品预览和正式阅读使用同一套规则。例如作者可以这样设置 RMD 部件。

```css
@layer rmd.themes {
  [data-rmd-theme="archive"] {
    --ink: var(--work-ink);
    --document-bg: var(--work-paper);
    --accent: var(--work-accent);
    --radius-control: var(--work-radius);
  }
  [data-rmd-theme="archive"] [data-rmd-component="select"] [data-rmd-part="trigger"] {
    border-inline-start: 3px solid var(--accent);
  }
}
```

- 主题选择顺序为本篇文档开头显式的 `<theme name="…">`、作品默认主题、RMD 默认主题。用编译产物的声明范围区分未声明和显式 `default`。未声明时，在渲染副本中设置已登记的主题名，保留源码行号，不修改共享缓存。未知主题给诊断并回到默认外观。
- 附件继承作品默认主题，可单独声明主题。外部引用的剪贴板保持自己的主题边界。每个实例在自身根节点重设变量，部件选择器不能跨入另一文档。弹出菜单如使用独立挂载点，须传递同一主题作用域。
- 进入原文模式，撤销 BlogUI 注册的主题、变量、样式和部件覆盖。保留正文自己的 `theme` 声明与插件内置主题。若正文请求的主题仅由 BlogUI 提供，使用 RMD 自己的缺省外观，不残留页面 CSS。重新着色不重启画布或剧情。
- 设计高对比度、可见焦点和减少动效的样式时，作者可以为闪烁、噪点准备安静的视觉效果。打印只取当前可打印内容，不能靠隐藏 CSS 保护谜底或私密数据。

两个插件都继承 RMD 的语义变量，并为自己的部件提供可选细调。FlowKit 可暴露 `--flow-choice-radius`、`--flow-document-border`，CanvasKit 可暴露 `--canvas-background`、`--canvas-control-color`。画布像素由游戏绘制，CanvasKit 将配色和减少动效偏好传给绘制器，主题变化时重绘，保留当前进度。插件在无博客主题的阅读器中也有默认样式。

### 3.1 SDK 公开索引

SDK 要随版本交付一份作者能查、AI 能读取、编译器能校验的完整索引。下表给出拟议的公共名称和覆盖范围。第一列中的每个名称都可用 `[blogui="名称"]` 选择。最后一列给出 `replace` 的区域名或相应的布局部件。具体页面只实例化当前读者可用的元素。

| 元素及部件 | 文案键 | 只读值或状态 | 区域或部件 |
| --- | --- | --- | --- |
| `navbar`、`brand`、`nav-item`、`nav-toggle` | `site.name`、`nav.story`、`nav.blog`、`nav.game`、`nav.tool`、`nav.chat` | `nav.items` 中可见项的键、目的地、选中态 | `navbar`、`nav-item`、`site-nav` |
| `article-header`、`article-title`、`meta`、`author`、`avatar`、`time` | `article.author`、`article.published`、`article.updated` | `article.title`、`article.author.name`、`article.publishedAt`、`article.updatedAt` | `article-header`、`meta`、`article-title`、`article-author`、`article-time` |
| `toc`、`toc-item`、`progress`、`markdown` | `toc.title`、`toc.back` | `document.headings`、`document.progress` 与 `data-doc` | `toc`、`article-content`、`article-toc` |
| `actions`、`like`、`like-icon`、`like-count`、`favorite`、`feed`、`share` | `actions.like`、`actions.unlike`、`actions.favorite`、`actions.feed`、`actions.share` | `article.likes`、`article.comments`、`article.views`、`article.fishCount`、可用操作的选中态 | `actions`、`like`、`favorite`、`feed`、`share`、`site-actions` |
| `comments`、`comments-title`、`comment-list`、`comment`、`comment-meta`、`comment-body`、`comment-children` | `comments.title`、`comments.empty`、`comments.reply`、`comments.expand` | `comments`、`comment.id`、`comment.time`、`comment.author.name`、`comment.children`、`comment.likes` | `comments`、`comment`、`site-comments`、`comment-content`、`comment-children` |
| `comment-composer`、`comment-input`、`comment-submit`、`comment-reply`、`comment-like` | `comments.placeholder`、`comments.submit`、`comments.cancel` | 加载、可回复、提交中、已点赞等公开状态 | `comment-composer`、`comment-reply`、`comment-like`、`comment-status`、`comment-pagination` |
| `rmd`、`flow`、`flow-choice`、`canvas`、`canvas-controls`、`cattca` | 各插件公开的控件词条 | RMD 部件状态与作者显式公开的事件、事实、画布端口 | 通过正文视图挂载，插件自己解释正文 |
| `footer`、`footer-link` | `footer.back`、`footer.copyright` | 公开的页脚链接 | `footer`、`site-footer` |

Markdown 内的 `h1` 至 `h6`、`p`、`a`、`blockquote`、`pre`、`code`、`ul`、`ol`、`li`、`table`、`th`、`td`、`img` 等沿用语义选择器。RMD 组件使用已有的 `data-rmd-component`、`data-rmd-part` 和主题变量。导航项可用 `[blogui="nav-item"][data-key="story"]` 定位，同一动作的不同状态用公开的 `aria-pressed` 等属性区分。

索引里的每条记录列出名称、类型、上下文、默认值、可用状态、是否可格式化或替换、对应控件和兼容版本。索引列举能力，不授予数据权限。例如某个宿主没有浏览量时，`article.views` 缺席，不能虚构数字或另发请求补齐。未知名称给源码位置和近似建议，已知但对当前读者不可用的部件按正常可见性省略。内部 React 名称、样式类和数据库列名不属于作者接口。

## 4. 创作与验收

| 用同一篇文章操作 | 应观察到的结果 |
| --- | --- |
| 将 §1 粘进普通正文框。再删除除 `texts` 外的覆盖 | 四项需求各自生效。仅留文案时，原导航和移动菜单仍可用，正文中的「故事」不变 |
| 动态打开同一作品的附件，再嵌入另一篇博客 | 附件里的一级标题带框。题头、评论和外部文章不受这条规则影响，子文档不控制父页 |
| 分别以成员、匿名评论作者、访客查看 §2.5 的终端 | 回复树、翻页和提交仍遵循原权限。化名不泄露真身，访客不请求不可见的数据 |
| 在两个视图展示赞数，点赞成功、失败、取消并切回原文 | 真实计数只有一个，负号只加一次。失败不留下假数字，切换不触发写入 |
| 原导航被移除，展示最大化窗口、弹层、全屏游戏，或让页面程序报错 | 桌面与窄屏仍可单击或键盘激活右上角「查看原文」。关闭脚本后链接仍可直达 |
| 在谜题解开前后往返切换，带着附件锚点后退与前进 | 工作台、文档、画布保留各自的状态。原文不生成新入口，已解锁的剧情不重置 |
| 多窗口并排、拖动、缩放、最小化、切窄屏，随后离开文章 | 键盘也能操作。旧样式、文案、滚动锁和监听不影响下一页，账号会话与通知保持正常 |
