#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// 部署自检：定位「登录 500 / 登录不上 / CSRF 403」的具体原因。
//
// 用法（在 web-next 目录下、与线上相同的环境变量里跑）：
//   npx tsx scripts/diagnose-deploy.mjs                     # 只查本地配置与数据库
//   npx tsx scripts/diagnose-deploy.mjs --url https://你的域名  # additionally 打线上活体检查
//
// ⚠️ 必须经 tsx（或 npm run diagnose）：第 4 段动态 import 的是 src/lib 下的
//    TypeScript 源码，裸 node 在 Node 22 默认配置下加载不了 .ts。
//
// 不会修改任何数据；只读检查 + 打印结论。
// ─────────────────────────────────────────────────────────────────────────────

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const urlArg = (() => {
  const i = args.indexOf('--url');
  return i >= 0 ? args[i + 1] : null;
})();

let fail = 0;
let warn = 0;
const ok = (m) => console.log(`  \x1b[32m✓\x1b[0m ${m}`);
const bad = (m, fix) => {
  fail++;
  console.log(`  \x1b[31m✗ ${m}\x1b[0m`);
  if (fix) console.log(`     \x1b[33m→ ${fix}\x1b[0m`);
};
const wrn = (m, fix) => {
  warn++;
  console.log(`  \x1b[33m! ${m}\x1b[0m`);
  if (fix) console.log(`     → ${fix}`);
};
const head = (t) => console.log(`\n\x1b[1m${t}\x1b[0m`);

// 读 .env（不覆盖已存在的真实环境变量）
function loadEnvFile(f) {
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf-8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const k = m[1];
    let v = m[2].trim().replace(/^["']|["']$/g, '');
    if (process.env[k] === undefined) process.env[k] = v;
  }
}
for (const f of ['.env.production', '.env.local', '.env']) loadEnvFile(f);

console.log('\x1b[1m═══ web-next 部署自检 ═══\x1b[0m');

// ── 1. 必需环境变量 ─────────────────────────────────────────────────────────
// ── 0. 运行时版本 ───────────────────────────────────────────────────────────
//
// 【为什么要查】本项目是对着 Next 15 写的（package.json 锁 ^15.1.4，lockfile 锁 15.5.20）。
// 若有人手动 `npm install next@latest` 装成 Next 16，会跨大版本 —— 实际发生过：
// 线上跑出 Next 16.2.10，启动即 `TypeError: Cannot read properties of undefined (reading 'map')`，
// 且报错指向 ignore-listed frames，完全看不出根因。这类不匹配必须在自检里当场点名。
head('0. 运行时版本');
{
  // 判到 minor 而不只是 major：`reactive-md` 要求 22.12+，22.0–22.11 会被只看 major 的判据放过去，
  // 而它在**模块加载期**就炸（`reactive-md` 被 blog-excerpt.ts / reactive/compile-source.ts 静态 import，
  // 后者又被博客详情页静态 import）—— 于是自检打绿勾、部署文档也说没问题，线上却整页打不开。
  // 宁可在这里卡住。
  const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
  const nodeTooLow = nodeMajor < 22 || (nodeMajor === 22 && nodeMinor < 12);
  if (nodeTooLow) {
    bad(
      `Node ${process.versions.node} 过低（要求 ≥ 22.12）`,
      '升级 Node 到 22.12+ LTS（reactive-md 是 ESM-only 且要求 22.12；低了会在模块加载期直接抛错）'
    );
  } else {
    ok(`Node ${process.versions.node}`);
  }

  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../package.json'), 'utf-8'));
    const want = pkg.dependencies?.next ?? '';
    const wantMajor = want.match(/(\d+)/)?.[1];

    const installedPkgPath = path.resolve(import.meta.dirname, '../node_modules/next/package.json');
    if (!fs.existsSync(installedPkgPath)) {
      wrn('未找到已安装的 next（node_modules 缺失？）', '先跑 npm ci');
    } else {
      const installed = JSON.parse(fs.readFileSync(installedPkgPath, 'utf-8')).version;
      const gotMajor = installed.split('.')[0];
      if (wantMajor && gotMajor !== wantMajor) {
        bad(
          `Next 版本不匹配：已安装 ${installed}，但本项目要求 ${want}（主版本 ${wantMajor}）`,
          '跨大版本会出现各种诡异崩溃（如启动即 "Cannot read properties of undefined (reading \'map\')"）。' +
            '请跑 `npm ci`（严格按 package-lock.json 安装），不要用 npm install next@latest / npm update'
        );
      } else {
        ok(`Next ${installed}（要求 ${want}）`);
      }
    }
  } catch (e) {
    wrn(`无法核对 Next 版本：${String(e).split('\n')[0]}`);
  }
}

