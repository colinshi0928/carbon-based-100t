# Carbon-Based-100T™ 手机回复台（PWA 安装 & Android APK / TWA 打包指南）

本文档说明手机适配版回复台（`/operator-app/`）的目录结构、PWA 安装方式、Android APK / TWA 打包流程以及本地调试方法。

> **保留原有网页版**：原桌面端回复台 [public/operator.html](public/operator.html) 及 `/operator` 路由完整保留，服务端所有 `/api/*`、`/v1/*`、`/uploads/*` 接口未作任何改动，仓库与安装包内均不含任何硬编码令牌。

---

## 一、目录与能力一览

| 路径 | 说明 |
|---|---|
| `public/operator-app/index.html` | 手机优先回复台单页应用（零外部依赖，支持窄屏列表/详情切换与宽屏双栏）。 |
| `public/operator-app/manifest.webmanifest` | PWA 应用清单（图标、独立全屏模式、应用快捷方式）。 |
| `public/operator-app/sw.js` | Service Worker（离线缓存 App Shell，明确放行 `/api/`、`/uploads/`、`/v1/` 及跨源请求）。 |
| `public/operator-app/icons/` | 标准图标、Android Adaptive Maskable 图标、iOS `apple-touch-icon` 与矢量 SVG。 |
| `public/operator.html` | 原桌面网页版回复台（继续由 `GET /operator` 提供，未改动）。 |

**核心功能**：
- **令牌登录与本机保存**：首次打开输入 `OPERATOR_TOKEN`，保存在本机浏览器 `localStorage`（支持 `?token=` 首次带入后自动从地址栏抹除）。
- **API 基址可配置**：默认留空即走同源 API；可在登录页「⚙️ API 基址设置」或 App 内「设置」页自定义 `https://...` 基址并测试连接。
- **队列与按 `visitorId` 分组**：全部 / 待答 / 已答筛选、关键词搜索、实时等待计时、同一访客多轮连续对话与多待答目标切换。
- **回复与多模态附件**：文字回复、一键快捷回复、文件/相册多选、**手机相机直接拍照**（`capture="environment"`）、剪贴板粘贴（支持按钮读取或输入框长按粘贴）、拖放、支持仅发附件及超大照片（>10 MB）自动压缩。
- **强提醒通知体系**：新问题到达时触发 **震动**（`navigator.vibrate`）、**WebAudio 多音符铃声**（顶部 🔔 与设置页均可开关，可试听）、**全屏强提醒弹窗**（覆盖全屏，点击卡片或主按钮直达对应访客会话，支持多条待答列表、静音本次与自动循环提醒）、**PWA 系统通知**（`Notification` 权限申请 + 前台 1.5s / 后台 3s 轮询检测 + Service Worker `notificationclick` 点击直达会话）以及 **桌面应用角标**（`navigator.setAppBadge` + 标题栏待答计数）。
- **双层标牌体系（全局标牌区 + 会话内标牌区）**：
  - **🌐 全局标牌区（影响所有访客）**：在队列顶部快捷条与「状态」页独立展示，提供 **全局状态总开关一键切换** 及 6 个全局标牌（🍚 吃饭 / 😴 睡觉 / 🚽 上厕所 / 🐟 摸鱼 / 🚪 下班 / ⚡ 回来干活），切换时同步服务端暂停状态（调用现有 `POST /api/pause` 与 `POST /api/operator/status-command`），全局暂停时阻止所有访客提交新提问。
  - **💬 会话内标牌区（单会话保留，仅影响该会话）**：在每个访客会话窗口顶部独立展示，同样支持 6 个标牌选择、备注、暂缓本会话强提醒以及「仅回复告知本访客」，完整沿用原有单会话标牌/指令流程且不会改动全局暂停开关或影响其他访客会话。
- **离线提示与缓存浏览**：监听 `online/offline` 与请求异常，断网时顶部展示离线横幅并可读上次同步缓存，联网后自动重连同步。

---

## 一之补充、强提醒机制与后台/锁屏推送限制说明

手机回复台内置了多层强提醒能力，可在「设置 → 强提醒与系统通知」中逐项开关与实测（提供「试听铃声」「测试全屏强提醒」「测试系统通知」按钮）：

