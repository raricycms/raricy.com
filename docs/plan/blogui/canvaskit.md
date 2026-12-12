# Canvas Kit 作者脚本接口规范

**在 RMD 中直接写 `<canvas-game>`。** 它和 `<cattca>` 都是保留原始块体的组件。RMD 负责识别边界、参数和位置，CanvasKit 自己的语言负责游戏逻辑。作者无需选择预设游戏、启用高级模式、提供插件清单或创建单独的游戏项目。

本文是拟议接口。下面的光点和接球板均能独立成文。想看调谐器怎样和剧情一起写在正文里，参见 `docs/plan/blogui/README.md` §2.3。读者可以在任何实现相同能力的 RMD 阅读器里运行这些块，BlogUI 可选。

**初版读法。** 先读 `docs/plan/blogui/MVP.md` §2/§4，再看本文 §1 的内联程序、§7.2 的事件和 §8 的故障处理。初版必须允许作者自由编写玩法，并能隔离和中止程序。下文的具体语法、解释器结构和预算数值用于验证方案，语言和运行时尚未定案。模块系统、多画布调度和高级绘制保留为后续设计。

## 1. 一段完整的 RMD

让光点停在圆环内一秒。桌面上按住鼠标拖动或用方向键，触屏上按住目标。进度满时圆环填满颜色，并向宿主报告一次 `aligned`。没有安装 Flow Kit 也能玩。

```markdown
<canvas-game id="align" width="360" height="180" events="aligned">
let x = 50
let y = 90
let hold = 0
let done = false

onFrame(dt) {
  if pointer.down {
    x = pointer.x
    y = pointer.y
  } else {
    x += input.axis("left", "right") * 130 * dt
    y += input.axis("up", "down") * 130 * dt
  }
  x = clamp(x, 6, canvas.width - 6)
  y = clamp(y, 6, canvas.height - 6)

  if !done {
    if distance(x, y, 270, 90) <= 22 {
      hold = min(1, hold + dt)
    } else {
      hold = 0
    }
    if hold >= 1 {
      done = true
      game.emit("aligned")
    }
  }

  draw.clear(theme.paper)
  draw.ring(270, 90, 28, theme.ink, 2)
  if done { draw.circle(270, 90, 28, theme.accent) }
  draw.circle(x, y, 6, theme.ink)
  draw.rect(20, 160, 320 * hold, 4, theme.accent)
  draw.text(format(100 * hold, 0) + "%", 20, 12, theme.ink)
}
</canvas-game>
```

### 1.1 标签属性

| 属性 | 约定 |
| --- | --- |
| `id` | 用于绑定或存档时必填，同一作用域内唯一，可使用 Unicode 标识符、数字、下划线和连字符。复用组件由挂载实例路径区分 |
| `width`、`height` | 默认 640 × 360，正整数逻辑尺寸，亦可用 `auto` 跟随容器。实际缓冲区独立按设备预算缩放或分块 |
| `fallback` | 可选。作者可提供文字、图片或 RMD 片段作操作说明、封面或失败提示。省略后照常发布，不自动生成答案、替代玩法或成功事件 |
| `events`、`inputs`、`outputs` | 事件、输入与连续输出端口列表，可引用文档内的类型定义。无参数事件可直接列名 |
| `images`、`sounds`、`data`、`fonts` | 已声明的素材别名或资源组。支持通过数组和计算结果动态选择组内资源 |
| `actions`、`modules` | 自定义输入映射、作品内模块依赖。未写时可从静态引用推导 |
| `save` | `memory / session / local`，默认内存。对应 §7 的进度能力 |
| `seed` | 可选，0 至 4294967295 的整数，默认 1。重开从相同伪随机序列开始 |

### 1.2 一个块就是一个程序

- 开闭标签各自占行。块内保留原始代码，Markdown、公式、站内引用、RMD 插值和 BlogUI 头部识别器均不处理它。画布在正文什么位置出现，就在那里挂载。允许放在流程场景、附件、其他容器或同页多个位置。
- 小程序只写块体。列表属性以逗号分隔别名。复杂资源、模块与通信声明也放在同一份文本中。打包器把外部源码转为内联代码或命名模块，运行时不读取工程目录。属性可扩展，重复或无法解析的声明给出源位置。
- 编译器按实际引用建立依赖图。源码里的同名标签示例或字符串不会装配另一个程序。模块定义可以前置或后置，作用域按文档和实例路径隔离。
- 作品模式和原文模式都在正文原位提供启动入口。写了 `fallback` 就一并展示作者提供的说明。作者脚本在受限解释器里运行，首屏、打印和脚本不可用时均不回显程序。校验、预览与阅读的职责见 `docs/plan/blogui/README.md` §5.4/§5.5。