head('1. 环境变量');
if (!process.env.SECRET_KEY) {
  bad('SECRET_KEY 未配置 → session.ts 会抛错 → 登录必 500', '在 .env.production 填 SECRET_KEY（沿用历史生产环境的值）');
} else {
  ok(`SECRET_KEY 已配置（长度 ${process.env.SECRET_KEY.length}）`);
}
if (!process.env.DATABASE_URL) {
  bad('DATABASE_URL 未配置', '形如 DATABASE_URL="file:/abs/path/db.db?connection_limit=1&socket_timeout=30"');
} else {
  ok(`DATABASE_URL = ${process.env.DATABASE_URL.replace(/(file:)[^?]*/, '$1<路径>')}`);
}
if (process.env.ALLOWED_ORIGINS) {
  ok(`ALLOWED_ORIGINS = ${process.env.ALLOWED_ORIGINS}（反代下最稳妥）`);
} else {
  wrn('ALLOWED_ORIGINS 未配置 —— 此时依赖 nginx 透传 X-Forwarded-Host/Host',
      'nginx 未透传就会 CSRF 403。稳妥做法：ALLOWED_ORIGINS="你的域名"');
}
for (const k of ['AVATARS_DIR', 'IMAGE_UPLOAD_FOLDER', 'AUDIO_UPLOAD_FOLDER', 'STORIES_DIR']) {
  const v = process.env[k];
  if (!v) wrn(`${k} 未配置（将回退到 ./instance/...）`, '指向真实数据目录');
  else if (!fs.existsSync(v)) bad(`${k}=${v} 目录不存在`, '挂载真实数据卷');
  else ok(`${k} = ${v}`);
}

// ── 2. 数据库文件 ───────────────────────────────────────────────────────────
head('2. 数据库文件');
let dbPath = null;
if (process.env.DATABASE_URL?.startsWith('file:')) {
  const raw = process.env.DATABASE_URL.slice(5).split('?')[0];
  dbPath = path.isAbsolute(raw) ? raw : path.resolve(process.cwd(), 'prisma', raw);
  if (!fs.existsSync(dbPath)) {
    bad(`数据库文件不存在：${dbPath}`, '检查 DATABASE_URL 路径（相对路径是相对 prisma/ 目录）');
  } else {
    ok(`文件存在：${dbPath}`);
    try {
      fs.accessSync(dbPath, fs.constants.R_OK | fs.constants.W_OK);
      ok('进程可读写该文件');
    } catch {
      bad('进程对数据库文件无读写权限', 'chown/chmod 给运行 Next 的用户');
    }
    try {
      fs.accessSync(path.dirname(dbPath), fs.constants.W_OK);
      ok('所在目录可写（WAL 需要写 -wal/-shm）');
    } catch {
      bad('数据库所在目录不可写 → WAL 模式会失败', '给目录写权限');
    }
  }
}

