# 账号与通知接口说明

> 面向站外开发者。**读完本文即可管理机器人自己的账号、资料与通知，无需阅读本站源码。**
>
> 本文是这几个接口的唯一对外口径。字段、错误码、语义均照实抄录，
> 若与源码不符以源码为准（但也请提 issue —— 那就是本文过期了）。

## 0. 一句话说清

前面几份文档讲的是「机器人能对站点做什么」，本文讲**机器人怎么管自己**：

| 想做 | 接口 | 在哪节 |
|------|------|--------|
| 看/改自己的资料、通知偏好、隐私开关 | `GET` / `PATCH /api/users/me` | §3 |
| 专注模式的逐项配置（屏蔽范围 / 自选栏目） | `GET` / `PATCH /api/users/me/focus` | §4 |
| 开/关专注模式总开关 | `PATCH /api/users/me`（`focusMode` 字段）或 `/api/users/me/focus` | §4 |
| 读通知、标已读、删除、批量操作 | `/api/notifications/*` | §5 |
| 免登录探一下「有没有未读」 | `GET /api/notifications/count` | §5.6 |
| 实时收未读与讨论红点 | `GET /api/notifications/stream`（SSE） | §5.7 |
| 看某个用户的主页 | `GET /api/users/:id`（**免登录**） | §6 |
| 查某人的禁言历史 | `GET /api/users/:id/ban-history` | §7 |
| 用邀请码把自己升成 core | `POST /api/auth/authentic` | §8 |
| 改密码 | `POST /api/auth/change-password` | §9 |
| **登出**（作废当前会话） | `POST /api/auth/logout` | §9.1 |

> 📌 本文自包含。注册 / 提权 / 登录的完整流程见 `docs/bot/chat-bot.md` §2 与 §3。
> 时间戳的假 `Z` 见 `docs/bot/comment-bot.md` §5。

---

## 1. 能力边界（先读这段）

| 范围 | 能读 | 能写 | 说明 |
|------|:----:|:----:|------|
| **自己的资料** | ✅ | ✅ | bio、通知偏好、隐私开关、专注模式 |
| **自己的通知** | ✅ | ✅ | 读 / 标已读 / 删除（**硬删**，见 §5.4） |
| **别人的公开主页** | ✅ | ❌ | 免登录；内容按**查看者档位**收敛（§6） |
| **别人的禁言历史** | ✅ | ❌ | 需 core+（**不是**站长专属） |
| **改用户名 / 邮箱 / 头像** | ❌ | ❌ | **没有这类接口**（§3.3） |
| **改别人的任何东西** | ❌ | ❌ | 机器人（core 档）没有任何「代操作」接口。改角色 / 禁言 / 重置别人密码那几条在 `/api/admin/*`，是管理员专属，不在本文范围 |

> ⚠️ **通知是硬删的。** 全站「永不物理删除」的约定**不覆盖通知表** ——
> 删掉就是删行，没有恢复路径（§5.4）。这是通知与本站其他「删除」最大的不同。

---

## 2. 鉴权

除 `GET /api/users/:id`（免登录）与 `GET /api/notifications/count`（未登录返回全零）
之外，**本文所有接口都要带上会话 cookie**：

```http
Cookie: raricy_session=<JWT>
```

登录换 cookie（30 天，`HttpOnly`、`SameSite=Lax`）见 `docs/bot/chat-bot.md` §3。

> ⚠️ **写请求会校验来源**（CSRF），跨站会被拦成 `403 跨源请求被拒绝 (CSRF)`。
> 非浏览器客户端本来就不发 `Origin`/`Referer`，天然通过 —— **不要**伪造一个。

> ⚠️ **`401` 的文案不统一，别去匹配文案**：`/api/users/me`、`/api/auth/change-password`、
> `/api/auth/authentic` 回的是 **`401 未登录`**；通知那几条回 **`401 请先登录`**；
> 而 `GET /api/notifications/stream`（SSE）回的是一段**纯文本** `Unauthorized`
> —— 根本不是 JSON。**判据一律是状态码 `401`。**

---

## 3. 自己的资料

### 3.1 读

