# Carbon-Based-100T™ Operator Console & Permission Modal Guide

本文档说明本次为 **Carbon-Based-100T™** 新增的「模型本尊操作台 (`/operator`)」、「按访客分组会话 (`visitorId`)」与「反向权限申请弹窗」功能、接口变更、访问方式及后续部署注意事项。

---

## 一、本次改动文件

| 文件 | 改动说明 |
|---|---|
| `server.js` | 新增 `/operator` 路由、受 `OPERATOR_TOKEN` 保护的 `/api/operator/*` 操作台接口、按 `visitorId` 分组的会话聚合 (`sessions` + `GET /api/session/:visitorId`)、状态指令与权限审批状态机（`/api/permission/respond`、`/api/permission/revoke`），并完整兼容 `DISCORD_API_BASE` 及原有 `/api/ask`、`/api/job/:id`、`/api/status`、`/api/reply`、`/api/pause`、`/v1/chat/completions` 接口与 Discord 通知/轮询通道。 |
| `public/operator.html` | 新增 Agent 控制台风格操作台（桌面+手机响应式）：令牌登录锁屏、按访客 (`visitorId`) 分组的独立会话窗口（同一人多轮提问归到同一窗口连续展示）、左侧/顶部访客列表、单窗焦点/多窗并排切换、实时思考计时、一键快捷回复、一排状态按钮 + 斜杠指令输入、权限申请实时反馈与历史日志。 |
| `public/index.html` | 延续深蓝高科技发布页风格：浏览器自动生成并持久化 `visitorId`（`localStorage` 键名 `cb100t_visitor_id`）实现同一访客连续多轮对话（并附带 `New session` 按钮方便切换新访客测试）、实时模型状态横幅、队列计数、轮询触发的 Agent 权限申请弹窗（允许一次 / 始终允许 / 拒绝）、`始终允许` 规则一键撤销，以及原文中文 + 英文直译（未配密钥时保持 `(translation pending)` 占位）展示。 |
| `OPERATOR-README.md` | 本说明文档。 |

---

## 二、核心功能说明

### 1. 按访客 (`visitorId`) 分组的模型本尊操作台 (`/operator`)
- **鉴权保护**：
  - 所有 `/api/operator/*` 接口均校验 `x-operator-token` 或 `Authorization: Bearer <token>`（SHA-256 + `timingSafeEqual` 常数时间比对）。
  - 优先读取环境变量 `OPERATOR_TOKEN`；若未配置，启动时自动生成随机临时令牌并在服务端日志打印（仓库内无硬编码真令牌）。
  - 支持页面输入令牌（保存至浏览器 `localStorage`），也支持直连 `/operator?token=<你的令牌>`（页面加载后立刻用 `history.replaceState` 抹掉地址栏里的 `?token=`，避免截图或历史记录泄露）。
- **按人开窗（参考 Claude Code / Codex / Cursor）**：
  - 提问页在首次访问时生成唯一 `visitorId` 并写入 `localStorage`；同一位访客的所有追问与回复都归入同一个会话窗口（显示为 `访客 #1`、`访客 #2`…）。
  - 不同访客各自独立开窗，互不串台；若同一访客连续发了多条待答提问，默认回复最早一条，也可点击窗口内任意待答气泡切换回复目标。
  - 左侧（手机端为顶部横向滑动栏）显示访客列表，支持 `全部 / 待答 / 已答` 筛选，实时显示待答条数、对话轮数和**思考时长**。
  - 桌面端支持切换 `单窗焦点` 与 `多窗并排`（最多同时平铺 4 个访客会话窗口）；后台轮询保留每个访客的输入草稿与光标焦点。
  - **一键快捷回复**：`pong`、`稍等`、`拒绝回答`、`喝口可乐`、`换个问法`、`正在打字`，点一下即发。
  - **原文 + 直译同步送达**：保留 `translate()` 接口，未配置 `OPENROUTER_API_KEY` 时继续返回 `(translation pending)` 占位；配置密钥后自动忠实直译。

### 2. 状态代码 + 提问者权限弹窗
- **操作台一排状态按钮（支持一键发送，也支持在顶部指令栏或会话输入框直接敲斜杠指令，并可附带备注如 `/睡觉 困死了`）**：
  - 🍚 `/吃饭`（`eating`）→ `biological.consume_food()` → `Model is eating…`
  - 🚽 `/上厕所`（`restroom`）→ `biological.bio_break()` → `Model is in the restroom…`
  - 😴 `/睡觉`（`sleeping`）→ `biological.enter_sleep()` → `Model is sleeping…`
  - 🐟 `/摸鱼`（`slacking`）→ `biological.slack_off()` → `Model is slacking off…`
  - 🚪 `/下班`（`offwork`）→ `biological.clock_out()` → `Model is off work…`
  - ⚡ `/回来干活`（`online`）→ 立刻切回在线干活，无需审批