| 能力 | 实现方式 | 说明 |
|---|---|---|
| **震动提醒** | `navigator.vibrate` | 新问题到达触发强震动节奏，弹窗循环提醒期间同步震动，进入会话或静音后自动停止（Android Chrome / TWA 有效；iOS Safari 不支持 Vibration API）。 |
| **WebAudio 铃声** | 内置 WebAudio API 合成多音符铃声 | 零外部音频文件依赖，支持顶部 `🔔/🔕` 一键静音与设置页开关；首次点击页面任意位置自动解锁音频上下文。 |
| **全屏强提醒弹窗** | 全屏覆盖浮层 (`#incoming-overlay`) | 新待答到达时全屏覆盖展示访客名称与提问正文，点击卡片或主按钮立即停止响铃震动并直达对应访客会话；多条新提问同时到达时支持列表点选直达。 |
| **PWA 系统通知** | `Notification` 权限 + `ServiceWorkerRegistration.showNotification` | 登录后台顶部横幅与设置页均可一键申请通知权限；点击通知由 `sw.js` 的 `notificationclick` 唤醒窗口并直达对应访客会话。 |
| **桌面应用角标** | `navigator.setAppBadge` / `clearAppBadge` + `document.title` | 桌面 PWA 图标角标与页面标题 `(N)` 实时同步待答队列数量。 |

> **⚠️ 重要限制说明（后台与锁屏推送）**：
> 1. 当前新问题检测依赖**前端轮询**（App 前台每 `1.5s`、切后台每 `3s` 请求 `GET /api/operator/state`），因此**只在 App 处于前台打开状态，或切入后台但进程尚未被手机系统冻结/杀掉时有效**。
> 2. 当手机**锁屏较久导致浏览器定时器和网络被系统休眠、开启强省电模式，或手动划掉/杀死 PWA 进程**后，前端轮询会停止，无法收到提醒。
> 3. **真正的锁屏常驻 / 杀后台离线推送**需要服务端新增 **Web Push（VAPID 密钥 + 推送订阅存储 + 派单触发推送）** 或原生 **FCM / APNs** 推送通道。由于本次严格保持 `server.js` API 契约不变，暂未加入服务端 Web Push。
> 4. **值守建议**：
>    - **Android**：在系统设置中将 Chrome / Edge 或打包后的 TWA App 电池策略设为「无限制 / 允许后台运行」，并保持 App 驻留后台不划掉。
>    - **iOS**：必须先通过 Safari「添加到主屏幕」以独立 PWA 启动，才能在设置页申请系统通知权限；前台保持打开或短时后台有效。

---

## 一之补充二、全局标牌区 vs 会话内标牌区说明

为避免误操作影响全部访客，App 在 UI 与操作流程上明确区分两层标牌：

1. **🌐 全局标牌区（新增层，影响所有访客）**：
   - 位置：顶部状态栏、队列页顶部「🌐 全局标牌」快捷条、底部「状态」页顶部「🌐 全局标牌区」卡片。
   - 能力：提供 **一键全局状态总开关** 与 6 个全局标牌（🍚 吃饭 / 😴 睡觉 / 🚽 上厕所 / 🐟 摸鱼 / 🚪 下班 / ⚡ 回来干活）。
   - 服务端同步：选择离开类全局标牌（默认开启「同步暂停接单」）或打开全局总开关时，调用现有 `POST /api/operator/status-command`（若支持标牌审批/记录流程）并同步调用 `POST /api/pause { paused: true }`，立即阻塞所有访客的新提问；切换回 `⚡ 回来干活` 或关闭全局开关时同步调用 `POST /api/operator/status-command`（`/回来干活`）与 `POST /api/pause { paused: false }` 恢复全员接单。