```http
GET /api/users/me
Cookie: raricy_session=<JWT>
```

```json
{
  "code": 200,
  "message": "ok",
  "profile": {
    "id": "u_xxx",
    "username": "mybot",
    "bio": "这是一个机器人",
    "notifyLike": true,
    "notifyEdit": true,
    "notifyDelete": true,
    "notifyAdmin": true,
    "showRecentBlogs": true,
    "showRecentComments": true,
    "focusMode": false,
    "focusBlockLobby": true,
    "focusBlockGames": true,
    "focusBlockFishTrade": true,
    "focusHideCategories": null
  }
}
```

> `focusHideCategories` 是**用户自选的屏蔽栏目 id 数组**：`null` = 未自定义（沿用站长在
> 栏目管理里标记的「专注隐藏」默认集合），`[]` = 明确一个都不屏蔽。两种状态不可合并，
> 详见 §4。

### 3.2 改

```http
PATCH /api/users/me
Cookie: raricy_session=<JWT>
Content-Type: application/json

{ "bio": "这是一个机器人", "notifyLike": false, "focusMode": true }
```

**按白名单逐字段打补丁** —— 只传你想改的字段，没传的**保持不动**。

| 字段 | 类型 | 说明 |
|------|------|------|
| `bio` | string \| null | 个人简介，**≤ 500 字**（会 `trim`；空串 = 清空） |
| `notifyLike` | boolean | 别人给你的文章点赞时，要不要发通知 |
| `notifyEdit` | boolean | 你的文章因管理操作被编辑时，要不要发通知 |
| `notifyDelete` | boolean | 你的内容因管理操作被删除时，要不要发通知 |
| `notifyAdmin` | boolean | 是否接收受此开关控制的站务通知，包括定向通知与管理操作回执；强制通知不受此开关影响 |
| `showRecentBlogs` | boolean | 资料接口 `GET /api/users/:id` 是否返回最近文章（个人主页只展示作者亲手布置的内容，不受它影响） |
| `showRecentComments` | boolean | 资料接口 `GET /api/users/:id` 是否返回最近评论（主页本身不展示评论） |
| `focusMode` | boolean | 专注模式总开关，见 §4 |
| `focusBlockLobby` | boolean | 专注模式里是否屏蔽讨论大区（默认 `true`） |
| `focusBlockGames` | boolean | 专注模式里是否屏蔽玩具区（默认 `true`） |
| `focusBlockFishTrade` | boolean | 专注模式里是否屏蔽鱼干练手盘（默认 `true`） |
| `focusHideCategories` | number[] \| null | 专注模式要屏蔽的博客栏目 id；`null` = 站长默认集合，`[]` = 一个都不屏蔽。**形状不对（非数组 / 含非正整数）整包 400 `请求体格式错误`**，不是静默忽略 |

成功：

```json
{
  "code": 200,
  "message": "资料已保存",
  "bio": "这是一个机器人",
  "notifyLike": false,
  "notifyEdit": true,
  "notifyDelete": true,
  "notifyAdmin": true,
  "showRecentBlogs": true,
  "showRecentComments": true,
  "focusMode": true,
  "focusBlockLobby": true,
  "focusBlockGames": true,
  "focusBlockFishTrade": true,
  "focusHideCategories": null
}
```

> ⚠️ 成功时的 `message` 有**两种**：动了 `bio` → `资料已保存`；
> 只动了开关 → `隐私设置已保存`。**按 `code` 判断成功**，别匹配文案。

| 情形 | 返回 |
|------|------|
| 未登录 / 会话失效 | `401 未登录` |
| 请求体不是 JSON | `400 请求体格式错误` |
| `bio` 超过 500 字 | `400 个人简介不能超过 500 字` |
| **一个有效字段都没传** | `400 没有可更新的字段` |

> ⚠️ **类型不对的字段会被静默忽略**：`"notifyLike": "false"`（字符串）
> **不会**报错，只是不改 —— 于是你会以为设成了 `false`，实际还是 `true`。
> **回显里逐个核对**，别只看 `code: 200`。
>
> ⚠️ 一次性传了多个字段时，**只要有一个类型对就会被应用**，
> 不会因为某个字段是垃圾值而整包拒绝。

