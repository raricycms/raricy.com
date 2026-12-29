// ─────────────────────────────────────────────────────────────────────────────
// docs-catalog.ts —— 站内文档页（/docs）的**登记表**与 URL 口径
//
// 【它是什么】`docs/` 下的每一份 Markdown 都是一份对外可读的文档，本文件是「谁在
// 站上、按什么顺序、叫什么标题」的唯一清单，`/docs` 的索引页与正文页都读它。
//
// 【为什么要有登记表，而不是扫盘生成】扫盘能省掉这份表，但会让**顺序、标题、分组**
// 三件事退化成「按文件名排」—— 索引页是给人看的目录，顺序是编辑决定。更要紧的是
// 反过来的那一半：扫描方案下**漏掉一份文档不会有任何症状**（它只是不出现），而
// 登记表方案下 `tests/unit/docs-catalog.test.ts` 会当场报「磁盘上有、表里没有」。
// 与本仓其它静态台账（`FRAME_KEYS`、头像落点表）同一条纪律：**静默少一个**是最难
// 发现的一类故障，宁可让人加文档时多写一行。
//
// 【路径即 slug】条目的 `slug` 就是文件相对 `docs/` 的路径去掉 `.md`，URL 也原样用它
//（`docs/bot/chat-bot.md` → `/docs/bot/chat-bot`）。**刻意不做第二套命名**：另起一套
// 英文 slug 等于多一张会漂的对照表，而本仓文档改名时守卫只能拦住一半。
//
// 【标题必须与文档 H1 一致】索引页显示 `title`，正文页显示文档自己的 H1 —— 两者
// 不一致时读者会在目录里看到 A、点进去看到 B。守卫按「去掉反引号与多余空白后相等」
// 比对，所以 H1 里的行内代码（`内容引用语法 \`[@ ]\` 使用指南`）不会逼着索引也带反引号。
//
// 六个功能内指南是规范地址；同一份 Markdown 的 /docs/guide/... 地址永久跳转。
// 本文件**零 import**：它被服务端页面与 node 侧的守卫测试共用，别把 fs / marked
// 或者任何 Next 专有的东西拖进来。
// ─────────────────────────────────────────────────────────────────────────────

/** 站内文档的分组。`key` 只在这里出现一次，条目的 `group` 引用它。 */
export const DOC_GROUPS = [
  {
    key: 'guide',
    title: '给玩家与创作者',
    description: '站内功能的用法：图床、音频床、剪贴板、投票、收藏夹、头像框、表情包、故事脚本。',
  },
  {
    key: 'bot',
    title: '给机器人开发者',
    description: '站外机器人接入的接口契约。各份文档均可独立阅读。',
  },
  {
    key: 'dev',
    title: '开发与运维',
    description: '本站的架构、部署、CLI、OAuth、样式规范、灾备与开发规范。',
  },
  {
    key: 'plan',
    title: '计划与待办',
    description: '当前工作、待决策事项与专题提案。',
  },
  {
    key: 'archive',
    title: '历史归档',
    description: '按交付时的范围查阅方案、设计取舍与验收记录。',
  },
] as const;

export type DocGroupKey = (typeof DOC_GROUPS)[number]['key'];

export interface DocEntry {
  /** 相对 `docs/` 的路径去掉 `.md`。同时是 URL 路径（路径即 slug）。 */
  slug: string;
  /** 索引页显示的名字。**必须与文档 H1 一致**（守卫比对，见文件头）。 */
  title: string;
  /** 索引页名字下面那一行。一句话，别换行。 */
  summary: string;
  group: DocGroupKey;
}

/**
 * 登记表 —— `docs/` 下每一份 `.md` 都要在这里，**一份一条**。
 * 数组顺序即索引页顺序（组内自上而下）。
 */