### 1.3 复用自己的代码

以下示例完整展示一个模块和一个使用它的画布。单文件中的 `canvas-module` 定义不可见，块体同样按原始代码处理。`modules` 声明需要的模块，`import` 引入其中的导出名称。宿主不需要登记这个函数。

```markdown
<canvas-module id="geometry">
export fn radius(t) {
  return 20 + 8 * sin(t)
}
</canvas-module>

<canvas-game id="pulse" modules="geometry" width="240" height="120" fallback="圆环随时间缓慢放大和缩小。">
import radius from "geometry"

onFrame(dt) {
  let r = 20
  if !theme.reducedMotion { r = radius(time.elapsed) }
  draw.clear(theme.paper)
  draw.ring(120, 60, r, theme.accent, 2)
}
</canvas-game>
```

## 2. 状态、时间和运行顺序

1. 读者启动后，宿主准备素材、建立输入映射，执行一次顶层初始化。顶层变量是实例私有的内存状态。
2. 每帧冻结一份输入和主题快照，运行已声明的回调（常用 `onFrame(dt)`）。先在解释器内收集绘制命令和事件，整帧通过校验后再显示画面、分发事件。失败的帧不产生部分输出。
3. 暂停时停止回调并清除按键和指针状态。恢复保留变量。重开重建变量、计时、随机序列和事件接收器。卸载销毁实例。启动、暂停、重开、退出等动作由宿主执行。正文部件可以换装，右上角的「查看原文」始终由站点独立控制。
4. **切换 BlogUI 只更换视图。** 同篇同会话中，宿主暂停调度、释放旧视图的输入捕获，保留正文画布实例、变量、随机序列、音轨位置、帧号、事件去重记录与运行状态。接到原文或作品视图时更新主题和尺寸，不重复初始化、重开或触发 `onStart`。切换期间不补跑时间。原本暂停的画布继续暂停，暂时没有视图的实例挂起。

| 只读接口 | 值与单位 |
| --- | --- |
| `onFrame(dt)` | 常用逐帧回调，无返回值。`dt` 是本次模拟步长，单位秒。首帧及恢复首帧为 0，其他帧取实际间隔并限制到 0 至 0.05，不补跑积压时间 |
| `canvas.width`、`canvas.height` | 逻辑宽高。屏幕旋转、设备像素比变化不改变逻辑坐标 |
| `time.frame`、`time.elapsed` | 从 0 开始的帧号、含本帧在内累计的 `dt` 秒数。暂停期间不增加 |
| `theme.paper`、`theme.ink`、`theme.accent` | 背景、前景与强调色。宿主解析后的颜色值，跟随 RMD 主题 |
| `theme.reducedMotion` | 布尔值。为真时作者应关闭闪烁、抖动和装饰性粒子 |

左上角为原点，向右、向下为正，角度用弧度，正旋转在屏幕上为顺时针。允许多个画布同时活动，通过调度组共享时钟、音频、素材和事件。每个实例保留独立输入焦点、状态及故障边界。

### 2.1 脚本能写什么

- `let / const` 声明变量与常量，块级作用域。有限双精度数、布尔、Unicode 字符串、空值、记录、元组、定长数组、动态列表、映射、集合和函数。支持嵌套数据、作者定义的类型和枚举。类型可推断或标注，跨模块端口与存档必须给出可验证的结构。
- 支持 `+ - * / %`、一元负号、数值比较、同类型标量的 `== !=`、短路 `&& ||` 和 `!`。仅两个字符串可用 `+` 拼接。无隐式转换。赋值支持 `= += -= *= /=`。除零、模零、非有限结果报错。
- 条件、匹配、计数循环、遍历、`while / break / continue`、函数、匿名函数、闭包、递归与模块导入均可用。例 `for i in 0..n { … }` 不含上界，`fn add(a,b) { return a+b }`。语句用换行分隔，`//` 注释到行尾。所有执行路径均计入预算，不能通过递归、回调或原生内置操作绕开。
- `array(n, initial)` 创建定长数组，`len(a)` 取长度，`a[i]` 读写，索引从 0 开始，越界报错。动态列表提供 `push / pop / insert / remove / slice / map / filter / reduce / sort`，映射提供 `get / set / has / delete / keys`，集合提供 `add / delete / has`。字符串支持拼接、分割、替换和格式化。复合值默认传引用，`clone(value)` 深复制普通数据。跨实例只传有界可序列化快照，不传闭包或宿主对象。
- 允许定义可复用库，例如路径规划、粒子、对话框、UI 控件和物理求解器。`import` 只解析作品依赖图，本地工具可为 AI 和作者提供多文件定位、导出符号、断点、单步、变量观察和性能计数。模块初始化按依赖顺序执行，循环初始化给出引用链。