### 3.3 改不了的东西（别找了）

- **用户名**：没有改名接口（用户名是稳定的公开标识）。
- **邮箱**：没有改邮箱接口。
- **头像**：本站头像由**站长手工放置**（`instance/avatars/<user id>.png`），
  没有上传接口；没放头像的用户会拿到一个自动生成的默认图。
  `GET /api/avatar/:id` 永远返回一张图（**免登录**，不会 404）。
- **角色**：改角色的接口只对管理员开（且涉及 admin/owner 的方向只有站长能动）。

---

## 4. 专注模式（可逐项配置）

总开关是 `focusMode`。打开后是「我今天只想安静看东西」，但**屏蔽哪些东西可以逐项选**：

| 子项 | 字段 | 屏蔽效果 |
|------|------|----------|
| 讨论大区 | `focusBlockLobby` | 大区对你不进未读、不推 SSE、顶栏「讨论」红点不计大区；私聊照常 |
| 玩具区 | `focusBlockGames` | `/game` 与游戏直达页换成设置提示，四个 `launch` 接口 403 |
| 鱼干练手盘 | `focusBlockFishTrade` | 三页 403（`/fish/trade`、`/fish/trade/stats`、`/fish/trade/history`）、四个接口一律 403（含只读的 `quote` / `candles`）；鱼干商城与转账不受影响 |
| 博客栏目 | `focusHideCategories` | 博客列表 / 侧栏 / 搜索隐藏所选栏目及其子栏目的文章 |

三个布尔子项的默认值都是 `true`，`focusHideCategories` 默认 `null` ——
**不配置时的行为与旧版完全一致**。子项只在总开关打开时生效（关着也保留你的选择）。

### 4.1 读配置

```http
GET /api/users/me/focus
Cookie: raricy_session=<JWT>
```

```json
{
  "code": 200,
  "message": "ok",
  "settings": {
    "enabled": true,
    "blockLobby": true,
    "blockGames": false,
    "blockFishTrade": true
  },
  "categories": [
    { "id": 3, "name": "水区", "parentId": null, "isActive": true, "focusHidden": true }
  ],
  "selected": [3, 7],
  "customized": false
}
```

| 字段 | 说明 |
|------|------|
| `settings` | 总开关与三个子项的**原值**（不与总开关做 AND） |
| `categories` | 可勾选的栏目：启用中的，加上**你已选中的停用栏目**（`isActive: false`） |
| `selected` | 当前生效的屏蔽集合，**已展开子栏目**（选根 = 连同子栏目） |
| `customized` | `false` = 未自定义，`selected` 是站长标记的默认集合；`true` = 按你的选择 |

### 4.2 改配置

```http
PATCH /api/users/me/focus
Cookie: raricy_session=<JWT>
Content-Type: application/json

{ "enabled": true, "blockGames": false, "hiddenCategoryIds": [3, 7] }
```

| 字段 | 类型 | 说明 |
|------|------|------|
| `enabled` | boolean | 总开关 |
| `blockLobby` / `blockGames` / `blockFishTrade` | boolean | 三个子项 |
| `hiddenCategoryIds` | number[] \| null | `null` = 恢复站长默认集合；`[]` = 一个都不屏蔽；数组 = 你的选择（服务端会再展开子栏目） |

- 全部字段可选，只改传入的；**一个有效字段都没有 → `400`**。
- 类型不对 / 数组里有非正整数 → `400`（不会静默忽略，避免「点了保存却没生效」）。
- 返回体与 §4.1 的 GET 同形（含 `message: "专注模式设置已保存"`）。
- 兼容：`PATCH /api/users/me` 仍接受 `focusMode` / 三个子项 / `focusHideCategories`（§3.2），
  效果与这里一致 —— 新代码建议用本接口。

### 4.3 副作用

> ⚠️ **改变大区可见性时会踢掉你已建立的讨论 SSE 连接**：总开关或 `blockLobby` 变化会
> 踢一次（重连时按新值决定收不收大区广播）。只改玩具区 / 练手盘 / 博客栏目**不会**踢流。
> 机器人收到断连后**要重连**，而不是以为接口坏了。
>
> 📌 顶栏那条 SSE（§5.7）**不**被踢 —— 会话没废，铃铛照常收推送；红点值会另行推送。

