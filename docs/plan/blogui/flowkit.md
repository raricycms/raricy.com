# Flow Kit 文档与剧情设计

Flow Kit 是通用 ReactiveMD 插件。作者可以写非线性文档、交互故事、调查板、教程、状态机、模拟流程或多角色并行剧情。文档导航与剧情各自可独立运行，页面、画布和其他组件都能发起导航、接收状态或参与剧情。本文为设计提案，公共事件协议见 `docs/plan/blogui/README.md` §5.2。

## 1. 按作品需要组合

| 写作需求 | 使用方式 | 对进度的影响 |
| --- | --- | --- |
| 展开一段注释或涂黑说明 | 已有 RMD 的 `accordion`、`disclosure` | 只改变当前控件 |
| 查阅可复用、有独立标题和目录的附录 | 新增 `doc-link`，按 ID 查本篇附件 | 只改变阅读位置 |
| 读者取得蓝卡后可以去另一个房间 | Flow Kit 的 `fact`、`scene`、`choice` | 明确的选择改变剧情 |
| 引用站内已有剪贴板 | 原有引用语法 | 仍按查看者权限展开，不能借附件转公开 |

文档关系与剧情关系分开建模。阅读历史记录「从哪一段来」，剧情存档记录「做过什么决定」。读者打开附件、关掉侧栏、用浏览器后退默认不会领取道具或撤销选择。作者可显式声明进入、首次访问、阅读进度、离开或确认事件，决定何时推进。预取、预览渲染和后台恢复不算访问。

## 2. Documents · 文档导航

只启用 `flow-kit/documents@1` 时，`documents` 提供文档表，`doc-link` 和作品顶栏的 `openDoc` 调用同一个导航入口。附件只保存一份源码，无需复制到每个引用处。此模式不创建剧情状态、不读存档。导航插件返回目标与恢复位置，宿主决定使用浏览器历史还是内存历史。

主文固定为 `main`，附件使用作品内唯一、稳定的短 ID。每份独立编译，标题锚点加文档前缀，控件状态按实例隔离。作者改标题不会断链。普通引用可以双向链接，返回由阅读历史处理。

- `view="inline"` 在当前位置展开。自动内联环在重复处转成可手动打开的链接，并给作者诊断，运行时仍检查祖先与总展开量，避免同一附件被大量重复渲染。
- `view="panel"` 在桌面侧读，窄屏转单页。`view="page"` 替换阅读区域。二者压入包含文档 ID、段落、滚动位置和触发元素的历史项，关闭时恢复。重复打开当前文档只定位。
- 可分享 `/blog/<id>?doc=log#log-entry`。直达先检查母文可见性，再定位附件。无上一层时返回主文。未知 ID 回主文并提示，附件 URL 的规范地址仍指母文。未启用脚本时链接仍可用。
- 同时支持 `tab / window / modal / split / replace` 和作者自己的视图。实例可选择独立滚动、同步对读、共享状态或快照。可指向整个文档、段落、区间、命名片段、目录、场景或历史版本。每条入口能传入经类型检查的参数、选择是否加入历史、指定返回位置。
- 附件继承母文可见性。可以作为目录外的隐藏线索、按条件加载或仅经剧情发现，发布前列出全部将随作品公开的文件。草稿标记的文件不进发布包。隐藏选项和条件分支不能存秘密，跨作品或跨资源引用另走原资源授权，不能绕过可见性或携带对方私有状态。

作者可用独立文件、内联定义、导入包或表单创建文档。同一文档可在不同视图中打开，使用稳定的实例名区分历史和状态。内联定义提取到文档表，保持源码位置。支持多层定义、互链和反向索引。提供搜索、目录生成、书签、来路与最近访问记录，索引仅涵盖当前读者可访问的作品数据。

```markdown
<document id="note" title="值班员笔记">
## 交接

打开附表核对时间。

<doc-link to="shift" view="split" label="并排核对">
</document>

<document id="shift" title="交接表">
01:14，接班人签字。

<doc-link to="note" view="page" label="回看笔记">
</document>

<doc-link to="note" view="window" label="打开笔记">
```

`open(ref, options)` 返回视图句柄，支持 `focus / close / replace / scrollTo`。`back / forward / history / bookmark` 操作当前导航栈。可选择按窗口、标签组或作品共享历史。浏览器后退优先关闭顶层视图，栈空交回宿主。打印与静态导出按首次引用收录每份附件一次，循环边转为附录锚点。

## 3. Story · 互动叙事

现有 `/tool/flow-kit` 已有档案例子。`src/lib/rmd-flow/kit.ts` 提供 `compileFlow`、`inspectFlow`、`followChoice`、`saveFlow` 和 `restoreFlow`，`reader.tsx` 提供交互阅读。试验台要求一份源码有且仅有一个根 `flow`，禁止嵌套流程。博客共享编译配置还没有登记这套标签。

以上是试验台的现状。目标支持同一篇作品中的多个流程、同一流程的多个实例、内联或引用式定义、嵌套调用与并发运行。`flow-kit/story@1` 能单独启用。主文可写 `<flow-reader ref="case" label="开始调查">`，用 `flows.case.source` 保存源码、`flows.case.fallback` 保存静态梗概。也可将 `flow` 直接写入文档或组件插槽。内联子流程编译成有局部名称的独立定义，避免父场景误收集子流程的选项。

### 3.1 流程控制