### 2.2 生命周期与时间

可只写 `onFrame(dt)`，也可分别实现 `onStart() / onResize(w,h) / onInput(event) / onEvent(name,value) / onUpdate(dt) / onDraw(alpha) / onPause() / onResume() / onStop()`。支持只响应事件的静态工具。每帧先分发尺寸和输入变化、到期定时器与外部消息，再执行更新，最后绘制。选择固定步长时 `onUpdate` 可多次执行，`alpha` 为剩余时间比例。混用时 `onFrame` 在更新后、绘制前执行一次。首次启动前完成顶层初始化，正常结束调用 `onStop`，强制终止不依赖清理回调。

`time.after(seconds,fn)` 和 `time.every(seconds,fn)` 返回可取消句柄，`time.cancel(handle)` 取消。`time.scale(rate)` 调节逻辑时钟，`time.step(seconds)` 设置固定步长。读者暂停优先，恢复不追赶积压调用。可用 `game.requestFrame()` 请求重绘，单纯主题重绘不推进物理或消耗模拟随机数。真实系统时间与宿主调度不受脚本控制。

## 3. 键盘、触控和指针

默认方向键对应 `left/right/up/down`，空格对应 `action`，Enter 对应 `confirm`。作者可任意命名动作并定义组合键、长按、连击、虚拟摇杆、多点手势、游戏手柄与触控布局，读者可重绑。焦点限定在当前作品控件。Escape、Tab、浏览器快捷键和站点退出保留给读者。最大化、全屏与多点触控期间也不能覆盖或拦截站点的「查看原文」，避让范围见 `docs/plan/blogui/blogui.md` §2.2。

| 接口 | 返回值 |
| --- | --- |
| `input.down(action)` | 布尔，快照时任一对应输入源仍按住 |
| `input.pressed(action)` | 布尔，自上一帧后从未按住变为按住。忽略键盘自动重复 |
| `input.released(action)` | 布尔，最后一个对应输入源释放 |
| `input.axis(negative, positive)` | 数值，负方向单独按住为 −1，正方向单独按住为 1，同时按下或都未按下为 0 |
| `pointer.x`、`pointer.y` | 主指针的画布逻辑坐标。初始均为 0，拖出时钳制到边缘，结束后保留最后位置 |
| `pointer.inside` | 布尔，主指针位于实际绘制区内。等比缩放产生的留白不计入 |
| `pointer.down`、`pointer.pressed`、`pointer.released` | 布尔，主按钮或第一根触指的持续、按下、释放状态。只有在绘制区内开始的操作有效 |

每帧内重复读取不消费输入。两帧之间完成一次轻触时，`pressed` 和 `released` 可同时为真，`down` 为假。指针取消按释放处理。额外触指不抢主指针，可同时参与多点手势或控制其他按键。失焦后清空快照，恢复不补发旧事件。示例中的空格键、方向键等动作只有在画布获得焦点时才生效。

`input.pointers()` 返回各接触点的局部 ID、坐标、压力和阶段，`input.wheel()` 返回本帧滚轮增量，`input.value(action)` 取模拟量，`input.gesture(name)` 返回平移、缩放或旋转增量。`input.text(field)` 仅接收读者明确聚焦的作品文本框已提交内容，支持输入法。失焦释放捕获，禁用后台键盘记录。可用重绑、虚拟按钮或其他辅助输入完成同一操作，是否提供跳过游戏的路线由作者决定。

## 4. 绘图与变换

每帧从透明画布和单位变换开始，背后是主题底色。按调用顺序覆盖，画布外裁剪。需要累积效果时可使用持久图层。以下方法均无返回值。签名里的 `=` 表示省略末尾参数时的默认值。