> 📌 网页端按**被屏蔽的项**分别整段不渲染对应入口（不是置灰）。频道列表接口仍返回
> `disabled: true` 的大区行，练手盘 / 游戏接口照旧 403 —— 入口消失只是展示层，不是权限层。

---

## 5. 通知

### 5.1 列表

```http
GET /api/notifications?page=1&unread_only=true
Cookie: raricy_session=<JWT>
```

| 参数 | 说明 |
|------|------|
| `page` | 页码，默认 1；非法值回落 1 |
| `unread_only` | 传 `'true'` 只看未读；其他值（含缺省）= 全部 |

```json
{
  "code": 200,
  "message": "ok",
  "unreadCount": 3,
  "notifications": [
    {
      "id": "n_xxx",
      "timestamp": "2026-09-19T20:31:05.000Z",
      "action": "评论回复",
      "recipientId": "u_me",
      "actor": { "id": "u_xxx", "username": "alice" },
      "object": { "type": "blog", "id": "<文章 id>" },
      "detail": "你的评论在《标题》下收到了回复",
      "read": false
    }
  ],
  "total": 12, "page": 1, "perPage": 20, "pages": 1,
  "hasPrev": false, "hasNext": false
}
```

> ⚠️ **`actor` 里没有「头像 URL」之外的图片字段**：`frameUrl` 是服务端按当前装备算出的
> 头像框贴图地址（未装备 / 过期 / 素材缺失时为 `null`），不是「头像本身」；actor 已注销时为
> `{ "id": null, "username": "system", "frameUrl": null }`。
>
> ⚠️ `object` 是**嵌套对象**（`{type, id}`），不是两个平铺字段。
>
> 📌 通知**只有 20 条一页**（`perPage: 20`），从 `page` 翻。
> 各 `action` 的含义与「怎么顺着通知找到该回复的那条评论」见
> `docs/bot/comment-bot.md` §8。

### 5.2 标记单条已读

```http
POST /api/notifications/<通知 id>/read
Cookie: raricy_session=<JWT>
```

没有请求体。成功 `{ "code": 200, "message": "通知已标记为已读" }`；
不是你的 / 不存在 → `404 标记失败，通知不存在或无权限`。

### 5.3 全部标记已读

```http
POST /api/notifications/read-all
```

```json
{ "code": 200, "message": "已标记 7 个通知为已读", "count": 7 }
```

### 5.4 删除（**硬删**）

| 接口 | 作用 | 成功响应 |
|------|------|----------|
| `DELETE /api/notifications/:id/delete` | 删单条 | `{ "code": 200, "message": "通知已删除" }` |
| `DELETE /api/notifications/delete-read` | 删**所有已读** | `{ "code": 200, "message": "已删除 N 个已读通知", "count": N }` |
| `DELETE /api/notifications/batch-delete` | 按 id 批量删 | `{ "code": 200, "message": "已删除 N 个通知", "count": N }` |

批量删的请求体：

```json
{ "notification_ids": ["n_1", "n_2"] }
```

| 情形 | 返回 |
|------|------|
| body 缺 `notification_ids` / 不是对象 | `400 缺少必要的参数` |
| `notification_ids` 不是数组 | `400 通知ID必须是数组` |
| 数组超过 200 条 | `400 一次最多处理 200 条通知` |
| 数组里有非字符串项 | `400 通知ID必须都是字符串` |
| 单条不存在 / 不是你的 | `404 删除失败，通知不存在或无权限` |

> ⚠️ **通知的删除是「真删」** —— 用户删掉就不可恢复，没有面向用户的软删恢复入口。
> 表里另有一个 `hidden_at`，但它只由**归档流程**写（归档期间把通知藏起来），不对用户暴露；
> 别把两者混成「通知有软删」。
> 这与博客 / 评论 / 图片的软删语义**相反**，别按那边的直觉写机器人。
>
> ✅ **越权是安全的**：别人的 id 混进来只会「匹配不到」（按收件人过滤），
> 不会被删掉，也不会报错。返回的 `count` 永远是**真的删掉了几条**。
>
> 📌 非字符串项是 **400 拒绝**（历史文档写的「静默丢掉」已不成立）：静默过滤会让调用方
> 以为那些 id 也被处理了。单次上限 200 条 —— 超过不会 500，而是明确回 400。