export const DOC_ENTRIES: readonly DocEntry[] = [
  {
    group: 'guide', slug: 'guide/每日一言使用指南', title: '每日一言使用指南',
    summary: '签到后查看每日一言、共鸣投喂、私密收藏与投稿审核。',
  },
  {
    group: 'guide', slug: 'guide/聊天气泡使用指南', title: '聊天气泡使用指南',
    summary: '气泡的租用、选择、到期、历史消息展示与款式维护。',
  },
  // ── 给玩家与创作者 ────────────────────────────────────────────────────────
  {
    group: 'guide',
    slug: 'guide/内容引用语法指南',
    title: '内容引用语法 [@ ] 使用指南',
    summary: '在博客、评论、讨论里嵌入图床图、音频、剪贴板、投票、收藏夹与用户名片。',
  },
  {
    group: 'guide',
    slug: 'guide/表情包使用指南',
    title: '表情包使用指南',
    summary: '[@合集/表情] 怎么用、内置黄脸栏与图片表情合集。',
  },
  {
    group: 'guide',
    slug: 'guide/云剪贴板使用指南',
    title: '云剪贴板使用指南',
    summary: 'Markdown 内容的创建、管理与复用。',
  },
  {
    group: 'guide',
    slug: 'guide/图床使用指南',
    title: '图床使用指南',
    summary: '图片托管：上传、直链、压缩与配额。',
  },
  {
    group: 'guide',
    slug: 'guide/音频床使用指南',
    title: '音频床使用指南',
    summary: '音乐与语音留言托管：上传、直链、格式兼容性与 [@音频/ID] 引用。',
  },
  {
    group: 'guide',
    slug: 'guide/投票箱使用指南',
    title: '投票箱使用指南',
    summary: '创建投票、投票，以及把投票嵌进博客。',
  },
  {
    group: 'guide',
    slug: 'guide/收藏夹使用指南',
    title: '收藏夹使用指南',
    summary: '私密与站内共享、复制、分享、导入导出。',
  },
  {
    group: 'guide',
    slug: 'guide/头像框使用指南',
    title: '头像框使用指南',
    summary: '怎么换头像框、怎么用鱼干租一款、到期之后会怎样。',
  },
  {
    group: 'guide',
    slug: 'guide/头像框出图规范',
    title: '头像框出图规范',
    summary: '给画师的出图规格（自包含，可整份转发）。',
  },
  {
    group: 'guide',
    slug: 'guide/cattca-guide',
    title: 'Cattca 入门指南',
    summary: 'Cattca 互动叙事的零基础入门。',
  },
  {
    group: 'guide',
    slug: 'guide/cattca-syntax',
    title: 'Cattca 脚本语法文档',
    summary: '脚本语法的逐条参考。',
  },
  {
    group: 'guide',
    slug: 'guide/story-module',
    title: '故事模块',
    summary: '故事区的文件结构、合集嵌套与 URL。',
  },
  {
    group: 'guide',
    slug: 'guide/编辑器使用指南',
    title: '编辑器使用指南',
    summary: '手机上的工具条与「更多工具」、Enter 与 Shift+Enter 的差别。',
  },
  {
    group: 'guide',
    slug: 'guide/格式转换器使用指南',
    title: '格式转换器使用指南',
    summary: '八个能力区的本地转换（文件不出浏览器）、用途预设、损失说明与各档限额。',
  },
  {
    group: 'guide',
    slug: 'guide/个人主页使用指南',
    title: '个人主页使用指南',
    summary: '积木墙：能放什么、五档尺寸、每块 / 身份条的底色、电脑拖动摆放与手机上下移、内容不可用之后。',
  },

  // ── 给机器人开发者 ────────────────────────────────────────────────────────
  {
    group: 'bot',
    slug: 'bot/chat-bot',
    title: '讨论机器人接入说明',
    summary: '接口契约、SSE、消息与表情、正在输入 / 已读 / 报到、限频。',
  },
  {
    group: 'bot',
    slug: 'bot/comment-bot',
    title: '博客评论区机器人接入说明',
    summary: '接口契约、轮询与限频。',
  },
  {
    group: 'bot',
    slug: 'bot/blog-bot',
    title: '博客发文机器人接入说明',
    summary: '取栏目、发文与改文、对外可见性三档、每日 20 篇。',
  },
  {
    group: 'bot',
    slug: 'bot/vote-bot',
    title: '投票机器人接入说明',
    summary: '建 / 投 / 读结果，以及锁定与删除。',
  },
  {
    group: 'bot',
    slug: 'bot/checkin-bot',
    title: '签到机器人接入说明',
    summary: 'core+ 一次请求签到；每人每天一次，固定奖励 3 条鱼干。',
  },
  {
    group: 'bot',
    slug: 'bot/like-feed-bot',
    title: '点赞与投喂机器人接入说明',
    summary: '文章与评论点赞（切换式）、投喂鱼干、名单、删自己的评论。',
  },
  {
    group: 'bot',
    slug: 'bot/image-bot',
    title: '图床机器人接入说明',
    summary: 'multipart 上传、部分成功的响应形状、配额与直链。',
  },
  {
    group: 'bot',
    slug: 'bot/audio-bot',
    title: '音频床机器人接入说明',
    summary: 'multipart 上传（一次一个）、内容嗅探与格式别名、独立配额、Range 直链。',
  },
  {
    group: 'bot',
    slug: 'bot/clipboard-bot',
    title: '云剪贴板机器人接入说明',
    summary: '建 / 改 / 删与 [@8位ID] 引用。',
  },
  {
    group: 'bot',
    slug: 'bot/account-bot',
    title: '账号与通知接口说明',
    summary: '资料与开关、可逐项配置的专注模式、通知（含批量与 SSE）、公开主页、禁言历史、改密与提权。',
  },
  {
    group: 'bot',
    slug: 'bot/fish-bot',
    title: '鱼干机器人接入说明（无状态接口）',
    summary: '只读凭据与无状态转账、余额、流水；收银台与收款回调。',
  },
  {
    group: 'bot',
    slug: 'bot/fish-bank-example',
    title: '一个最小的鱼干银行（可运行的参考实现）',
    summary: '建号 / 凭据 / 回调 / 收款 / 验签 / 提现 / 对账，整段可复制。',
  },
  {
    group: 'bot',
    slug: 'bot/trade-bot',
    title: '练手盘机器人接入说明',
    summary: '行情 / 开仓 / 平仓；成交价现取、结算公式、下单限频与两个静默陷阱。',
  },
  {
    group: 'bot',
    slug: 'bot/favorite-bot',
    title: '收藏夹接口（读站内共享收藏夹 · 站内写入）',
    summary: '按 6 位 ID 读站内共享收藏夹；站内写入的接口与所有者限定。',
  },

  // ── 开发与运维 ────────────────────────────────────────────────────────────
  {
    group: 'dev',
    slug: 'architecture',
    title: '项目架构',
    summary: '主站与实时进程、数据归属、跨模块契约与典型数据流。',
  },
  {
    group: 'dev',
    slug: 'daily-quote',
    title: '每日一言发行与结算',
    summary: '每日发行、版本审核、共鸣结算与迁移边界。',
  },
  {
    group: 'dev',
    slug: 'content-rendering',
    title: '正文渲染与编辑契约',
    summary: '不同内容管线的编译、授权、首屏与导出。',
  },
  {
    group: 'dev',
    slug: 'access-control',
    title: '权限、归档与资源标识',
    summary: '角色分档、账号归档、软删除和资源标识。',
  },
  {
    group: 'dev',
    slug: 'deploy',
    title: '部署与运行',
    summary: '从零到上线：环境、数据库、systemd、nginx、TLS、备份与排障。',
  },
  {
    group: 'dev',
    slug: 'realtime',
    title: '实时游戏服务',
    summary: '同仓独立实时进程、认证首帧、游戏接入契约、连接生命周期与部署。',
  },
  {
    group: 'dev',
    slug: 'cli',
    title: '运维 CLI',
    summary: '交互式向导与命令式用法；角色、用户、内容检索与恢复、鱼干、头像框、邀请码、审计、申诉。',
  },
  {
    group: 'dev',
    slug: 'oauth',
    title: 'OAuth 2.0 身份绑定系统',
    summary: '本站作为 OAuth 2.0 IdP 的完整协议与集成方式。',
  },
  {
    group: 'dev',
    slug: 'frontend-styles',
    title: '前端样式规范',
    summary: 'SCSS 分层架构、main.scss 加载顺序、样式与公共原语源码索引及工程避坑（设计主规范见 DESIGN.md）。',
  },
  {
    group: 'dev',
    slug: 'design-philosophy',
    title: '设计哲学',
    summary: '可整份转发的界面看法：相信什么、拒绝什么、怎么判断；附一页实现参照。',
  },
  {
    group: 'dev',
    slug: 'known-red',
    title: '测试与构建排障',
    summary: '常见错误的排查前提、原因与修法；结合当前日志确认，不凭历史记录跳过失败。',
  },
  {
    group: 'dev',
    slug: 'testing',
    title: '测试基建与 e2e 口径',
    summary: '两层 runner 的库隔离、e2e 单库双 project、retries 语义与顺序依赖的规避方式。',
  },
  {
    group: 'dev',
    slug: 'assets-licenses',
    title: '素材来源与许可',
    summary: '四类静态素材的生成脚本、入库与否与许可，第三方图标清单与再分发规则。',
  },
  {
    group: 'dev',
    slug: 'agent-domain-rules',
    title: '子系统修改约定',
    summary: '按任务查询权限、账目、渲染、通知和各业务模块的修改边界与实现入口。',
  },
  {
    group: 'dev',
    slug: 'instance-restore',
    title: '从 instance.zip 还原数据目录与数据库',
    summary: '灾备：从备份包还原出可运行的 instance/。',
  },
  {
    group: 'dev',
    slug: 'legacy-constraints',
    title: '历史遗留约束清单',
    summary: '哪些老东西不能删、为什么不能删。',
  },
  {
    group: 'archive',
    slug: 'archive/format-converter-implementation',
    title: '格式转换器首轮实施记录',
    summary: '本地转换器首轮选型、交付范围与历史验证。',
  },
  {
    group: 'plan',
    slug: 'plan/README',
    title: '计划与待办',
    summary: '当前工作、验收依据、待决策事项与计划交付约定。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/MVP',
    title: '互动博客初版范围与验收',
    summary: '以第 041 号档案为例，明确单文件发布、三个模块的初版能力、后续候选和验收条件。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/README',
    title: 'Blog UI、Flow Kit 与 Canvas Kit 总览',
    summary: '单文件博客的解谜样例、发布链路、组件联动与两种阅读模式。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/tooling',
    title: 'AI 创作与单文件打包规范',
    summary: 'AI 通过公开索引创作单文件 RMD，涵盖本地打包、素材引用、预览与诊断。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/blogui',
    title: 'Blog UI 页面创作设计',
    summary: '用代码修改详情页的样式、文案、数据呈现和布局，读者可随时切回原文并保留互动进度。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/flowkit',
    title: 'Flow Kit 文档与剧情设计',
    summary: '文档导航、分支与并行流程、状态共享、存档和档案示例。',
  },
  {
    group: 'plan',
    slug: 'plan/blogui/canvaskit',
    title: 'Canvas Kit 作者脚本接口规范',
    summary: '画布脚本、绘制与输入、多画布、音频、进度、事件与运行预算。',
  },
  {
    group: 'plan',
    slug: 'plan/story-rebuild-plan',
    title: '故事区重做计划',
    summary: '故事区的作品样板、内容编辑与分批出版流程。',
  },
  {
    group: 'plan',
    slug: 'plan/story-review-tooling',
    title: '故事初审与编辑工作台设计',
    summary: '故事初审、复审、作品建档与增量更新的工具设计。',
  },
  {
    group: 'plan',
    slug: 'plan/story-editorial-design',
    title: '故事编辑、美术与出版流程',
    summary: '作者确认、作品定稿、配图与出版包的设计。',
  },
  {
    group: 'archive',
    slug: 'archive/daily-quote-refactor-plan',
    title: '每日一言重构计划',
    summary: '投稿、重审、共鸣与收藏的重构设计和交付记录。',
  },
  {
    group: 'archive',
    slug: 'archive/daily-quote-repair-plan',
    title: '每日一言修复方案',
    summary: '往期回看、共鸣累计和旧记录处理的修复经过。',
  },
  {
    group: 'archive',
    slug: 'archive/craft-games-design',
    title: '手工间小游戏设计',
    summary: '织布机、剪纸与水面印花的玩法取舍与落地记录。',
  },
  {
    group: 'plan',
    slug: 'plan/yiwen-chapter-two',
    title: '异文第二章关卡设计：对读',
    summary: '镜映、实验卡与多底稿交互的关卡设计。',
  },
  {
    group: 'archive',
    slug: 'archive/editor-plan',
    title: '编辑器换代方案（Vditor → CodeMirror 6）',
    summary: '编辑器迁移的设计、阶段交付与历史验证。',
  },
  {
    group: 'archive',
    slug: 'archive/format-converter-roadmap',
    title: '格式转换器长期规划（能力版图与转换路线）',
    summary: '本地转换能力的原始规划、选型与验收设计。',
  },
  {
    group: 'plan',
    slug: 'plan/maintenance-plan',
    title: '文档核对后的维护待办',
    summary: '样式维护的核对位置与站长可见性轨迹的验收条件。',
  },
  {
    group: 'plan',
    slug: 'plan/page-transition-plan',
    title: '切页动画方案（P0–P2）',
    summary: '页面过渡的分层设计、风险与原型。',
  },
  {
    group: 'archive',
    slug: 'archive/chat-reactive-streaming-design',
    title: 'Chat ReactiveMD 渲染与机器人流式输出设计',
    summary: '讨论区正文渲染、临时 SSE 与一次性正式发布的设计。',
  },
  {
    group: 'archive',
    slug: 'archive/reactive-md-simplification-plan',
    title: 'ReactiveMD 功能与架构简化方案',
    summary: '源码编译、快照退役与迁移解耦的设计经过。',
  },
  {
    group: 'archive',
    slug: 'archive/reactive-md-unification-plan',
    title: 'ReactiveMD 全量应用与编辑器重整计划',
    summary: '统一渲染、编辑器工具栏与快照设计的历史记录。',
  },
  {
    group: 'archive',
    slug: 'archive/reactive-md-migration-plan',
    title: 'ReactiveMD 接入博客区方案（渲染器换代）',
    summary: '早期渲染器接入、引用组件与版本设计。',
  },
  {
    group: 'archive',
    slug: 'archive/test-suite-audit',
    title: '测试套件价值审计与精简清单',
    summary: '测试分层的原始审计、取舍与当时的验收记录。',
  },
  {
    group: 'dev',
    slug: 'source-header-style',
    title: '源码头注释约定',
    summary: '文件头写什么、不写什么：职责 / 唯一出口 / 改动注意留在头里，长背景抽到设计说明。',
  },
  {
    group: 'dev',
    slug: 'source-design-notes',
    title: '源码设计说明',
    summary: '从 src/lib 文件头抽出的设计背景、踩坑与取舍；当前规则仍以文件头为准。',
  },
  {
    group: 'dev',
    slug: 'market-design-notes',
    title: '练手盘设计说明',
    summary: '从 market-*.ts 文件头抽出的行情源、结算、强平与统计的设计背景。',
  },
  {
    group: 'dev',
    slug: 'src-lib-index',
    title: 'src/lib 根目录索引',
    summary: '由 npm run lib:index 生成的根目录 TS 文件清单：行数、职责与导出。',
  },
  {
    group: 'dev',
    slug: 'README',
    title: '文档索引',
    summary: '本目录的索引与互指规范（给改文档的人）。',
  },
];