// ── 3. 时间戳格式（登录 500 头号元凶）────────────────────────────────────────
head('3. 时间戳格式（登录 500 头号元凶）');
if (dbPath && fs.existsSync(dbPath)) {
  let PrismaClient = null;
  try {
    ({ PrismaClient } = await import('@prisma/client'));
  } catch (e) {
    wrn(`无法加载 Prisma Client：${String(e).split('\n')[0]}`, '先跑 npm run prisma:generate');
  }

  if (PrismaClient) {
    const prisma = new PrismaClient({ log: [] });
    const NORMALIZE_HINT = `对该库跑：node scripts/normalize-datetimes.mjs --source <你的库> --dest <新库>`;

    // 3.1 看真实存储类型。目标是 INTEGER（Unix 毫秒）—— 与 Prisma 自身写入格式一致。
    //     TEXT 存储即使能被 Prisma 读出，日期比较也会按 SQLite 类型序（INTEGER < TEXT）
    //     而非数值进行：gte 恒真、lt 恒假 → 发文日限额把历史文章全算成「今天」。
    try {
      const rows = await prisma.$queryRawUnsafe(
        `SELECT typeof(created_at) AS ty, CAST(created_at AS TEXT) AS v, COUNT(*) AS n
         FROM users WHERE created_at IS NOT NULL GROUP BY typeof(created_at)`
      );
      if (!rows?.length) {
        wrn('users.created_at 全为空，无法判定格式');
      } else {
        for (const r of rows) {
          const ty = String(r.ty);
          const sample = String(r.v);
          const n = Number(r.n);
          if (ty === 'integer') {
            ok(`时间戳存储为 INTEGER 毫秒（${n} 行，样例 ${sample}）—— 正确`);
          } else if (sample.includes(' ') && !sample.includes('T')) {
            bad(
              `时间戳是 SQLAlchemy 空格格式（${n} 行，样例 "${sample}"）→ Prisma 解析即抛错 → 登录 500`,
              NORMALIZE_HINT
            );
          } else {
            bad(
              `时间戳是 TEXT 存储（${n} 行，样例 "${sample}"）→ Prisma 能读但**日期比较会错**：` +
                `SQLite 跨类型比较按类型序，gte 恒真 / lt 恒假 → 发文日限额会把历史文章全算成「今天」，` +
                `历史发文 ≥20 篇的用户将永久无法发文`,
              NORMALIZE_HINT + '（新版脚本会转成 INTEGER 毫秒）'
            );
          }
        }
        if (rows.length > 1) {
          bad('同一列混存多种类型 —— 日期比较结果不可预测', NORMALIZE_HINT);
        }
      }
    } catch (e) {
      wrn(`读取 users.created_at 失败：${String(e).split('\n')[0]}`, '确认 DATABASE_URL 指向的是本项目的库');
    }

    // 3.2 真刀真枪：让 Prisma 反序列化一整行 users —— 这正是登录写回 lastLogin 时会做的事
    try {
      await prisma.user.findFirst({});
      ok('Prisma 可正常反序列化完整 users 行（登录不会因此 500）');
    } catch (e) {
      const msg = String(e).replace(/\s+/g, ' ');
      if (/Conversion failed|invalid characters/i.test(msg)) {
        bad('Prisma 反序列化 users 行报「Conversion failed / invalid characters」→ 就是时间戳格式问题，登录必 500', NORMALIZE_HINT);
      } else {
        bad(`Prisma 读取完整 users 行失败：${msg.slice(0, 160)}`, '把这条错误发出来');
      }
    }
    await prisma.$disconnect();
  }
}