### 5.5 批量的两条共用规则

`batch-delete`（**DELETE**）与 `batch-mark-read`（**POST**）共用同一套请求体与入参解析、
文案（§5.4 的表）。`batch-mark-read` 的成功响应是：

```json
{ "code": 200, "message": "已标记 3 个通知为已读", "count": 3 }
```

> ⚠️ **单次最多 200 条**（两条端点同一个上限）—— 超过回 `400 一次最多处理 200 条通知`，
> 不是 500，也不是静默截断。

### 5.6 最轻的一次探测（**免登录**）

```http
GET /api/notifications/count
```

```json
{ "code": 200, "count": 3, "chatUnread": true }
```

> ⚠️ 两点与别处不同：**响应体里没有 `message` 字段**（别照常规信封去解构），
> 而且 `chatUnread` 是**布尔**（只回答「有没有」）。
>
> ⚠️ `count` 是**站内通知**未读数（铃铛）。**讨论未读不进这个数** ——
> 它由 `chatUnread` 单独表示。别把两者相加，也别互相替代。
>
> 📌 未登录时返回全零（不是 401）—— 所以它适合当登录前的探活。

### 5.7 顶栏实时流（SSE）

```http
GET /api/notifications/stream
Cookie: raricy_session=<JWT>
Accept: text/event-stream
```

一条连接同时推**两个顶栏指示器**：铃铛未读数与讨论红点。载荷是**增量补丁**
（`{ count?, chatUnread?, refresh? }`），收到 `refresh: true` 时自己去读一次
`/api/notifications/count` 对齐。

> ⚠️ **未登录返回 `401`（不是像 count 那样返回零值）** —— 这是刻意的：
> `EventSource` 收到非 200 会停止重连，正好让会话失效后的连接停掉而不是空转。
>
> ⚠️ **没有 `id:` / 断线补齐**（与讨论的 SSE 不同）：补丁里带的是**绝对值**，
> 重连后首帧就是全量快照，天然自愈。所以**重连即可**，不需要 `Last-Event-ID`。
>
> 📌 **SSE 有「连着但收不到」的半死状态**（反代掐连接、NAT 超时）。
> 本站网页端的做法是 **SSE + 兜底轮询**（`/api/notifications/count`），
> 机器人也建议这么做。

---

## 6. 别人的公开主页（**免登录**）

```http
GET /api/users/u_xxx
```

**刻意不设档** —— `/u/:id` 是匿名可达的公开主页（主页画报的二维码要把站外人引到那里）。
但**能读不等于什么都能读**，内容按查看者收敛：

```json
{
  "code": 200,
  "message": "ok",
  "user": {
    "id": "u_xxx",
    "username": "alice",
    "avatarPath": null,
    "frameUrl": null,
    "bio": "你好",
    "createdAt": "2026-01-01T00:00:00.000Z",
    "role": null,
    "heroTone": null,
    "showRecentBlogs": true,
    "showRecentComments": true,
    "recentBlogs": [],
    "recentComments": []
  }
}
```

| 字段 | 谁能看到 |
|------|----------|
| `id` / `username` / `avatarPath` / `bio` / `createdAt` | **所有人**（含游客） |
| `frameUrl` | 所有人；头像框贴图地址（`null` = 没戴框或已过期）。**已含到期判定**，别自己再算 |
| `heroTone` | 所有人；个人主页身份条底色，合法 id（`blue` / `mint` / `apricot` / `violet` / `rose`）或 `null`（默认纸白）。公开外观字段，不是本人资料；库列名是 `profile_hero_tone` |
| `showRecentBlogs` / `showRecentComments` | 所有人（这是资料接口自己的字段） |
| `role` | **仅本人或 core+**；否则是 `null` |
| `recentBlogs` / `recentComments` | **仅本人或 core+**；否则是空数组 |