颜色 `color` 接受 `#RRGGBB` 或 `#RRGGBBAA` 十六进制字符串，主题颜色使用同一格式。目标宽高和半径可为 0，此时跳过绘制。负尺寸报错。描边宽度范围为 0.25 至 128，沿轮廓居中。

| 接口 | 语义 |
| --- | --- |
| `draw.clear(color)` | 用指定颜色替换整张画布，忽略变换和全局透明度，保留当前绘制状态 |
| `draw.line(x1, y1, x2, y2, color, width=1)` | 两点间线段 |
| `draw.rect(x, y, w, h, color)` | 左上角定位的实心矩形 |
| `draw.outline(x, y, w, h, color, width=1)` | 空心矩形 |
| `draw.circle(x, y, r, color)` | 圆心定位的实心圆 |
| `draw.ring(x, y, r, color, width=1)` | 空心圆 |
| `draw.arc(x, y, r, start, end, color, width=1)` | 从 `start` 沿有符号角差画圆弧，最多一圈，差为 0 时不画 |
| `draw.triangle(x1, y1, x2, y2, x3, y3, color)` | 填充三角形 |
| `draw.text(text, x, y, color, size=16, align="left")` | 单行纯文本，y 为文字框顶边。字号 8 至 128。水平锚点可选 `left`、`center`、`right`，使用当前字体 |
| `draw.image(id, x, y, w, h)` | 把整张已授权图片缩放到目标矩形 |
| `draw.sprite(id, sx, sy, sw, sh, x, y, w, h)` | 从图片中截取一帧再绘制。源矩形用原图整数像素，宽高须为正且完全位于图内。目标矩形用逻辑坐标 |
| `draw.push()`、`draw.pop()` | 压入和恢复变换、透明度。栈下溢或帧结束时未配对均报错 |
| `draw.translate(dx, dy)`、`draw.rotate(angle)`、`draw.scale(sx, sy)` | 在当前坐标系内依次追加平移、旋转和缩放。旋转与缩放围绕当前原点。负缩放可镜像 |
| `draw.alpha(value)` | 设置后续绘制的全局透明度，0 至 1，初始 1，与颜色自身透明度相乘 |

例如围绕自身中心旋转一根指针，后续文字仍沿用原坐标。

```text
draw.push()
draw.translate(canvas.width / 2, canvas.height / 2)
draw.rotate(time.elapsed * PI)
draw.line(0, 0, 48, 0, theme.accent, 3)
draw.pop()
draw.text("接收中", 12, 12, theme.ink)
```

### 4.1 复杂绘制和多画布

| 能力 | 扩展接口与参数 |
| --- | --- |
| 路径 | `path.begin()` 创建局部路径，支持 `moveTo / lineTo / quadraticTo / bezierTo / arcTo / close`，配合 `draw.fill(path,paint) / stroke(path,paint,width) / clip(path)`。裁剪随绘制栈恢复 |
| 形状与样式 | `draw.ellipse / polygon / roundRect / polyline`，`paint.linear / radial / pattern`，颜色构造 `rgb / rgba / hsl / mix`，支持渐变、纹理、线帽、虚线、阴影、混合模式和滤镜。颜色函数产生可用于基础接口的颜色值 |
| 文字 | `draw.font(alias,size,weight)`、`draw.measure(text)`、`draw.paragraph(text,box,style)` 提供测量、布局、多行和已授权字体。同步提供 `access.label(text)`、`access.announce(text)` 的等价可访问内容 |
| 图层 | `layer.create(w,h,options)` 返回图层句柄，`layer.begin(id) / end() / clear(id) / release(id)` 管理持久或临时缓冲区。`draw.layer(id,x,y,w,h)` 合成，`draw.capture(name)` 保存作品自绘帧供回放 |
| 像素与空间 | `pixels.create(w,h) / get / set / upload` 操作脚本自建缓冲区。`camera.set(x,y,zoom,angle)`、`camera.toWorld(x,y)`、`draw.mesh(vertices,indices,material)` 支持视口、投影和自定义网格。允许自定义着色计算，经受限表达式编译并计入预算 |
| 协作 | `surface.publish(name,layer)` 将已声明的图层发布为只读纹理，`draw.surface(name,x,y,w,h)` 在另一画布绘制上一帧。循环依赖使用上一帧快照，首帧用透明内容 |