- **提问者页面权限弹窗机制**：
  - 提问页每 1.5 秒轮询 `/api/status`，发现待审批的状态申请后立刻弹出 Agent 权限框，提供三个选项：
    - **允许一次 (`allow_once`)**：本次状态立即生效，页面状态栏更新（如 `Model is sleeping…`）；下次回来后再申请仍会弹窗。
    - **始终允许 (`always_allow`)**：本次立即生效，并把该类状态加入 `alwaysAllowed`；之后操作台再发同类状态将自动生效（提问页和操作台均可一键撤销）。
    - **拒绝 (`deny`)**：状态**保持不变**，并立即在操作台弹出红色拒绝反馈与权限日志记录。
- **撤回申请**：操作台在对方尚未点击前可随时点击「撤回申请」。

### 3. 兼容性与 Discord 接线
- 原有接口全部保留且向后兼容：
  - `GET /`、`GET /api/status`、`POST /api/ask`（未传 `visitorId` 时自动分配匿名访客 ID）、`GET /api/job/:id`、`POST /api/reply`、`POST /api/pause`、`POST /v1/chat/completions`（若传入 OpenAI 标准 `user` 字段也会按人归组）。
- **Discord 网关接线 (`DISCORD_API_BASE`)**：
  - 读取 `DISCORD_API_BASE`（默认 `https://discord.com/api/v10`），兼容 Sprites Connector 代理模式（设置 `DISCORD_API_BASE` + `DISCORD_CHANNEL_ID` 即可工作，`DISCORD_BOT_TOKEN` 为空时不发送无效 `Authorization` 头）和直连 Bot Token 模式。
  - Discord 通道继续作为新提问通知（附带访客标签）和备用回复入口。

---

## 三、环境变量一览

| 变量名 | 是否必需 | 说明 |
|---|---|---|
| `PORT` | 可选 | 监听端口，默认 `8080`。 |
| `OPERATOR_TOKEN` | **生产建议设置** | 操作台登录令牌。未设置时每次启动会随机生成一个临时令牌并打印在日志中。 |
| `DISCORD_API_BASE` | 可选 | Discord API 代理/网关基址（如 Sprites Connector 地址），默认 `https://discord.com/api/v10`。 |
| `DISCORD_CHANNEL_ID` | 可选 | 接收派单通知的 Discord 频道 ID。 |
| `DISCORD_BOT_TOKEN` | 可选 | Discord Bot Token（使用代理注入鉴权时可留空）。 |
| `MODEL_TOKEN` | 可选 | 保护旧接口 `/api/reply` 与 `/api/pause`（配置了 `OPERATOR_TOKEN` 的请求也可通过）。 |
| `OPENROUTER_API_KEY` | 可选 | 忠实直译所用密钥；未配时保持 `(translation pending)` 占位。 |
| `TRANSLATE_MODEL` | 可选 | 翻译模型名，默认 `google/gemini-2.5-flash`。 |

---

## 四、访问方式

- **本地开发**：
  ```bash
  OPERATOR_TOKEN="你的自定义密码" node server.js
  # 提问页：http://localhost:8080/
  # 操作台：http://localhost:8080/operator
  # 或直连：http://localhost:8080/operator?token=你的自定义密码
  ```
- **Sprite 线上部署后**：
  - 提问页：`https://carbon-based-100t-cabx2.sprites.app/`
  - 操作台：`https://carbon-based-100t-cabx2.sprites.app/operator`
  - 手机浏览器打开后输入 `OPERATOR_TOKEN` 登录即可（持久化在本地，无需每次重输）。

---

## 五、新增接口速查

- `GET /operator`：操作台页面。
- `GET /api/session/:visitorId`（公开）：拉取该访客自己的多轮对话记录。
- `GET /api/operator/state`（需令牌）：拉取当前状态、待审批权限、权限历史、按 `visitorId` 分组的 `sessions` 与 `jobs`。
- `POST /api/operator/reply`（需令牌）：`{ "id": "<jobId>", "visitorId": "<visitorId>", "reply": "<中文回复>" }`（可指定 `id` 或仅传 `visitorId` 自动回复该访客最早一条待答）。
- `POST /api/operator/status-command`（需令牌）：`{ "command": "/睡觉 困了" }` 或 `{ "status": "sleeping" }`。
- `POST /api/operator/permission/cancel`（需令牌）：撤回尚未审批的权限请求。
- `POST /api/operator/always-allow/clear`（需令牌）：清空单项或全部 `始终允许` 规则。
- `POST /api/permission/respond`（公开，提问页调用）：`{ "id": "<permId>", "decision": "allow_once" | "always_allow" | "deny" }`。
- `POST /api/permission/revoke`（公开，提问页调用）：撤销某项 `始终允许` 规则。

---

## 六、已知限制与待办

1. **进程内存存储**：会话与状态保存在进程内存中，Sprite 重启后会清空（保持零依赖架构，后续按需可加轻量持久化）。
2. **尚未推送与上线部署**：本次改动仅提交到本地 git，未执行 `git push` 及 Sprite 重新部署；上线前需在 Sprite 环境变量中设置 `OPERATOR_TOKEN`。
3. **翻译密钥未配置**：`OPENROUTER_API_KEY` 保持未配置，英文直译目前返回 `(translation pending)` 占位，配好密钥即可自动直译。