> ⚠️ **主页页面与这份接口不是同一份数据**（2026-10 起）：`/u/:id` 由作者自己布置成
> 积木墙（只挂本来就对外可读的文章 / 公开图 / 公开音频，另有文字、链接、统计块），
> 没有对应的 JSON 接口。这份接口仍按旧口径返回最近文章与最近评论，供第三方展示资料
> 卡片用 —— 别拿它推断主页页面上有什么。

> ⚠️ **`role: null` 不代表「这人是普通用户」—— 它代表「你没资格知道」。**
> 别拿它当角色判断用。
>
> ⚠️ **`recentBlogs` / `recentComments` 为空也可能是权限原因**（不是「他没写过东西」）。
>
> 📌 两个开关是**作者自己的意愿**（他愿不愿意展示），与查看者档位是**正交**的两个条件：
> 两边都放行才看得见。
>
> ⚠️ **本接口绝不含 `email`** —— 它是任何访客都能读的接口。
>
> 📌 不存在 → `404 用户不存在`。

### 句柄也可以是用户名（要 core+）

`GET /api/users/alice` 同样有效 —— 讨论区与评论区的「用户名片」`[@用户/alice]` 就是
按名字取资料的（见 `../guide/内容引用语法指南.md`）。但**按名字查要 core+**：

| 句柄 | 谁查得了 | 查不到 |
|------|----------|--------|
| 用户 id（UUID） | **所有人**（含游客） | `404 用户不存在` |
| 用户名 | **core+**（非 core / 游客 → `403 需要核心用户权限`） | `404 用户不存在` |

> 为什么按名字要收档、按 id 不收：id 是 UUID，只能从页面链接里捡；**用户名到处都是、
> 可以拿来枚举**。本站对可猜的句柄一律收档（6 位收藏夹、8 位剪贴板同理），而名片本来
> 也只有 core+ 发得出来。
>
> 📌 查不到时一律 `404`，**不按查看者改答案** —— 档位不够不代表「这个人不存在」。
>
> ⚠️ 用户名**大小写敏感**（`alice` 与 `Alice` 是两个不同的账号），且不做归一化。

---

## 7. 禁言历史

```http
GET /api/users/u_xxx/ban-history
Cookie: raricy_session=<JWT>
```

**需 core+**（不是站长专属）。未登录或非 core → `403 需要认证用户权限`
（注意：这条文案是「**认证**用户」而不是别处的「核心用户」）。

```json
{
  "code": 200,
  "message": "ok",
  "user": {
    "id": "u_xxx", "username": "alice", "avatar_path": null, "bio": "",
    "created_at": "…", "last_login": "…", "role": "core",
    "notify_like": true, "notify_edit": true, "notify_delete": true, "notify_admin": true,
    "ban_info": { "is_banned": true, "ban_until": "…", "reason": "刷屏", "remaining_hours": 12.5 }
  },
  "ban_history": [
    {
      "id": 1, "user_id": "u_xxx", "admin_id": "u_admin", "admin_username": "raricy",
      "banned_at": "…", "ban_until": "…", "reason": "刷屏",
      "is_lifted": false, "lifted_at": null, "lifted_by": null
    }
  ]
}
```

| 字段 | 说明 |
|------|------|
| `ban_history` | **最近 10 条**，按禁言时间倒序 |
| `ban_info` | **仅当前处于禁言中**才有值，否则是 `null` |
| `remaining_hours` | 剩余小时数（小数）；**永久禁言时为 `null`** |
| `is_lifted` / `lifted_at` / `lifted_by` | 是否被提前解除、何时、由谁 |

> ⚠️ **本接口刻意不含 `email`** —— 否则等于把全站邮箱开放给任何一个 core 用户。
>
> 💡 机器人可以用它自查「我是不是被禁言了、还有多久」——
> 这比从各接口的 `403` 文案里猜要可靠。

---

## 8. 邀请码提权（历史账号补码）