/** 站外仓库地址 —— 文档正文里指向源码的链接改写到这儿（见 rewriteDocHref）。 */
export const REPO_URL = 'https://github.com/raricycms/raricy.com';
const REPO_BLOB = `${REPO_URL}/blob/main`;

const BY_SLUG = new Map(DOC_ENTRIES.map((e) => [e.slug, e]));

/** 某一组里的条目，顺序即登记顺序。 */
export function docEntriesOfGroup(group: DocGroupKey): DocEntry[] {
  return DOC_ENTRIES.filter((e) => e.group === group);
}

/** 条目 → 站内 URL。中文路径逐段转义（`/docs/guide/%E5%9B%BE...`）。 */
export const GUIDE_CANONICAL_ROUTES: Readonly<Record<string,string>> = {
  'guide/图床使用指南':'/image/guide',
  'guide/音频床使用指南':'/audio/guide',
  'guide/云剪贴板使用指南':'/clipboard/guide',
  'guide/投票箱使用指南':'/vote/guide',
  'guide/收藏夹使用指南':'/favorite/guide',
  'guide/cattca-guide':'/tool/cattca-guide',
};

export function docHref(slug: string): string {
  if (GUIDE_CANONICAL_ROUTES[slug]) return GUIDE_CANONICAL_ROUTES[slug];
  return '/docs/' + slug.split('/').map(encodeURIComponent).join('/');
}