// ── 4. 回调签名密钥：钥匙对不对 / 解耦进度 ───────────────────────────────────
//
// 【为什么必须查】商户的**回调签名密钥**用 Fernet 加密存在
// fish_webhook_endpoints.secret_encrypted（`src/lib/secret-box.ts`）。这批密文解不开 =
// 商户再也收不到回调，而站点这边只在投递日志里看到失败 —— **密文本身没坏、只是没了
// 钥匙**，且这是我们唯一无法自己恢复的一类数据（找不回密钥就只能让商户换密钥）。
//
// 这节查两件事：
//   ① **钥匙对不对** —— 两把都解不开就是致命项（换了密钥 / 设错了值）；
//   ② **解耦进度** —— 还有几条是 `SECRET_KEY` 封的。有 legacy **不算错**（照样能
//      解开），但「换会话密钥 = 商户回调全废」这条风险还在，`fish webhook-rekey` 可解。
//
// ⚠️ 查的是**回调密钥**，不是当年的 users.fish_api_key_encrypted —— 后者是发往
// 站外账户微服务的用户 Key，已随 migration 42 删除（历史见 docs/legacy-constraints.md §1.1）。
head('4. 回调签名密钥（钥匙对不对 / 解耦进度）');
if (dbPath && fs.existsSync(dbPath)) {
  if (process.env.FISH_ENCRYPTION_KEY) {
    ok('FISH_ENCRYPTION_KEY 已设置（新密文一律用它封）');
  } else {
    wrn(
      'FISH_ENCRYPTION_KEY 未设置：登记 / 换密钥这两条写路径会直接报错，且存量密文仍与 SECRET_KEY 绑着',
      '设一个长随机串即可。设完跑 `npm run cli -- fish webhook-rekey` 把存量搬过去，' +
        '此后 SECRET_KEY 就只是会话密钥了'
    );
  }

  // 判定逻辑走服务层那一份（fish-webhook-service 的 inspectWebhookSecret）——
  // 在这里另抄一遍「先试哪把钥匙」等于给漂移留门。
  //
  // ⚠️ 这个模块是 **TypeScript 源码**，只有经 tsx 才能加载。以前这段 import 在下面的
  // 大 try 里，加载失败会被吞成一句 wrn —— 于是按旧文件头用裸 node 跑时，「唯一不可逆
  // 的那一项」静默降级，其余段落全绿时脚本仍退出 0。加载失败必须是致命项。
  let inspectWebhookSecret;
  try {
    ({ inspectWebhookSecret } = await import('../src/lib/fish-webhook-service.ts'));
  } catch (e) {
    bad(
      `无法加载服务层密钥判定（${String(e).replace(/\s+/g, ' ').slice(0, 160)}）`,
      '第 4 段要 import src/lib 的 .ts，必须用 `npx tsx scripts/diagnose-deploy.mjs`（或 npm run diagnose）跑'
    );
  }

  try {
    const { PrismaClient } = await import('@prisma/client');
    const prisma = new PrismaClient({ log: [] });
    try {
      // 全表逐条判 —— 「登记过回调地址」的账号量级是个位数，抽样反而漏掉坏的那条。
      // 列名以迁移 16 为准：这张表的主键是 user_id，**没有 id 列**
      //（曾经这里写的是 `SELECT id, …`，于是每次都抛错、被下面的 catch 吞成一句警告，
      //  这条「上线前必查」的闸门实际从未执行过）。
      const rows = await prisma.$queryRawUnsafe(
        `SELECT user_id AS uid, secret_encrypted AS ct FROM fish_webhook_endpoints
         WHERE secret_encrypted IS NOT NULL AND secret_encrypted != ''`
      );
      if (!rows?.length) {
        wrn(
          '库里没有任何回调签名密钥 —— 无法验证钥匙对不对',
          '没登记过回调地址就是这样的；等第一个商户登记之后再看'
        );
      } else if (!inspectWebhookSecret) {
        // 上面已经报过致命项（import 失败）；这里不再打 ✓，避免「看起来验过了」。
      } else {
        const count = { current: 0, legacy: 0, unreadable: 0 };
        for (const r of rows) count[inspectWebhookSecret(String(r.ct))]++;

        if (count.unreadable > 0) {
          bad(
            `${count.unreadable}/${rows.length} 条密文两把钥匙都解不开 —— 那几家商户的回调一直在失败`,
            '钥匙不对（换过 SECRET_KEY，或 FISH_ENCRYPTION_KEY 设成了别的值）。' +
              '密文没坏：找回当年加密用的那把密钥设回 SECRET_KEY 即可；找不回就只能让商户换密钥'
          );
        }
        if (count.legacy > 0) {
          wrn(
            `${count.legacy}/${rows.length} 条还是 SECRET_KEY 封的（解得开，但 SECRET_KEY 换不得）`,
            '它们就是「轮换会话密钥 = 商户收不到回调」这条不可逆风险的来源。' +
              '设好 FISH_ENCRYPTION_KEY 后跑一次 `npm run cli -- fish webhook-rekey` 解耦（可重复跑）'
          );
        }
        if (count.current === rows.length) {
          ok(`全部 ${rows.length} 条都是 FISH_ENCRYPTION_KEY 封的 —— 与 SECRET_KEY 已无关`);
        }
      }
    } finally {
      await prisma.$disconnect();
    }
  } catch (e) {
    // 打**全**：Prisma 的错误正文在第二行，只取第一行会剩下一个光秃秃的类名
    //（这正是这条闸门坏了很久却没人看出来的原因）。
    wrn(`无法验证密钥：${String(e).replace(/\s+/g, ' ').slice(0, 200)}`);
  }
} else {
  wrn('没有可读的数据库，跳过密钥验证');
}