多图层与画布可以独立缩放、并行呈现、暂停和恢复。脚本只读回自己生成或明确获准处理的像素。混入不可读素材后标记整个输出链，禁止透过截图、滤镜、采样、导出或跨实例传递读回受限内容。读者可以主动导出允许的画面或作品数据。

## 5. 素材和声音

媒体也通过源文声明。`<asset>` 是由文档宿主解析的资源声明，和页面是否存在无关。下例的 `src` 是占位符，须换成已有且可获准读取的站内资源引用。工程里的本地路径如何转换见 `docs/plan/blogui/tooling.md` §4。

```markdown
<asset id="dial" kind="image" src="站内图片引用">

<canvas-game id="meter" images="dial" width="240" height="120" fallback="仪表盘">
onFrame(dt) {
  draw.clear(theme.paper)
  if image.ready("dial") {
    draw.image("dial", 0, 0, 240, 120)
  } else {
    draw.ring(120, 60, 48, theme.ink, 2)
  }
}
</canvas-game>
```

`images="dial,needle"` 声明可用别名。素材表可包含图集、帧动画、音频、字体、矢量图、视频帧、JSON、表格、地图和作者生成的数据。允许动态选择已授权资源、分组加载、预取和分块释放，`asset.load(group)` 返回任务句柄，完成或失败投递局部事件。`asset.data(id)` 取得已校验的只读数据，`asset.release(id)` 放弃引用。宿主解析地址和访问权限。

| 接口 | 返回值 |
| --- | --- |
| `image.ready(id)` | 布尔，该别名是否可绘制 |
| `image.width(id)`、`image.height(id)` | 原始像素宽高，不可用时均为 0 |

初始必需资源在启动前准备，延迟资源返回就绪事件。对不可用图片跳过绘制，脚本可用基本图形代替。拒绝、超时和资源不存在对脚本表现一致。禁止枚举未声明的资源或获得原始凭据。

### 5.1 音频

由读者启动或启用声音后，`audio.play(id,options)`、`audio.tone(hz,seconds,options)` 返回声部句柄，选项包括音量、音高、循环区间、声像、淡入和分组。支持 `audio.pause / resume / seek / stop / fade / position / volume`、节拍调度、混音和已授权音轨的 `audio.spectrum(handle,bins)`。音频使用独立作品总线，读者的静音与音量优先。暂停同步冻结音轨，退出释放全部声部。音频不可用时仍可使用字幕和视觉节拍。

## 6. 数学、随机和碰撞

除特别注明外，参数与返回值均为数值。角度以弧度计。所有函数都可用于自定义玩法，宿主不提供预设的胜负判定。

| 接口 | 语义 |
| --- | --- |
| `PI`、`TAU` | π 与 2π |
| `abs(x)`、`sqrt(x)`、`pow(x, y)` | 绝对值、平方根、幂。无有限实数结果时报错 |
| `min(a, b)`、`max(a, b)`、`clamp(x, lo, hi)` | 较小值、较大值、限制到闭区间。`lo > hi` 报错 |
| `floor(x)`、`ceil(x)`、`round(x)` | 向下、向上、最近整数。正好一半时远离零 |
| `sin(a)`、`cos(a)`、`atan2(y, x)` | 正弦、余弦、向量方向角。零向量返回 0 |
| `lerp(a, b, t)` | 返回 `a + (b - a) * t`，允许外推 |
| `distance(x1, y1, x2, y2)` | 两点欧氏距离 |
| `random()`、`randomInt(lo, hi)` | 分别返回 [0, 1) 的数、[lo, hi) 的整数。整数上下界须满足 `lo < hi`。同版本、种子和调用顺序可复现，重绘不得额外消耗随机数 |
| `format(value, digits=0)` | 返回定点十进制字符串，不带分组符，小数位为 0 至 6 的整数。中点远离零，负零显示为零 |
| `hit.rects(x1, y1, w1, h1, x2, y2, w2, h2)` | 布尔，两个轴对齐矩形是否接触或重叠 |
| `hit.circles(x1, y1, r1, x2, y2, r2)` | 布尔，两圆心距离是否不大于半径和 |
| `hit.circleRect(cx, cy, r, x, y, w, h)` | 布尔，圆心到矩形最近点的距离是否不大于半径 |

碰撞使用传入的逻辑坐标，不受绘图变换影响。尺寸和半径须非负，边界相切算命中。这些函数只判断当前时刻。快速移动物体需自行检测前后两帧之间的路径，接球板示例见 §10。