| 作者需要 | 拟议操作与规则 |
| --- | --- |
| 分支与循环 | `choice / goto / if / match / random`，允许条件、权重、成本、冷却、次数与任意位置的选项。支持隐藏、锁定、说明原因和多个结局 |
| 子流程 | `call / return` 保存调用帧，传入参数，返回结果并恢复父场景。可递归，有输入或等待的循环可以跨帧继续 |
| 并行剧情 | `spawn / join / cancel` 创建独立实例，等待全部、任一或指定结果，可取消、暂停、恢复。多个视角能共享事实或完全隔离 |
| 外部触发 | `on / emit / wait / after / every` 接收阅读、UI、媒体、计时、画布与自定义事件。允许主动跳转和自动过场。暂停冻结逻辑时钟 |
| 自定义逻辑 | 用可复用条件、计算函数、状态机、受限脚本和数据驱动的场景生成规则扩展内置语法。只能调用公开的作品能力 |

例如主流程可以呼叫一段调查，在结果返回后决定下一步。下面是拟议语法，`as` 绑定调用方局部结果。返回前父流程暂停，取消进入 `onCancel` 路径。

```markdown
<flow id="main-case" start="desk">
<scene id="desk">
<call flow="inspect" as="result" next="review" onCancel="leave">
</scene>
<scene id="review">
<choice to="leave" label="记录线索" when="result=found">
</scene>
<scene id="leave" ending="true">
调查结束。
</scene>
</flow>

<flow id="inspect" start="search">
<scene id="search">
<return value="found">
</scene>
</flow>
```

### 3.2 数据和恢复

- 保留 `fact / grant / needs / when / requires / set`。支持布尔、整数、小数、枚举、文本、列表、记录、集合、物品栏、关系表与计算字段。变量可声明在场景、调用帧、流程、作品或读者本地存档中。跨实例状态通过显式导入、引用或消息共享，默认局部。
- `FlowState` 管理场景、事实、调用栈、并行任务、计时和历史。每次选择或事件先检查当前版本、来源、条件和类型，再原子提交。并行写冲突按声明顺序、合并函数或失败分支处理。RMD 可用 `storyExternals` 投影只读 `story_*`，声明为可写的绑定经动作提交。作者可自定义状态面板、存档槽、回溯、检查点和重玩规则。
- 自动跳转、递归和事件级联按本轮计算预算执行。对有限图用 `inspectFlow` 检查缺失目标、死路和可达结局。开放世界、连续数值或脚本条件可导致状态空间不可穷举，检查区分确定错误、作者有意的持续运行与无法证明。超限暂停当前任务并提供安全返回，不禁止整类作品。
- 进度按读者范围、作品、流程实例、槽位和 `revision` 隔离。允许保存和恢复调用栈、子流程、队列与随机状态，提供导出、导入、清除、重来、版本迁移和只读回放。恢复先校验类型及预算，不重放已经提交的外部效果。切账号时清空活动实例。持久化须遵守读者偏好，存档只代表作品进度。参见 [OWASP 的本地存储建议](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html#storage-apis)。

## 4. 档案例子

以下剧情使用总览中的 `log` 附件。调谐器调用 `game.emit("solved")`，宿主按 `docs/plan/blogui/README.md` §5.2 的绑定设置 `tuned`。没有画布时仍可进入文字结局。作者可把整个例子保存为 `flows.case.source`，静态梗概可写「录像里，椅子比值班员早到了一分钟」。

```markdown
<flow id="case" start="desk" revision="1">
<fact name="tuned" type="bool" initial="false">

<scene id="desk">

<doc-link to="log" label="查阅值班记录" view="panel">

<canvas-game id="radio" width="480" height="120" events="solved" fallback="93 MHz 的录像早了一分钟。">
let frequency = 87.5
let solved = false

onFrame(dt) {
  if input.pressed("left")  { frequency -= 0.5 }
  if input.pressed("right") { frequency += 0.5 }
  frequency = clamp(frequency, 80, 108)

  let locked = abs(frequency - 93) <= 1
  draw.clear("#13251e")
  draw.text(format(frequency, 1) + " MHz", 24, 30, "#b9f6d0")
  draw.line(24, 62, 456, 62, "#789e86")
  draw.circle(24 + (frequency - 80) * 432 / 28, 62, 6, "#b9f6d0")
  if locked {
    draw.text("信号已锁定", 24, 102, "#b9f6d0")
    if !solved {
      solved = true
      game.emit("solved")
    }
  }
}
</canvas-game>

<choice to="tape" label="核对原始录像" requires="tuned=true" reason="请先校准信号">

<choice to="text" label="直接阅读文字记录">

</scene>

<scene id="tape" ending="true">

第四把椅子比值班员先到了一分钟。

</scene>

<scene id="text" ending="true">

文字记录显示，01:13 时第四把椅子已在画面中。

</scene>
</flow>
```

## 5. 验收

- 同一个附件同时在左右窗格打开，两边可以独立后退并恢复焦点。自动内联遇到环时读者仍可点链接继续。静态导出没有无限重复。
- 在同一页启动两份相同流程和一个子流程，检查局部状态互不覆盖、共享变量按规则合并，保存后恢复到原调用位置。一个任务超预算不会终止其他任务。
- 读者可从画布或文字选项进入同一段剧情，也可从剧情改变页面布局、给画布发送条件。反复切换场景、撤销或读档都不会重复消费迟到的事件。
