# 正文渲染与编辑契约

## 1. 博客与云剪贴板

博客与云剪贴板共用 ReactiveMD。服务端校验阅读权限，向浏览器提供正文源码与引用模式，初始 HTML 只显示正文加载状态。正文需要 JavaScript。阅读和预览共用 `src/app/components/reactive/ReactiveSource.tsx`，在 Web Worker 中编译，Worker 不可用时由浏览器主线程编译。阅读立即调度，预览连续编辑时防抖。阅读编译失败时可重试，Markdown 和带组件的正文都走同一引擎。

编译成功后，`src/lib/reactive/ref-adapter.ts` 扫描文档文本节点，再通过 `src/lib/reactive/client-compile.ts` 按模式取数和展开引用。阅读使用当前文档的数据，不跨文档缓存编译结果。相同引用只取一次，并发上限为 4。阅读取数 15 秒后中止剩余请求，失败引用显示占位。预览在编辑会话内复用请求，刷新引用或切换模式会重新读取。`GET /api/clipboard/:id?view=source` 与详情 API 同权，只回传正文，省去格式推导。

数据库保存正文源码与所需元数据。迁移 46、49 分别退役了 `format` 与 `syntax_version` 列。API 从源码推导格式和版本，增强语法未声明版本时使用当前编译器语法版本。旧客户端提交的 `format`只作白名单校验。写服务在保存或发布时编译源码；失败返回 `content_unrenderable`。迁移 50 删除了博客和剪贴板的渲染覆盖列及旧的正文迁移标记表。博客详情 API 为兼容旧客户端，固定返回 `renderer_override: null`。

成员视图按业务读口的权限展开引用。对外视图保留受限引用的原文，图床与音频仍由各自资源路由判权。预览与导出沿用同一可见性边界，预览中的交互控件不能产生投票等业务写入。作者语法见 `docs/guide/内容引用语法指南.md`。

引用里没有「按格式分流」这一档：能读到的剪贴板**一律内联正文**（子文档独立编译，作用域与父正文隔离，不套卡片或外壳），读不到给不可点的占位。讨论走本文 §2 的聊天 RMD 管线，评论仍走 `rich-text.ts` 旧管线，两者规则见该指南。

`<cattca>` 是共享编译选项里唯一面向作者的 host container：raw body 原样保存，开 / 关标签各占一行；引擎在读者点「开始阅读」后才加载，运行预算由正文块收紧。写入时缺关闭标签或空块会被拒绝；预览、导出与内联剪贴板只出只读说明，不回显脚本源码。

## 2. 评论、讨论与故事

评论由客户端 `rich-text.ts` 通过 marked、DOMPurify 和受控的 DOM 引用渲染。按资源类型核对可见性；引用限制及评论代码块里的历史例外见 `docs/guide/内容引用语法指南.md`。

讨论同样保存原始正文。浏览器使用聊天专用 ReactiveMD 配置，允许 Markdown、公式与静态展示组件白名单（`alert` / `badge` / `panel` / `card` / `section` / `grid` / `text` 及 `div align`）；未列入白名单的组件、原生图片、表达式及扩展 HTML 降级为源码。Manager/Worker 按 `viewerScope` 跨页面复用（池默认 1 个 Worker），最后租约释放 10 分钟后回收，切账号/登出立即清空；失败时保留源码。引用在编译后的 AST 中转换为 `chat-ref`，8 位剪贴板最多内联一条（Markdown 与 ReactiveMD 都内联），宿主按当前查看者校验每个槽位和资源。站内链接、HTTP(S) 和 mailto 有各自的处理规则，图片限于受控本站路径。实现入口见 `docs/agent-domain-rules.md` §2.13。

机器人生成任务暂存在主站内存。临时预览沿用频道可见性，既不推进消息游标，也不影响未读、提及与侧栏。正式发布通过既有发送服务，仍执行权限、限额与通知逻辑。协议见 `docs/bot/chat-bot.md` §7.8。

故事来自维护者提供的 `instance/stories/`，由 `src/lib/story-service.ts` 在服务端处理。文件格式与脚本入口见 `docs/guide/story-module.md`。

## 3. 编辑、导出与运维

编辑器插入面板由各资源模块生成引用串；工具条与拖放共用图片 Markdown 生成函数。HTML 导出和打印读取点击瞬间的编辑器源码，重新编译。站内资源地址按原页面解析，同页锚点指向导出件，访问媒体仍需原有权限。用户操作见 `docs/guide/编辑器使用指南.md`，实现入口为 `src/lib/md-editor/`。

手写 SQL 迁移、旧语法升级和公开搜索索引重建各有独立入口。公开索引的回填步骤见 `docs/deploy.md`。