/**
 * 标题或引用里的**段号** —— `6.4` / `五、命令清单`，认不出返回 null。
 *
 * 编号必须紧贴标题（`6.4 CSRF 中间件`），所以 `6.4` 不会误配 `6.40`：`\d+` 贪婪吃到
 * `6.40` 后要求紧跟 `[.\s、]`，命中的是空格而非行尾。
 *
 * **本函数是段号词汇的唯一实现**：渲染层（`docs-service.ts` 给标题加 id）与守卫
 *（`tests/unit/docs-xref.test.ts` 校验引用指向的节真的存在）都 import 它。
 * 曾经两边各写一份等价正则 —— 那种「两份会漂的真相源」一旦漂开，
 * 症状是**链接点了落在文档顶部**，一声不响。
 */
export function sectionKeyOf(text: string): string | null {
  return (
    /^(\d+(?:\.\d+)*)[.\s、]/.exec(text)?.[1] ??
    /^([一-龥]+、)/.exec(text)?.[1] ??
    null
  );
}

/**
 * 段号 → 标题的 `id`。
 *
 * 刻意用 `sec-` 前缀而不是 GitHub 那套 slug：段号是**已经存在**的键
 *（`sectionKeyOf` 认得它、守卫校验它），base 从它派生就不必再实现一套 slugify。
 * 也因此**别**指望 `docs/x.md#6.3` 这种 GitHub 风格锚点在站内也成立。
 *
 * ⚠️ 数字段带点（`sec-6.3`），**写 CSS / querySelector 时要转义**：
 * `#sec-6.3` 会被读成「id=sec-6 且 class=3」。浏览器按字面匹配 URL fragment，
 * 不受影响 —— 踩的只会是选择器（`[id="sec-6.3"]` 最省事）。
 */