允许作者用向量、矩阵、噪声、缓动、插值、种子随机流和自己的几何函数编写运动模型。提供 `vec2 / vec3 / dot / cross / normalize / noise / smoothstep`，以及 `randomStream(seed)` 独立随机流。支持多边形、线段、连续扫掠与射线查询，作者决定碰撞后的响应。

## 7. 双向事件、共享状态与存档

`game.emit(name, payload?)` 发出声明过的事件。支持无参数、标量、记录或列表，按声明的类型和体积校验。允许动态选择已声明的名称。短写 `events="aligned"` 默认每轮首次投递。完整定义可选每次、一次、节流、防抖、最新值或批量投递。`onEvent(name,value)` 接收其他组件的消息，`game.input(name,defaultValue)` 读取已绑定的输入，`game.output(name,value)` 发布公开状态。事件与连续状态分开，避免逐帧覆盖剧情。无监听器也能运行。

### 7.1 进度和数据

`save.put(slot,value,version)`、`save.get(slot,defaultValue)`、`save.remove(slot)`、`save.list()` 在本作品、实例、读者范围内管理多个槽位。读者允许时支持会话、本地持久化、导入导出和跨版本迁移。支持多组件显式共享的存档组。读写经宿主事务确认，超限、取消和不兼容返回诊断。没有持久化授权时仅保留内存并提示。恢复时校验数据结构、类型和预算，不执行存档代码。切账号时撤销旧句柄。

脚本通过能力接口读写作品数据。不能直接控制 DOM、账号、站内业务、系统文件、浏览器存储或任意网络请求。读者主动选择的本地素材和导出目标由宿主代理。可复用模块运行在同一受限解释器里，不能通过外部包加载原生 JS 或获取主站权限。

### 7.2 在源码里连接其他组件

如果 §1 的 `align` 画布放在一个声明了布尔事实 `tuned` 的场景里，紧随它写 `<on from="align" event="aligned" set="tuned=true">` 即可。没有接收者，画布依然能画完整的进度和结果。无需在提交接口中另传连接表。

有参数的端口可以直接写成 `events="signal(number)"` 与 `inputs="wind(number)"`。例如 `game.emit("signal", strength)` 与 `game.input("wind", 0)`。连续数据可用 `outputs="speed(number)"` 声明，再调用 `game.output("speed", speed)`。宿主用 `<bind from="slider.value" to="meter.wind">` 这样的连接声明将公开端口接在一起。文档内连接由 RMD 宿主处理，涉及页面的连接放进 BlogUI 声明，由顶层宿主决定是否采用。连接、类型和投递规则见 `docs/plan/blogui/README.md` §5.2。

宿主检查来源实例、场景、轮次、去重和目标类型后才能请求 Story 更新。旧实例、暂停期间迟到的帧和已离开场景的事件均丢弃。画布重开不会重置剧情。预览连接只影响预览。游戏事件不作为站点授权、身份或奖励依据。

## 8. 预算和失败行为

**不限制作品能声明多少关卡、图层、事件、素材或画布。** 以当前实际执行和分配的资源计量。宿主提供能力档案与 `budget.remaining(kind)`、`budget.quality()`，本地预览能模拟低性能设备。以下为普通设备试点基准，宿主可按设备能力和作品需求上调、分配或降低。预算调整不改变脚本语法。超出可用能力时给出诊断与降级方式。

| 对象 | 试点基准与调整方式 |
| --- | --- |
| 编译 | 以 24,000 个 UTF-16 代码单元为分析批次起点，按实际语法树、符号与编译工作计费。大型脚本可拆模块并增量编译，不能绕过整篇作品预算 |
| 运行状态 | 从每活动实例 1 MiB 的脚本堆起分配。按真实数据、调用栈、闭包与集合占用计费，动态申请，超额前拒绝分配 |
| 执行 | 初始化与每帧以 100,000 条解释器指令为基准，内置操作按工作量计费。支持显式分帧、协程和有界后台计算。所有实例共用调度池，防止单个作品耗尽资源 |
| 画面 | 以 60 帧/秒、2,000,000 个活动像素为基准。允许高刷和多画布并发。按可见性与交互优先级调节分辨率、帧率、分块加载和缓存 |
| 绘制与通信 | 每实例每帧以 5,000 条绘制命令、256 KiB 输出为起点。按面积、路径复杂度和着色代价另行计费。积压时合并状态与绘制，保留输入边沿和有序事件 |
| 媒体与存档 | 素材按解码后像素、音频时长、同时发声数和驻留字节计量。存档按序列化后字节计量。优先释放无引用缓存，禁止静默覆盖用户存档 |