// ── 5. 画报的中文字体 ───────────────────────────────────────────────────────
//
// 画报 / 收款码是服务端用 sharp（librsvg + fontconfig）把 SVG 光栅化成 PNG 的。
// **服务器缺中文字体时，整张画报的文字会变成一排豆腐块** —— 而二维码完全正常
// （它是矢量矩形，不走字体），所以图能生成、能扫，只有字是方框。这种「半坏」
// 状态最难被发现：接口 200、图也有，没人会去看第二眼。
//
// 探针原理：拿「聪明山」与私用区三个码位（U+E000/E001/E002，正常字体里**必然**
// 没有字形）各渲一张图。字体缺失时两组都会走 .notdef（同一个豆腐块），
// 两张图逐像素相同；字体存在时「聪明山」是三个不同的字形，必然不同。
head('5. 画报中文字体（sharp → librsvg → fontconfig）');
try {
  const { default: sharp } = await import('sharp');
  const probe = (text) =>
    sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="60">' +
          '<text x="10" y="46" font-size="40" ' +
          "font-family=\"'Noto Sans SC','Source Han Sans SC','WenQuanYi Micro Hei','Microsoft YaHei',sans-serif\">" +
          `${text}</text></svg>`,
        'utf8'
      ),
      { density: 72 }
    )
      .png()
      .toBuffer();

  const [cjk, tofu] = await Promise.all([
    probe('聪明山'),
    probe(String.fromCharCode(0xe000, 0xe001, 0xe002)),
  ]);

  if (cjk.equals(tofu)) {
    wrn(
      '画报的中文大概率渲染成豆腐块（找不到中文字体）',
      'Debian/Ubuntu：apt install fonts-noto-cjk；RHEL/CentOS：yum install google-noto-sans-cjk-fonts。' +
        '装完重启服务。注意二维码不受影响，所以只看图「能不能扫」是发现不了的。'
    );
  } else {
    ok('中文字体可用（画报文字能正常渲染）');
  }
} catch (e) {
  wrn(`中文字体探针跳过：${String(e).split('\n')[0]}`, 'sharp 不可用？先在项目目录跑 npm ci');
}