export function docAnchor(sectionKey: string): string {
  return `sec-${sectionKey}`;
}

/** 仓库内文件的 GitHub 地址（`docs/bot/chat-bot.md` → 仓库里那一份）。 */
export function repoFileUrl(repoPath: string): string {
  return `${REPO_BLOB}/${repoPath}`;
}

/**
 * URL 段 → 登记表条目。**返回 null 就是 404**，调用方别自己拼路径。
 *
 * 查表而不是拼路径，是这一层的全部安全性所在：`params` 里可能出现
 * `..`、`%2e%2e%2f`、绝对路径等任何东西，而它们都在 `BY_SLUG` 里查不到 ——
 * 于是「越出 docs/ 读别的文件」这条路在结构上就不存在，不靠过滤字符去挡。
 */
export function findDocEntry(slug: readonly string[]): DocEntry | null {
  const parts: string[] = [];
  for (const raw of slug) {
    const seg = decodeSegment(raw);
    if (seg === null) return null;
    parts.push(seg);
  }
  if (parts.length === 0) return null;
  return BY_SLUG.get(parts.join('/')) ?? null;
}

/**
 * 一段 URL 解出它表示的名字。解不出来（或解出来带着路径分隔符）就返回 null。
 *
 * 两种输入都要吃得下：Next 给到的既可能是已解码的 `图床使用指南`，也可能是原样的
 * `%E5%9B%BE...`。多解一次对纯中文/ASCII 是无害的（`decodeURIComponent` 无副作用），
 * 所以不去猜「这一版给的是哪种」，两种都归一化到同一个键。
 *
 * 解出来含 `/` 或 `\` 的一律拒掉：`guide%2F投票箱使用指南` 能解出一个**跨越两段**的
 * 名字，那会凭空造出同一篇文档的第二个 URL。让它 404，不留这种别名。
 */