先检查再分配。以专用 Worker 内的解释器方案为例，宿主在接收端再次检查命令和资源。执行期间若宿主前台超过看护阈值（试点 500 毫秒）等不到当前帧响应，终止实例。后台暂停不累计超时。运行时错误丢弃当前帧，撤销输出通道并释放故障实例。保留已提交的外部剧情状态，重试时只按有效存档或初始状态恢复该画布。

| 错误码 | 触发与处理 |
| --- | --- |
| `canvas.syntax`、`canvas.type` | 语法、参数数量或类型错误，拒绝发布 |
| `canvas.capability`、`canvas.reference` | 未开放接口、非法属性、未声明素材或事件、无效绑定，拒绝发布 |
| `canvas.range` | 除零、非有限值、越界、非法颜色或变换栈失衡。可静态判定时拒绝发布，否则停止实例 |
| `canvas.budget`、`canvas.timeout` | 超过编译预算时拒绝发布，超过运行预算或超时时停止实例 |

作者诊断包含错误码、文档 ID、画布 ID、源码行列和修正提示。服务端在发布时做限额解析和静态校验，不试运行脚本。只要读者设备支持，原文模式和作品模式都能正常启动游戏。

**失败不能代替通关。** 加载失败、设备不支持、预算中止或脚本被禁用时，就地说明原因。可恢复时提供重试，作者提供的说明可一并显示。故障、重试、撤下 BlogUI 和打印都不产生成功事件。若游戏是唯一的剧情入口，这段故事就等待读者完成游戏。无需作者再交一份静态版本。

## 9. 一致性验收

- 用 §1 试验方向键、触控和缩放后的指针坐标。离开圆环进度归零，暂停十秒不能直接完成，持续停留也只收到一次事件。
- 用调谐器验证一次短按改变 0.5 MHz，按住不随操作系统重复加速。用接球板验证持续按住能移动，松开即停。两例分别见 `docs/plan/blogui/README.md` §2.3 和本文 §10。
- 用缺失图片、越界数组、变换栈不配对、超量绘制和同帧先发事件后报错验证回退。失败帧不得改变剧情，其他文章内容仍可读。
- 在没有博客布局、账号和 Flow Kit 的独立 RMD 阅读器里运行同一脚本，验证不需要注册玩法。重新加载时不继承上一位读者的状态。
- 同时运行两个互相发送消息的画布，验证多触点、分屏、音频静音、保存恢复、读者拒绝持久化和单个实例故障。验证重复投递策略与一次性输出都有效。
- 不改宿主代码，导入自编模块，完成至少一种含图层、路径、动态数据或自定义物理的作品。检查低预算时的降质、暂停、报错与重试。
- 发布 §1 的无 `fallback` 示例。在光点已停留半秒时切到原文，继续计时，验证只发送一次 `aligned`。反复切换不能启动第二个实例、丢掉同局状态或重复播放声音。

## 10. 从空白画布编写接球板

**首版的验收标准是作者能独立写出站点开发者从未预设的玩法。** 安装 `canvas-kit@1` 后，在 RMD 正文、附件或剧情场景内写一个 `canvas-game` 块即可。以下为拟议语法。这个独立例子里，读者按左右键移动接球板，接到球后球会反弹，漏接则从顶部重新落下。

```markdown
<canvas-game id="catch" width="320" height="180" fallback="移动底板，让落球反弹。">
let x = 160
let y = 10
let speed = 0

onFrame(dt) {
  if input.down("left")  { x -= 180 * dt }
  if input.down("right") { x += 180 * dt }
  x = clamp(x, 30, 290)
  let previous = y
  speed += 360 * dt
  y += speed * dt
  if previous < 154 && y >= 154 && abs(x - 108) <= 30 {
    y = 154
    speed = -280
  }
  if y > 186 {
    y = 10
    speed = 0
  }
  draw.clear("#142136")
  draw.rect(x - 30, 160, 60, 6, "#a6dcff")
  draw.circle(108, y, 6, "#ffd27c")
}
</canvas-game>
```

调谐器和接球板使用相同的语言。作者可把频率改为多段连续解谜，或把接球板扩展成多球、旋转重力与关卡编辑器。模板始终可还原为作者能修改的源码。