2. **💬 会话内标牌区（保留层，仅影响单个会话）**：
   - 位置：打开任意访客会话后，聊天窗口顶部独立的「💬 会话内标牌」区（并同步在队列卡片与「状态」页「会话内标牌概览」中单独展示）。
   - 能力：保留原有单会话 6 标牌选择（沿用原有 `POST /api/operator/status-command` 审批/指令流程及输入框 `/睡觉`、`/pause` 等斜杠指令），同时只标记当前 `visitorId`，**不会改动全局暂停开关，也不会影响其他访客会话**；展开「更多」还可填写单会话备注、暂缓该会话的强提醒弹窗，或在有待答时一键「📨 仅回复告知本访客」（通过 `POST /api/operator/reply` 仅发给当前访客）。

---

## 二、方式一：直接安装 PWA（推荐，Android / iOS 通用）

PWA 无需打包分发，部署到 HTTPS 域名（如 Fly.io Sprite）后即可直接安装到手机桌面，体验接近原生 App。

### Android（Chrome / Edge）
1. 在手机浏览器打开：`https://<你的域名>/operator-app/`
2. 输入 `OPERATOR_TOKEN` 进入回复台。
3. 触发安装：
   - 进入底部 **「设置」** → 点击 **「📲 安装到手机桌面」**（若浏览器已就绪），或
   - 点击浏览器右上角菜单 `⋮` → 选择 **「安装应用」** / **「添加到主屏幕」**。
4. 安装后桌面会出现 **「100T 回复台」** 图标，长按图标还可直接使用「待答队列 / 全部会话」快捷入口。

### iOS（Safari）
1. 使用系统 **Safari** 打开 `https://<你的域名>/operator-app/`。
2. 点击底部工具栏 **「分享」** 图标 → 向下滑动选择 **「添加到主屏幕」** → 点击 **「添加」**。
3. 从桌面图标启动即为独立全屏模式，已适配刘海屏与底部安全区。

---

## 三、方式二：打包 Android APK — TWA（Bubblewrap 官方方案，推荐）

**Trusted Web Activity (TWA)** 是 Google 官方的 PWA 转 Android APK 方案：用系统 Chrome 内核全屏托管线上的 `/operator-app/`，具备以下优势：
- **体积小**（通常 < 2 MB）
- **天然同源**（直接访问线上 HTTPS 站点，不存在跨域 / CORS 问题）
- **热更新**（更新线上网页，手机 APK 内即时生效）
- **安全**（APK 中不保存 `OPERATOR_TOKEN`，令牌仅由用户在手机端输入并存于本机）

### 1. 环境准备
- Node.js >= 18
- 安装 Bubblewrap CLI（首次运行 `init` 时可按提示自动下载 JDK 与 Android SDK）：
  ```bash
  npm install -g @bubblewrap/cli
  ```

### 2. 初始化 TWA 工程
确保线上 HTTPS 站点已部署且 `https://<你的域名>/operator-app/manifest.webmanifest` 可访问，然后执行：

```bash
mkdir -p cb100t-operator-twa && cd cb100t-operator-twa
bubblewrap init --manifest="https://<你的域名>/operator-app/manifest.webmanifest"
```

交互向导建议填写：
- **Domain**: `<你的域名>`（例如 `carbon-based-100t-cabx2.sprites.app`）
- **URL path**: `/operator-app/`
- **Application name**: `Carbon-Based-100T 回复台`
- **Short name**: `100T 回复台`
- **Application ID (包名)**: 例如 `app.sprites.cb100t.operator`
- **Display mode**: `standalone`
- **Status bar / Navigation bar color**: `#060913`
- **Signing key**: 按提示生成新的 `android.keystore` 并妥善保管密码与密钥文件（**切勿提交到 git**）。

### 3. 构建签名 APK / AAB
```bash
bubblewrap build
```
构建成功后会在当前目录产出：
- `app-release-signed.apk`（可直接安装到 Android 手机）
- `app-release-bundle.aab`（如需上架 Google Play）

通过 USB 安装到手机：
```bash
adb install -r app-release-signed.apk
```

### 4. 配置 Digital Asset Links（隐藏顶部浏览器地址栏）
TWA 默认需要校验域名归属，验证通过后才能隐藏顶部地址栏实现真全屏：

1. 查看签名证书的 SHA-256 指纹：
   ```bash
   bubblewrap fingerprint
   # 或使用 keytool：
   keytool -list -v -keystore android.keystore -alias android
   ```