function decodeSegment(raw: string): string | null {
  let s = raw;
  try {
    s = decodeURIComponent(raw);
  } catch {
    /* 不是合法转义（例如名字里真有 %）—— 按原样处理 */
  }
  if (!s || s === '.' || s === '..' || s.includes('/') || s.includes('\\')) return null;
  return s;
}

/**
 * 把**文档正文里的一个链接**改写成站内点得开、或站外找得到的地址。
 *
 * 判据（`fromSlug` 是当前正在渲染的文档）：
 *   · 绝对路径 / 带协议 / `#锚点` → 原样返回（站内路由、外链、脚注都别动）
 *   · 相对链接按**文档在仓库里的位置**解析（`docs/<目录>/`），不是按站点 URL 解析
 *     —— 这是 markdown 的语义，也是 GitHub 上的语义，两边必须一致
 *   · 落点正好是本站登记的文档 → 站内页 `/docs/...`
 *   · 其余（源码、脚本、配置、素材）→ 仓库里的那一份
 *
 * 【为什么必须有这一步】`docs/` 里有两种真链接：`docs/guide/内容引用语法指南.md`
 * 里的相对 `.md` 链接（实测 4 处：音频床 / 表情包 ×2 / 收藏夹）与
 * `docs/frontend-styles.md` 里的 `[src/app/layout.tsx](../src/app/layout.tsx)`（1 处）。
 * 原样渲染时前者会落到 `/docs/guide/表情包使用指南.md`（404，多一个 `.md`）、后者会落到
 * `/docs/src/app/layout.tsx`（404）—— **不改写共 5 个死链，页面上没有任何报错**，
 * 只有点的人知道。GitHub 上它们是好的，所以这层改写也是「站内与仓库读同一份文档」的
 * 前提。旧相对链接继续兼容；新增站内互指按 docs/README.md 使用反引号路径。
 *
 * 越出仓库根（`../../..`）时不做猜测，原样返回 —— 那是文档自己的问题，
 * 不是这层该替它编一个地址的。
 */