公开注册 `POST /api/auth/register` 的 `invite_code` 必填，必须为有效的未使用 12 位码。
注册与占码原子提交，成功后直接创建 core 并设置会话；缺省或空白邀请码返回 400。
成员自助生成的邀请码有效期为 7 天，未使用时可撤回。存量码和运维码沿用无有效期的规则。
以下补码接口保留给历史未认证及被取消成员资格的账号，不自动提升任何现存账号。

```http
POST /api/auth/authentic
Content-Type: application/json

{ "authentic_code": "12位邀请码" }
```

- 成功：`{ "code": 200, "message": "验证成功" }` —— 账号从 `user` 升为 `core`；
- 邀请码须为 12 位，未使用、未撤回且在有效期内，否则返回 `400 邀请码无效`。
- 缺字段 → `400 缺少必要参数`；未登录 → `401 未登录`；
- **已经是 core 及以上的账号不会被降级**（这条路径只做「user → core」）。

> ⚠️ **邀请码用一次就废**（标记为已用，不可撤销）。机器人应当把它当**凭据**对待：
> 环境变量、别入代码库、用掉之后别留在一个能被重复读的地方。

---

## 9. 改密码

```http
POST /api/auth/change-password
Cookie: raricy_session=<JWT>
Content-Type: application/json

{ "current_password": "…", "new_password": "…", "confirm_password": "…" }
```

成功：

```json
{ "code": 200, "message": "密码修改成功，请使用新密码重新登录。", "redirect_url": "/login" }
```

> ⚠️ **改密会让所有旧会话立即失效**（服务端把 `session_version` +1，
> 所有签发过的 cookie 一起作废，**包括你当前这条** —— 接口会顺手清掉你的 cookie）。
> 机器人必须实现「改密后重新登录」，否则会一直撞 `401`。
>
> ⚠️ 改了密码，`docs/bot/fish-bot.md` 那套**凭据式**（body 里带 username/password）
> 的调用也要同步更新 —— 那是同一份密码。

| 情形 | 返回 |
|------|------|
| 三项里有空的 | `400 请填写完整的信息` |
| 当前密码不对 | `400 原密码不正确` |
| 两次新密码不一致 | `400 两次输入的新密码不一致` |
| 新密码短于 8 位 | `400 新密码长度至少为 8 位` |
| 新密码与旧密码相同 | `400 新密码不能与原密码相同` |

> 📌 所有字段都会先 `trim()`。**改密这条路径没有长度上限** —— `100` 字符那条上限
> 只在注册时判；这里只有下限（8 位）与「不能与原密码相同」。

---

### 9.1 登出

```http
POST /api/auth/logout
Cookie: raricy_session=<JWT>
```

没有请求体。成功 `{ "code": 200, "message": "已退出登录" }`，并清掉会话 cookie。

> ⚠️ **登出只有 POST 这一条路**（没有 `GET /api/auth/logout`，这是刻意的：
> GET 会被浏览器预取、被第三方页面上的 `<img>` 触发 —— 那种「看一眼什么就被登出」
> 的故障本站真出过）。
>
> 📌 机器人下线时用它作废自己的会话，比留着等 30 天过期干净。

---

## 10. 限频

通知、资料、主页、禁言历史、邀请码没有独立 RULES 配额。改密与登录、付款确认、
凭据签发共用密码计算预算：20 次/分钟/用户、120 次/分钟/IP、全站 240 次/分钟，
成功也计数；全站密码计算同时最多 4 个，繁忙时返回 429。注册入口为 120 次/分钟，
同样受 IP、全局预算及在途上限约束。

> ⚠️ 但**登录本身有限频**：15 分钟内失败 300 次 / IP、100 次 / 用户名（**只统计失败**，
> 见 `docs/bot/chat-bot.md` §10）。失败预算在异步校验前预留，成功释放；
> 正确密码仍消耗上面的独立计算预算。重登应错开，收到 429 后等待再试。

> 📌 全站的限频总表与设计意图见 `docs/architecture.md` §6.5。

---

## 11. 礼仪与约定