// ── 6. 练手盘的行情源可达性 ──────────────────────────────────────────────────
//
// /fish/trade（鱼干练手盘）的成交价是**下单那一刻**向行情源现取的，拉不到就拒单。
// 所以这条出口不通时，那个页面会一直显示「行情暂不可用」、买卖按钮点不动 ——
// 站点其余部分完全正常，属于和「缺中文字体」同一类的「半坏」状态。
//
// 【为什么值得单独探一次】生产服务器是**阿里云大陆**，而墙对这类域名的策略是
// 会变的：今天通的域名明天可能被投毒（实测 api.binance.com 解析到 Facebook 的段、
// www.okx.com 解析到北大 IP）。开发机上通不代表这台通，而它挂掉时**不会报错**，
// 只会静默地没人能下单。
//
// 【不通怎么办】不用改代码 —— 换 MARKET_PRICE_BASE_URL 即可（api.gateio.ws 实测
// 在墙内也可达），换完重启服务。
head('6. 练手盘的行情源（/fish/trade 的成交价从这里现取）');
try {
  const base = (process.env.MARKET_PRICE_BASE_URL || 'https://data-api.binance.vision')
    .trim()
    .replace(/\/+$/, '');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  let res;
  try {
    res = await fetch(`${base}/api/v3/time`, { signal: ctrl.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) {
    const body = await res.json().catch(() => null);
    if (body && typeof body.serverTime === 'number') {
      ok(`行情源可达（${base}）`);
    } else {
      wrn(
        `行情源返回了 200 但不是预期的形状（${base}）`,
        '可能被中间人/劫持页接管了。换 MARKET_PRICE_BASE_URL 指向别的源再重启服务。'
      );
    }
  } else {
    wrn(
      `行情源返回 ${res.status}（${base}）`,
      '练手盘会一直显示「行情暂不可用」、无法下单（站点其余部分不受影响）。' +
        '换 MARKET_PRICE_BASE_URL（可试 https://api.gateio.ws）再重启服务。'
    );
  }
} catch (e) {
  wrn(
    `行情源不可达（${String(e).split('\n')[0]}）`,
    '练手盘会一直显示「行情暂不可用」、无法下单（站点其余部分不受影响）。' +
      '这是墙内服务器的常见状态 —— 换 MARKET_PRICE_BASE_URL（可试 https://api.gateio.ws）再重启服务。'
  );
}

// ── 7. 线上活体检查 ─────────────────────────────────────────────────────────
if (urlArg) {
  head(`7. 线上活体检查（${urlArg}）`);
  const base = urlArg.replace(/\/$/, '');
  const isHttps = base.startsWith('https://');
  if (!isHttps) {
    bad('站点走的是 HTTP（非 HTTPS）→ 生产模式下会话 cookie 带 Secure 标记，浏览器会丢弃它',
        '表现正是「登录接口返回 200 但就是登不进去」。要么上 TLS（推荐），要么见下方说明改 cookie secure 策略');
  } else {
    ok('站点是 HTTPS（Secure cookie 可正常下发）');
  }
  const origin = new URL(base).origin;
  try {
    // 4.1 CSRF 是否放行
    const r = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ username: '__diagnose_nobody__', password: 'x' }),
    });
    const text = await r.text();
    if (r.status === 403 && text.includes('CSRF')) {
      bad('CSRF 中间件仍在拦截正常请求（403）',
          '① 确认已部署最新代码（含 X-Forwarded-Host 修复）②配 ALLOWED_ORIGINS ③nginx 加 proxy_set_header X-Forwarded-Host $host');
    } else if (r.status === 500) {
      bad(`登录接口 500：${text.slice(0, 200)}`, '看服务端日志堆栈；多半是时间戳或 SECRET_KEY');
    } else if (r.status === 401) {
      ok('登录接口正常（401 = 已通过 CSRF，进到密码校验逻辑）');
    } else {
      wrn(`登录接口返回 ${r.status}：${text.slice(0, 160)}`);
    }
    // 4.2 Set-Cookie 属性
    const sc = r.headers.get('set-cookie');
    if (sc) console.log(`     Set-Cookie: ${sc.slice(0, 120)}`);
  } catch (e) {
    bad(`无法访问 ${base}：${String(e).split('\n')[0]}`, '检查站点是否在跑、防火墙、域名解析');
  }
}

// ── 汇总 ────────────────────────────────────────────────────────────────────
console.log(`\n\x1b[1m═══ 结论 ═══\x1b[0m`);
if (fail === 0 && warn === 0) console.log('  \x1b[32m全部通过\x1b[0m');
else console.log(`  \x1b[31m${fail} 个致命问题\x1b[0m，\x1b[33m${warn} 个警告\x1b[0m（按上面的 → 提示处理）`);
console.log('  仍无法定位时，请把服务端日志堆栈发出来：pm2 logs / journalctl -u <service> / 前台 npm start\n');
process.exit(fail > 0 ? 1 : 0);