export function rewriteDocHref(fromSlug: string, href: string): string {
  const raw = href.trim();
  if (!raw) return href;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(raw)) return raw; // http: mailto: 等
  if (raw.startsWith('//') || raw.startsWith('/') || raw.startsWith('#')) return raw;

  // `#锚点` / `?查询` 与路径分开处理：路径要解析、尾巴要原样带过去
  const cut = raw.search(/[#?]/);
  const target = cut >= 0 ? raw.slice(0, cut) : raw;
  const tail = cut >= 0 ? raw.slice(cut) : '';

  const fromDir = fromSlug.includes('/') ? fromSlug.slice(0, fromSlug.lastIndexOf('/')) : '';
  const repoPath = normalizeRepoPath(`docs/${fromDir}/${target}`);
  if (!repoPath) return href;

  if (repoPath.startsWith('docs/')) {
    const slug = repoPath.slice('docs/'.length).replace(/\.md$/, '');
    if (BY_SLUG.has(slug)) return docHref(slug) + tail;
  }
  return `${REPO_BLOB}/${repoPath}${tail}`;
}

/**
 * 文档正文里写的一个**反引号路径**（`` `docs/architecture.md` ``）→ 站内条目 + 地址。
 * 认不出来（不是文档、越出 `docs/`、没登记）返回 null。
 *
 * 【为什么需要它】本仓规范要求文档互指**写成反引号路径**（见 `docs/README.md`
 * 「互指怎么写」），于是它们在页面上是 `<code>` 死文本，点不动。渲染层
 *（`docs-service.ts`）拿本函数把它们变成链接 —— 写法因此不用改。
 *
 * 【解析规则】与守卫 `tests/unit/docs-xref.test.ts` 的 `candidates()` **同一优先级**：
 * 先按引用所在目录解析（兄弟优先），再回退到仓库根。
 * 两者必须一致 —— 守卫校验「这个引用指得到」，本函数决定「点下去去哪」，
 * 不一致就是「校验通过但点错地方」。
 *
 * 【两处刻意的不对称】
 *   · 本函数**不读 fs**，判据是登记表成员资格。守卫用 fs 存在性。二者在 `docs/` 下
 *     等价 —— `docs-catalog.test.ts` 强制「磁盘上每份 .md 都已登记」，两边不会分叉。
 *   · 只认 `.md`：`src/lib/rate-limit.ts` 这类源码路径**不是**文档引用，
 *     别顺手把它们也链了（真 Markdown 链接里的源码路径另有 `rewriteDocHref` 管）。
 */
export function resolveDocRef(
  fromSlug: string,
  rawPath: string
): { slug: string; href: string } | null {
  const raw = rawPath.trim();
  if (!raw || raw.startsWith('/') || raw.includes('://') || !raw.endsWith('.md')) return null;

  // 引用所在目录 —— 与 fromSlug 同一坐标系（`bot/trade-bot` → `docs/bot/`）
  const dir = fromSlug.includes('/') ? fromSlug.slice(0, fromSlug.lastIndexOf('/')) : '';
  for (const candidate of [`docs/${dir}/${raw}`, raw]) {
    const repoPath = normalizeRepoPath(candidate);
    if (!repoPath || !repoPath.startsWith('docs/')) continue;
    const slug = repoPath.slice('docs/'.length).replace(/\.md$/, '');
    if (BY_SLUG.has(slug)) return { slug, href: docHref(slug) };
  }
  return null;
}

/** 解析 `a/b/../c` 这类相对路径（相对仓库根）。越出根返回 null。 */
function normalizeRepoPath(p: string): string | null {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (out.length === 0) return null;
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return out.length > 0 ? out.join('/') : null;
}