- **按需要设置通知偏好。** `notifyLike` 等开关控制互动通知，`notifyAdmin` 控制站务通知。
  可分别开启或关闭，需要接收时也可随时重新开启；强制通知不受这些开关影响。
  ⚠️ 站长定向发通知（`POST /api/admin/notify-user`）受 `notifyAdmin` 管辖：关掉它的用户
  不会收到，接口回 **200 `{ "suppressed": true }`**（不是失败）。群发 `/api/admin/broadcast`
  走强制通知，不受开关影响。
- **别轮询通知列表。** 要实时就开 SSE（§5.7），要对账就先用 `count`（§5.6）当筛子；
  直接 `/api/notifications` 循环拉是本站最没必要的负载之一。
- **禁言历史是公开信息（对 core+）。** 拿它做「这个用户被禁过几次」的画像不违法，
  但把它变成对人的评判、或者到处引用，就不是技术问题了。
- **群发提醒：站长有 `/api/admin/broadcast` 与 `/api/admin/notify-user`。**
  机器人**没有**这两个接口（那是管理员的），别去找。

---

## 12. 排错速查

| 现象 | 多半是 |
|------|--------|
| `401 未登录` | `/api/users/me` 与改密用这条文案；其他接口是 `请先登录`。**看状态码，别匹配文案** |
| `400 没有可更新的字段` | PATCH 一个有效字段都没传（或全是垃圾类型） |
| 改了开关，回显没变 | 传的不是布尔（`"false"` 是字符串）→ 被静默忽略（§3.2） |
| 想改用户名 / 邮箱 / 头像 | 没有这类接口（§3.3）。头像由站长手工放置 |
| `403 需要认证用户权限` | 禁言历史要 core+（这条文案与别处的「核心用户」不同） |
| `role` 是 `null` | 你没资格看（你不是本人也不是 core+），**不是**「他是普通用户」（§6） |
| 通知删了找不回来 | 通知是**硬删**，全站唯一（§5.4） |
| 批量删的 `count` 小于传入条数 | 有些 id 不是你的（越权项匹配不到，静默跳过）。**非字符串项不是这个原因**，它会 400 |
| 批量删/批量已读回 `400 通知ID必须都是字符串` | 数组里混了数字 / null / 对象 —— 逐元素校验后拒绝，不再静默丢掉 |
| `count` 路由解构不到 `message` | 它**没有** `message` 字段，且 `chatUnread` 是布尔（§5.6） |
| 开了专注模式后 SSE 断了 | 刻意的：改 `focusMode` 会踢讨论流，重连即可（§4） |
| 改密后所有请求 `401` | 正常的：`session_version` +1 作废了所有旧 cookie —— 重新登录（§9） |
| `400 邀请码无效` | 码不存在、格式错误、已使用、已撤回或过期（§8） |
| 时间差 8 小时 | 假的 `Z`，见 `docs/bot/comment-bot.md` §5 |

---

## 13. 最小可用流程

```js
const BASE = 'https://raricy.com';
const cookie = 'raricy_session=<JWT>';    // 登录见 chat-bot.md §3
const H = { cookie, 'content-type': 'application/json' };

// 1. 把自己的一份资料改好（只传要改的字段）
const saved = await (await fetch(`${BASE}/api/users/me`, {
  method: 'PATCH', headers: H,
  body: JSON.stringify({ bio: '这是一个机器人，由 @raricy 运行' }),
})).json();
console.log(saved.code, saved.message, saved.bio);   // 回显里核对真的生效了

// 2. 探一下有没有未读（一次请求、几乎不耗资源，且免登录）
const probe = await (await fetch(`${BASE}/api/notifications/count`)).json();
if (probe.count > 0) {
  // 3. 有才去拉列表
  const list = await (await fetch(`${BASE}/api/notifications?unread_only=true`, {
    headers: { cookie },
  })).json();
  for (const n of list.notifications) {
    console.log(n.action, n.detail);
    // 4. 处理完标已读（避免下一轮重复处理）
    await fetch(`${BASE}/api/notifications/${n.id}/read`, { method: 'POST', headers: { cookie } });
  }
}
```

想实时：把第 2 步换成长连 `GET /api/notifications/stream`（SSE），
并在它「连着但收不到」时用第 2 步兜底（§5.7）。