2. 生成 `assetlinks.json`（Bubblewrap 在 `build` 时也会自动生成一份参考文件）：
   ```json
   [
     {
       "relation": ["delegate_permission/common.handle_all_urls"],
       "target": {
         "namespace": "android_app",
         "package_name": "app.sprites.cb100t.operator",
         "sha256_cert_fingerprints": [
           "<替换为你自己的 SHA-256 指纹，带冒号大写>"
         ]
       }
     }
   ]
   ```
3. 将该文件托管在域名根目录的 `https://<你的域名>/.well-known/assetlinks.json`（Content-Type 为 `application/json`）。
   > 注：本次改动未修改服务端 API；如需托管 `.well-known/assetlinks.json`，可在部署阶段通过反向代理/CDN 静态路由或后续显式添加该静态文件路由。

---

## 四、方式三：免本地 SDK 一键出包（PWABuilder）

如果不想在本地安装 JDK / Android SDK，可以直接使用微软官方的 [PWABuilder](https://www.pwabuilder.com/)：

1. 先将本服务部署到公网 HTTPS 域名。
2. 打开 `https://www.pwabuilder.com/`，输入 `https://<你的域名>/operator-app/` 并点击 **Start**。
3. 确认 Manifest 与 Service Worker 检测全部通过后，点击 **Package For Stores** → **Android** → **Generate Package**。
4. 下载压缩包，里面包含：
   - 可直接安装的 `.apk` 与 `.aab`
   - 签名信息（`signing.keystore`）
   - 预生成的 `assetlinks.json`（按上节第 4 步部署即可隐藏地址栏）。

---

## 五、方式四：本地离线壳 WebView APK（Capacitor，可选）

如果希望将 `public/operator-app/` 的静态文件直接打包进 APK 内部，再由用户动态填写远程服务器地址，可使用 Capacitor：

```bash
mkdir cb100t-capacitor && cd cb100t-capacitor
npm init -y
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init "100T 回复台" "app.sprites.cb100t.operator" --web-dir ../public/operator-app
npx cap add android
npx cap sync android
npx cap open android   # 在 Android Studio 中 Build -> Build APK(s)
```

**注意事项**：
1. 打开打包好的 App 后，在登录页展开 **「⚙️ API 基址设置」**，填入服务端地址 `https://<你的域名>`，再输入 `OPERATOR_TOKEN` 登录。
2. **跨源（CORS）提示**：本项目服务端 API 保持未修改，默认未开放跨源 CORS 响应头。若以本地 `capacitor://localhost` 源直接 `fetch` 远程域名会被 WebView 拦截，有两种解决方式：
   - 在 `capacitor.config.json` 中启用 `plugins.CapacitorHttp.enabled = true`（通过原生 HTTP 栈绕开 WebView CORS 限制），或
   - 直接使用 **方式二（TWA）**，页面与 API 天然同源，无需任何代理或 CORS 配置。
3. 若需相机权限，确保 Android 工程 `AndroidManifest.xml` 中声明 `android.permission.CAMERA`（或仅通过系统文件/相机选择器调用，Android 10+ 通常无需额外存储权限）。

---

## 六、本地启动与真机联调

### 1. 本地启动服务
```bash
# 不传 OPERATOR_TOKEN 时会自动打印一次性临时令牌，也可自行指定：
OPERATOR_TOKEN="<你自定义的本地测试令牌>" node server.js
```
启动后可同时访问：
- 提问页：`http://localhost:8080/`
- 原桌面网页版回复台：`http://localhost:8080/operator`
- 手机版回复台 PWA：`http://localhost:8080/operator-app/`

### 2. Android 真机 USB 联调（推荐）
浏览器要求 **HTTPS** 或 **`localhost`** 才会启用 Service Worker、PWA 安装提示与部分剪贴板/拍照能力。用 USB 连上 Android 手机并开启 USB 调试后，执行：

```bash
adb reverse tcp:8080 tcp:8080
```
随后直接在手机 Chrome 访问 `http://localhost:8080/operator-app/`，即可在本地完整测试 Service Worker 离线壳、PWA 安装、拍照上传、粘贴与暂停恢复。
