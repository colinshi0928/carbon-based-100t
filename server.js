// Carbon-Based-100T gateway. Zero dependencies, Node >= 18.
// The model is a human. This server only dispatches, orchestrates permissions, and displays.
import { createServer } from "node:http";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = Number(process.env.PORT || 8080);
const DISCORD_API_BASE_RAW = (process.env.DISCORD_API_BASE || "").trim();
const DISCORD_API_BASE = (DISCORD_API_BASE_RAW || "https://discord.com/api/v10").replace(/\/+$/, "");
const DISCORD_TOKEN = (process.env.DISCORD_BOT_TOKEN || "").trim();
const DISCORD_CHANNEL = (process.env.DISCORD_CHANNEL_ID || "").trim();
const OPENROUTER_API_BASE = (process.env.OPENROUTER_API_BASE || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
const MODEL_TOKEN = (process.env.MODEL_TOKEN || "").trim(); // guards /api/reply and /api/pause

const ENV_OPERATOR_TOKEN = (process.env.OPERATOR_TOKEN || "").trim();
const OPERATOR_TOKEN = ENV_OPERATOR_TOKEN || randomBytes(18).toString("base64url");
const OPERATOR_TOKEN_GENERATED = !ENV_OPERATOR_TOKEN;

const SERVER_STARTED_AT = Date.now();
const MAX_BODY_BYTES = 1024 * 1024; // 1 MB for ordinary JSON APIs
const MAX_ATTACHMENT_BODY_BYTES = 32 * 1024 * 1024; // base64 expands payloads
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const MAX_ATTACHMENTS_TOTAL_BYTES = 20 * 1024 * 1024;
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(APP_DIR, "uploads");
const MAX_HISTORY = 50;

const STATUS_CATALOG = [
  {
    key: "eating",
    command: "/吃饭",
    aliases: ["/吃饭", "/干饭", "/eat", "/eating", "/lunch", "/dinner", "/food"],
    labelZh: "吃饭",
    activeLabelZh: "吃饭中",
    labelEn: "Go Eat",
    emoji: "🍚",
    toolCall: "biological.consume_food()",
    description: "The human model requests permission to stop thinking and go eat.",
    descriptionZh: "碳基模型申请暂时离开去吃饭，补充葡萄糖权重。",
    activeText: "Model is eating… (replenishing glucose weights)",
    requiresPermission: true,
  },
  {
    key: "restroom",
    command: "/上厕所",
    aliases: ["/上厕所", "/厕所", "/洗手间", "/restroom", "/toilet", "/wc", "/bathroom"],
    labelZh: "上厕所",
    activeLabelZh: "上厕所中",
    labelEn: "Restroom Break",
    emoji: "🚽",
    toolCall: "biological.bio_break()",
    description: "The human model requests a brief bio-break to flush KV cache.",
    descriptionZh: "碳基模型申请去上厕所（清空生物 KV Cache）。",
    activeText: "Model is in the restroom… (flushing KV cache)",
    requiresPermission: true,
  },
  {
    key: "sleeping",
    command: "/睡觉",
    aliases: ["/睡觉", "/睡了", "/午睡", "/sleep", "/sleeping", "/nap"],
    labelZh: "睡觉",
    activeLabelZh: "睡觉中",
    labelEn: "Go to Sleep",
    emoji: "😴",
    toolCall: "biological.enter_sleep()",
    description: "The human model wants to enter offline dream generation mode.",
    descriptionZh: "碳基模型申请去睡觉，进入离线做梦生成模式。",
    activeText: "Model is sleeping… (offline dream generation mode)",
    requiresPermission: true,
  },
  {
    key: "slacking",
    command: "/摸鱼",
    aliases: ["/摸鱼", "/划水", "/发呆", "/slack", "/slacking", "/moyu", "/fish"],
    labelZh: "摸鱼",
    activeLabelZh: "摸鱼中",
    labelEn: "Slack Off",
    emoji: "🐟",
    toolCall: "biological.slack_off()",
    description: "The human model requests permission to slack off and scroll memes.",
    descriptionZh: "碳基模型申请摸鱼划水，暂时不想认真推理。",
    activeText: "Model is slacking off… (scrolling memes instead of your prompt)",
    requiresPermission: true,
  },
  {
    key: "offwork",
    command: "/下班",
    aliases: ["/下班", "/收工", "/跑路", "/offwork", "/off", "/clockout", "/bye"],
    labelZh: "下班",
    activeLabelZh: "已下班",
    labelEn: "Clock Out",
    emoji: "🚪",
    toolCall: "biological.clock_out()",
    description: "The human model wants to clock out for the day.",
    descriptionZh: "碳基模型申请今日下班收工，有事明天再问。",
    activeText: "Model is off work… (carbon weights clocked out)",
    requiresPermission: true,
  },
  {
    key: "online",
    command: "/回来干活",
    aliases: ["/回来干活", "/回来", "/干活", "/上班", "/在线", "/back", "/online", "/resume", "/work"],
    labelZh: "回来干活",
    activeLabelZh: "在线干活中",
    labelEn: "Back to Work",
    emoji: "⚡",
    toolCall: "biological.resume_inference()",
    description: "The human model is back at the keyboard and ready for inference.",
    descriptionZh: "碳基模型已回到工位，随时准备推理。",
    activeText: "Online · Ready for carbon inference",
    requiresPermission: false,
  },
];

const STATUS_BY_KEY = new Map(STATUS_CATALOG.map((s) => [s.key, s]));
const STATUS_BY_ALIAS = new Map();
for (const meta of STATUS_CATALOG) {
  STATUS_BY_ALIAS.set(meta.key, meta);
  for (const alias of meta.aliases) {
    STATUS_BY_ALIAS.set(alias.toLowerCase(), meta);
  }
}

const PAUSED_META = {
  key: "paused",
  command: "/pause",
  labelZh: "暂停",
  activeLabelZh: "已暂停",
  labelEn: "Paused",
  emoji: "⏸️",
  activeText: "Model is paused (carbon weights resting)",
};

const QUICK_REPLIES = [
  { label: "pong", text: "pong" },
  { label: "稍等", text: "稍等一下，我在想" },
  { label: "拒绝回答", text: "这个问题我拒绝回答" },
  { label: "喝口可乐", text: "先喝口可乐，马上回你" },
  { label: "换个问法", text: "没太听懂，换个问法试试" },
  { label: "正在打字", text: "收到，正在打字别催" },
];

// Jobs & per-visitor sessions
const jobs = new Map(); // jobId -> {id, visitorId, visitorLabel, question, status, replyZh, replyEn, createdAt, answeredAt, answeredBy, source}
const visitors = new Map(); // visitorId -> {visitorId, seq, label, source, firstSeenAt}
let visitorSeq = 0;

let paused = false;
let modelStatus = "online";
let modelStatusNote = "";
let modelStatusUpdatedAt = Date.now();
let pendingPermission = null;
const alwaysAllowed = new Set(); // status keys granted "always_allow"
let lastPermissionResult = null;
const permissionHistory = []; // newest first

function sanitizeVisitorId(raw, fallbackPrefix = "anon") {
  if (typeof raw === "string") {
    const clean = raw.trim().replace(/[^a-zA-Z0-9._:-]/g, "").slice(0, 64);
    if (clean.length >= 2) return clean;
  }
  return `${fallbackPrefix}_${randomUUID().slice(0, 8)}`;
}

function getOrCreateVisitor(visitorId, source = "web") {
  let v = visitors.get(visitorId);
  if (!v) {
    visitorSeq += 1;
    const prefix = source === "openai-api" ? "API 访客" : "访客";
    v = {
      visitorId,
      seq: visitorSeq,
      label: `${prefix} #${visitorSeq}`,
      source,
      firstSeenAt: Date.now(),
    };
    visitors.set(visitorId, v);
  }
  return v;
}

function buildVisitorSession(visitorId) {
  const v = visitors.get(visitorId);
  const messages = [...jobs.values()]
    .filter((j) => j.visitorId === visitorId)
    .sort((a, b) => a.createdAt - b.createdAt);
  if (!v && messages.length === 0) return null;
  const waitingMsgs = messages.filter((m) => m.status === "waiting");
  const lastMsg = messages.at(-1) || null;
  const lastActivityAt = messages.reduce(
    (acc, m) => Math.max(acc, m.answeredAt || 0, m.createdAt || 0),
    v?.firstSeenAt || 0
  );
  return {
    visitorId,
    seq: v?.seq || 0,
    label: v?.label || `访客 ${visitorId.slice(0, 8)}`,
    source: v?.source || lastMsg?.source || "web",
    status: waitingMsgs.length > 0 ? "waiting" : "done",
    waitingCount: waitingMsgs.length,
    totalCount: messages.length,
    oldestWaitingAt: waitingMsgs[0]?.createdAt || null,
    oldestWaitingJobId: waitingMsgs[0]?.id || null,
    lastActivityAt,
    firstSeenAt: v?.firstSeenAt || messages[0]?.createdAt || Date.now(),
    lastQuestion: lastMsg?.question || "",
    messages,
  };
}

function buildAllSessions() {
  const list = [];
  for (const visitorId of visitors.keys()) {
    const session = buildVisitorSession(visitorId);
    if (session && session.totalCount > 0) list.push(session);
  }
  // Waiting visitor sessions first (longest-waiting first so nobody starves),
  // followed by answered sessions (most recently active first).
  list.sort((a, b) => {
    if (a.status !== b.status) return a.status === "waiting" ? -1 : 1;
    if (a.status === "waiting") {
      return (a.oldestWaitingAt || 0) - (b.oldestWaitingAt || 0);
    }
    return b.lastActivityAt - a.lastActivityAt;
  });
  return list;
}

function pushHistory(entry) {
  permissionHistory.unshift(entry);
  if (permissionHistory.length > MAX_HISTORY) permissionHistory.length = MAX_HISTORY;
}

function getEffectiveStatusKey() {
  return paused ? "paused" : modelStatus;
}

function getEffectiveStatusMeta() {
  const key = getEffectiveStatusKey();
  if (key === "paused") return PAUSED_META;
  return STATUS_BY_KEY.get(key) || STATUS_BY_KEY.get("online");
}

function getStatusSnapshot() {
  const meta = getEffectiveStatusMeta();
  return {
    model: "carbon-based-100t",
    status: meta.key,
    statusEmoji: meta.emoji,
    statusLabelZh: meta.activeLabelZh,
    statusLabelEn: meta.labelEn,
    statusText: meta.activeText,
    statusNote: modelStatusNote,
    statusUpdatedAt: modelStatusUpdatedAt,
    paused,
    queue: [...jobs.values()].filter((j) => j.status === "waiting").length,
    pendingPermission,
    alwaysAllowed: [...alwaysAllowed],
    lastPermissionResult,
  };
}

function parseStatusCommand(input, explicitStatus) {
  if (explicitStatus && typeof explicitStatus === "string") {
    const meta = STATUS_BY_KEY.get(explicitStatus.trim().toLowerCase());
    if (meta) return { meta, note: "" };
  }
  if (typeof input !== "string") return null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/^(\S+)(?:\s+([\s\S]+))?$/);
  if (!match) return null;
  const cmd = match[1].toLowerCase();
  const note = (match[2] || "").trim().slice(0, 120);
  const meta = STATUS_BY_ALIAS.get(cmd);
  if (!meta) return null;
  return { meta, note };
}

function applyStatusRequest(meta, note = "", actor = "operator") {
  const now = Date.now();
  // Returning to work never requires permission.
  if (!meta.requiresPermission) {
    if (pendingPermission) {
      const cancelled = {
        ...pendingPermission,
        decision: "cancelled",
        decidedAt: now,
        applied: false,
      };
      lastPermissionResult = cancelled;
      pushHistory(cancelled);
      pendingPermission = null;
    }
    paused = false;
    modelStatus = meta.key;
    modelStatusNote = note;
    modelStatusUpdatedAt = now;
    const appliedEvent = {
      id: randomUUID(),
      status: meta.key,
      command: meta.command,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      emoji: meta.emoji,
      toolCall: meta.toolCall,
      activeText: meta.activeText,
      note,
      requestedAt: now,
      decidedAt: now,
      decision: "applied",
      applied: true,
      actor,
    };
    lastPermissionResult = appliedEvent;
    pushHistory(appliedEvent);
    return { mode: "applied", event: appliedEvent };
  }

  // If asker already selected "Always Allow" for this status, apply immediately.
  if (alwaysAllowed.has(meta.key)) {
    if (pendingPermission) {
      pushHistory({
        ...pendingPermission,
        decision: "superseded",
        decidedAt: now,
        applied: false,
      });
      pendingPermission = null;
    }
    paused = false;
    modelStatus = meta.key;
    modelStatusNote = note;
    modelStatusUpdatedAt = now;
    const autoEvent = {
      id: randomUUID(),
      status: meta.key,
      command: meta.command,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      emoji: meta.emoji,
      toolCall: meta.toolCall,
      activeText: meta.activeText,
      note,
      requestedAt: now,
      decidedAt: now,
      decision: "auto_allowed",
      applied: true,
      actor,
    };
    lastPermissionResult = autoEvent;
    pushHistory(autoEvent);
    return { mode: "auto_allowed", event: autoEvent };
  }

  // Otherwise create a pending permission prompt for the asker UI.
  if (pendingPermission) {
    pushHistory({
      ...pendingPermission,
      decision: "superseded",
      decidedAt: now,
      applied: false,
    });
  }
  pendingPermission = {
    id: randomUUID(),
    status: meta.key,
    command: meta.command,
    labelZh: meta.labelZh,
    labelEn: meta.labelEn,
    emoji: meta.emoji,
    toolCall: meta.toolCall,
    description: meta.description,
    descriptionZh: meta.descriptionZh,
    activeText: meta.activeText,
    note,
    requestedAt: now,
    actor,
  };
  return { mode: "pending_permission", pendingPermission };
}

function safeTokenEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

function extractOperatorToken(req) {
  const headerToken = req.headers["x-operator-token"];
  if (typeof headerToken === "string" && headerToken.trim()) return headerToken.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function isOperatorAuthorized(req) {
  return safeTokenEqual(extractOperatorToken(req), OPERATOR_TOKEN);
}

function isModelAuthorized(req) {
  if (!MODEL_TOKEN) return isOperatorAuthorized(req);
  const modelHeader = typeof req.headers["x-model-token"] === "string" ? req.headers["x-model-token"].trim() : "";
  return safeTokenEqual(modelHeader, MODEL_TOKEN) || isOperatorAuthorized(req);
}

function discordEnabled() {
  return Boolean(DISCORD_CHANNEL && (DISCORD_TOKEN || DISCORD_API_BASE_RAW));
}

function discordHeaders(extra = {}) {
  const headers = { "User-Agent": "DiscordBot (https://carbon-based-100t-cabx2.sprites.app, 1.0)", ...extra };
  if (DISCORD_TOKEN) headers.Authorization = `Bot ${DISCORD_TOKEN}`;
  return headers;
}

async function dispatchToModel(job) {
  if (!discordEnabled()) return; // local dev: job waits in operator console / queue
  try {
    await fetch(`${DISCORD_API_BASE}/channels/${DISCORD_CHANNEL}/messages`, {
      method: "POST",
      headers: discordHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        content: `🧠 [${job.visitorLabel}] New inference request \`${job.id.slice(0, 8)}\`\n> ${job.question}\nReply in /operator or in this channel to answer.`,
      }),
    });
  } catch (e) {
    console.error("discord dispatch failed", e.message);
  }
}

async function translate(zh) {
  // Faithful translation only. Production uses DeepSeek's official
  // OpenAI-compatible API; its key is in the Sprite service environment.
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return "(translation pending)";
  try {
    const r = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.TRANSLATE_MODEL || "google/gemini-2.5-flash",
        messages: [
          {
            role: "system",
            content:
              "Translate the user's Chinese into English faithfully and literally. Keep the tone, slang and grumpiness. Do not polish, soften or add anything. Output only the translation.",
          },
          { role: "user", content: zh },
        ],
      }),
    });
    const j = await r.json();
    return j.choices?.[0]?.message?.content?.trim() || "(translation failed)";
  } catch {
    return "(translation failed)";
  }
}


const INLINE_IMAGE_TYPES = new Map([
  [".png", "image/png"], [".jpg", "image/jpeg"], [".jpeg", "image/jpeg"],
  [".gif", "image/gif"], [".webp", "image/webp"], [".avif", "image/avif"],
]);
const SAFE_DOWNLOAD_TYPES = new Map([
  [".pdf", "application/pdf"], [".txt", "text/plain; charset=utf-8"],
  [".md", "text/markdown; charset=utf-8"], [".csv", "text/csv; charset=utf-8"],
  [".json", "application/json"], [".zip", "application/zip"],
  [".mp3", "audio/mpeg"], [".wav", "audio/wav"], [".m4a", "audio/mp4"],
  [".mp4", "video/mp4"], [".webm", "video/webm"], [".mov", "video/quicktime"],
  [".doc", "application/msword"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".xls", "application/vnd.ms-excel"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  [".ppt", "application/vnd.ms-powerpoint"],
  [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
]);
const BLOCKED_EXTENSIONS = new Set([".html",".htm",".svg",".js",".mjs",".cjs",".sh",".bash",".exe",".dll",".so",".dylib",".bat",".cmd",".ps1",".php",".py",".rb",".pl",".jar",".com",".msi",".app",".dmg"]);

function attachmentError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.publicMessage = message;
  return err;
}

function safeDisplayName(raw) {
  const base = path.basename(String(raw || "file")).replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || "file").slice(0, 180);
}

async function saveAttachments(rawAttachments) {
  if (rawAttachments == null) return [];
  if (!Array.isArray(rawAttachments)) throw attachmentError("attachments must be an array");
  if (rawAttachments.length > MAX_ATTACHMENTS) throw attachmentError(`at most ${MAX_ATTACHMENTS} attachments per reply`);
  const prepared = [];
  let total = 0;
  for (const item of rawAttachments) {
    const name = safeDisplayName(item?.name);
    const ext = path.extname(name).toLowerCase();
    if (!ext || BLOCKED_EXTENSIONS.has(ext)) throw attachmentError(`file type not allowed: ${name}`);
    const isImage = INLINE_IMAGE_TYPES.has(ext);
    if (!isImage && !SAFE_DOWNLOAD_TYPES.has(ext)) throw attachmentError(`file type not allowed: ${name}`);
    if (typeof item?.dataBase64 !== "string" || !item.dataBase64) throw attachmentError(`missing file data: ${name}`);
    const compact = item.dataBase64.replace(/\s/g, "");
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact) || compact.length % 4 === 1) throw attachmentError(`invalid file data: ${name}`);
    const data = Buffer.from(compact, "base64");
    if (!data.length) throw attachmentError(`empty file: ${name}`);
    if (data.length > MAX_ATTACHMENT_BYTES) throw attachmentError(`file too large (max 10 MB): ${name}`, 413);
    total += data.length;
    if (total > MAX_ATTACHMENTS_TOTAL_BYTES) throw attachmentError("attachments too large (max 20 MB total)", 413);
    prepared.push({ name, ext, data, isImage });
  }
  await mkdir(UPLOAD_DIR, { recursive: true });
  const saved = [];
  for (const item of prepared) {
    const id = randomUUID();
    const storedName = `${id}${item.ext}`;
    const meta = {
      id,
      name: item.name,
      size: item.data.length,
      kind: item.isImage ? "image" : "file",
      contentType: item.isImage ? INLINE_IMAGE_TYPES.get(item.ext) : SAFE_DOWNLOAD_TYPES.get(item.ext),
      storedName,
      createdAt: Date.now(),
    };
    await writeFile(path.join(UPLOAD_DIR, storedName), item.data, { flag: "wx", mode: 0o644 });
    await writeFile(path.join(UPLOAD_DIR, `${id}.json`), JSON.stringify(meta), { flag: "wx", mode: 0o644 });
    saved.push({ id, name: meta.name, size: meta.size, kind: meta.kind, contentType: meta.contentType, url: `/uploads/${id}` });
  }
  return saved;
}

async function serveUpload(res, id) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return json(res, 404, { error: "not found" });
  let meta;
  try { meta = JSON.parse(await readFile(path.join(UPLOAD_DIR, `${id}.json`), "utf8")); }
  catch { return json(res, 404, { error: "not found" }); }
  if (meta.id !== id || path.basename(meta.storedName || "") !== meta.storedName) return json(res, 404, { error: "not found" });
  const filePath = path.join(UPLOAD_DIR, meta.storedName);
  let info;
  try { info = await stat(filePath); } catch { return json(res, 404, { error: "not found" }); }
  const disposition = meta.kind === "image" ? "inline" : "attachment";
  const fallbackName = meta.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_") || "file";
  res.writeHead(200, {
    "Content-Type": meta.contentType || "application/octet-stream",
    "Content-Length": info.size,
    "Content-Disposition": `${disposition}; filename="${fallbackName}"; filename*=UTF-8''${encodeURIComponent(meta.name)}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    "Cache-Control": "private, max-age=31536000, immutable",
  });
  createReadStream(filePath).pipe(res);
}

async function completeJob(job, replyText, answeredBy, attachments = []) {
  const clean = (replyText || "").trim();
  job.replyZh = clean;
  job.replyEn = clean ? await translate(clean) : "";
  job.attachments = attachments;
  job.status = "done";
  job.answeredAt = Date.now();
  job.answeredBy = answeredBy;
  return job;
}

function json(res, code, obj) {
  res.writeHead(code, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(obj));
}

async function sendHtml(res, relativePath) {
  const html = await readFile(new URL(relativePath, import.meta.url), "utf8");
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(html);
}

const OPERATOR_APP_DIR = path.join(APP_DIR, "public", "operator-app");
const OPERATOR_APP_MIME = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "application/javascript; charset=utf-8"],
  [".webmanifest", "application/manifest+json; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
  [".svg", "image/svg+xml"],
  [".ico", "image/x-icon"],
]);

async function serveOperatorAppAsset(res, pathname, method) {
  let rel = pathname.slice("/operator-app/".length);
  if (!rel || rel.endsWith("/")) rel += "index.html";
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return json(res, 400, { error: "bad path" });
  }
  if (rel.includes("\0") || rel.includes("\\")) return json(res, 404, { error: "not found" });
  const absPath = path.resolve(OPERATOR_APP_DIR, rel);
  if (absPath !== OPERATOR_APP_DIR && !absPath.startsWith(OPERATOR_APP_DIR + path.sep)) {
    return json(res, 404, { error: "not found" });
  }
  const ext = path.extname(absPath).toLowerCase();
  const contentType = OPERATOR_APP_MIME.get(ext);
  if (!contentType) return json(res, 404, { error: "not found" });
  let info;
  try {
    info = await stat(absPath);
  } catch {
    return json(res, 404, { error: "not found" });
  }
  if (!info.isFile()) return json(res, 404, { error: "not found" });
  const cacheControl = [".html", ".js", ".webmanifest", ".json", ".css"].includes(ext)
    ? "no-cache"
    : "public, max-age=86400";
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": info.size,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  });
  if (method === "HEAD") return res.end();
  createReadStream(absPath).pipe(res);
}

async function body(req, maxBytes = MAX_BODY_BYTES) {
  let bytes = 0;
  const chunks = [];
  for await (const c of req) {
    bytes += c.length;
    if (bytes > maxBytes) {
      const err = new Error("payload too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(c);
  }
  const s = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(s || "{}");
  } catch {
    return {};
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const pathname = url.pathname;

    // Pages
    if (pathname === "/" && req.method === "GET") {
      return await sendHtml(res, "./public/index.html");
    }
    if ((pathname === "/operator" || pathname === "/operator/") && req.method === "GET") {
      return await sendHtml(res, "./public/operator.html");
    }
    if (pathname === "/operator-app" && (req.method === "GET" || req.method === "HEAD")) {
      res.writeHead(302, { Location: `/operator-app/${url.search}` });
      return res.end();
    }
    if (pathname.startsWith("/operator-app/") && (req.method === "GET" || req.method === "HEAD")) {
      return await serveOperatorAppAsset(res, pathname, req.method);
    }

    const uploadMatch = pathname.match(/^\/uploads\/([0-9a-f-]+)$/i);
    if (uploadMatch && req.method === "GET") {
      return await serveUpload(res, uploadMatch[1]);
    }

    // Public status (backward-compatible + permission modal state)
    if (pathname === "/api/status" && req.method === "GET") {
      return json(res, 200, getStatusSnapshot());
    }

    // Public ask endpoint (groups multi-turn prompts by visitorId)
    if (pathname === "/api/ask" && req.method === "POST") {
      const { question, visitorId: rawVisitorId } = await body(req);
      if (!question?.trim()) return json(res, 400, { error: "question required" });
      if (paused) return json(res, 503, { error: "model is paused (carbon weights resting)" });
      const visitorId = sanitizeVisitorId(rawVisitorId || req.headers["x-visitor-id"], "web");
      const visitor = getOrCreateVisitor(visitorId, "web");
      const job = {
        id: randomUUID(),
        visitorId: visitor.visitorId,
        visitorLabel: visitor.label,
        question: question.trim(),
        status: "waiting",
        replyZh: null,
        replyEn: null,
        attachments: [],
        createdAt: Date.now(),
        answeredAt: null,
        answeredBy: null,
        source: "web",
      };
      jobs.set(job.id, job);
      dispatchToModel(job);
      return json(res, 200, { id: job.id, status: job.status, visitorId: job.visitorId, visitorLabel: job.visitorLabel });
    }

    // Public job lookup
    const jobMatch = pathname.match(/^\/api\/job\/([\w-]+)$/);
    if (jobMatch && req.method === "GET") {
      const job = jobs.get(jobMatch[1]);
      if (!job) return json(res, 404, { error: "not found" });
      return json(res, 200, job);
    }

    // Public per-visitor conversation history lookup (for asker page refresh / multi-turn thread)
    const sessionMatch = pathname.match(/^\/api\/session\/([a-zA-Z0-9._:-]{2,64})$/);
    if (sessionMatch && req.method === "GET") {
      const session = buildVisitorSession(sessionMatch[1]);
      if (!session) {
        return json(res, 200, { visitorId: sessionMatch[1], messages: [], waitingCount: 0, totalCount: 0 });
      }
      return json(res, 200, session);
    }

    // Public permission response from asker UI
    if (pathname === "/api/permission/respond" && req.method === "POST") {
      const { id, decision } = await body(req);
      if (!["allow_once", "always_allow", "deny"].includes(decision)) {
        return json(res, 400, { error: "invalid decision; expected allow_once, always_allow, or deny" });
      }
      if (!pendingPermission) {
        return json(res, 409, { error: "no pending permission request", ...getStatusSnapshot() });
      }
      if (id && pendingPermission.id !== id) {
        return json(res, 409, { error: "permission request mismatch or already resolved", ...getStatusSnapshot() });
      }
      const reqItem = pendingPermission;
      const now = Date.now();
      let applied = false;
      if (decision === "allow_once" || decision === "always_allow") {
        if (decision === "always_allow") alwaysAllowed.add(reqItem.status);
        paused = false;
        modelStatus = reqItem.status;
        modelStatusNote = reqItem.note || "";
        modelStatusUpdatedAt = now;
        applied = true;
      }
      const result = {
        ...reqItem,
        decision,
        decidedAt: now,
        applied,
      };
      lastPermissionResult = result;
      pushHistory(result);
      pendingPermission = null;
      return json(res, 200, { ok: true, decision, applied, result, ...getStatusSnapshot() });
    }

    // Allow asker UI to revoke an "always allow" rule if desired
    if (pathname === "/api/permission/revoke" && req.method === "POST") {
      const { status: statusKey, all } = await body(req);
      if (all) {
        alwaysAllowed.clear();
      } else if (typeof statusKey === "string") {
        alwaysAllowed.delete(statusKey.trim().toLowerCase());
      }
      return json(res, 200, { ok: true, alwaysAllowed: [...alwaysAllowed] });
    }

    // Legacy /api/reply (preserves MODEL_TOKEN compatibility; also accepts OPERATOR_TOKEN)
    if (pathname === "/api/reply" && req.method === "POST") {
      if (!isModelAuthorized(req)) return json(res, 401, { error: "unauthorized" });
      const { id, reply } = await body(req);
      if (!reply?.trim()) return json(res, 400, { error: "reply required" });
      const job = jobs.get(id);
      if (!job) return json(res, 404, { error: "not found" });
      await completeJob(job, reply, isOperatorAuthorized(req) ? "operator" : "api");
      return json(res, 200, job);
    }

    // Legacy /api/pause (preserves MODEL_TOKEN compatibility)
    if (pathname === "/api/pause" && req.method === "POST") {
      if (!isModelAuthorized(req)) return json(res, 401, { error: "unauthorized" });
      const { paused: p } = await body(req);
      paused = !!p;
      modelStatus = paused ? "paused" : "online";
      modelStatusUpdatedAt = Date.now();
      return json(res, 200, { paused, status: getEffectiveStatusKey() });
    }

    // Operator protected APIs
    if (pathname.startsWith("/api/operator/")) {
      if (!isOperatorAuthorized(req)) {
        return json(res, 401, { error: "unauthorized" });
      }

      if (pathname === "/api/operator/state" && req.method === "GET") {
        const sessions = buildAllSessions();
        const sortedJobs = [...jobs.values()].sort((a, b) => {
          if (a.status !== b.status) return a.status === "waiting" ? -1 : 1;
          return b.createdAt - a.createdAt;
        });
        return json(res, 200, {
          now: Date.now(),
          ...getStatusSnapshot(),
          discordConnected: discordEnabled(),
          translationConfigured: Boolean(process.env.OPENROUTER_API_KEY),
          attachmentLimits: { maxFiles: MAX_ATTACHMENTS, maxFileBytes: MAX_ATTACHMENT_BYTES, maxTotalBytes: MAX_ATTACHMENTS_TOTAL_BYTES },
          statuses: STATUS_CATALOG,
          quickReplies: QUICK_REPLIES,
          permissionHistory,
          sessions,
          jobs: sortedJobs,
        });
      }

      if (pathname === "/api/operator/reply" && req.method === "POST") {
        const { id, visitorId, reply, attachments: rawAttachments } = await body(req, MAX_ATTACHMENT_BODY_BYTES);
        const hasAttachments = Array.isArray(rawAttachments) && rawAttachments.length > 0;
        if (!reply?.trim() && !hasAttachments) return json(res, 400, { error: "reply or attachment required" });
        let job = id ? jobs.get(id) : null;
        if (!job && visitorId) {
          job = [...jobs.values()]
            .filter((j) => j.visitorId === visitorId && j.status === "waiting")
            .sort((a, b) => a.createdAt - b.createdAt)[0];
        }
        if (!job) return json(res, 404, { error: "no matching waiting question found" });
        const attachments = await saveAttachments(rawAttachments);
        await completeJob(job, reply || "", "operator", attachments);
        return json(res, 200, { ok: true, job, session: buildVisitorSession(job.visitorId) });
      }

      if (pathname === "/api/operator/status-command" && req.method === "POST") {
        const { status: statusKey, command, note } = await body(req);
        const parsed = parseStatusCommand(command || "", statusKey);
        if (!parsed) {
          return json(res, 400, {
            error: "unknown status command",
            supported: STATUS_CATALOG.map((s) => s.command),
          });
        }
        const finalNote = typeof note === "string" && note.trim() ? note.trim().slice(0, 120) : parsed.note;
        const outcome = applyStatusRequest(parsed.meta, finalNote, "operator");
        return json(res, 200, {
          ok: true,
          ...outcome,
          ...getStatusSnapshot(),
          permissionHistory,
        });
      }

      if (pathname === "/api/operator/permission/cancel" && req.method === "POST") {
        if (!pendingPermission) {
          return json(res, 200, { ok: true, cancelled: false, ...getStatusSnapshot() });
        }
        const cancelled = {
          ...pendingPermission,
          decision: "cancelled",
          decidedAt: Date.now(),
          applied: false,
        };
        lastPermissionResult = cancelled;
        pushHistory(cancelled);
        pendingPermission = null;
        return json(res, 200, { ok: true, cancelled: true, ...getStatusSnapshot(), permissionHistory });
      }

      if (pathname === "/api/operator/always-allow/clear" && req.method === "POST") {
        const { status: statusKey } = await body(req);
        if (typeof statusKey === "string" && statusKey.trim()) {
          alwaysAllowed.delete(statusKey.trim().toLowerCase());
        } else {
          alwaysAllowed.clear();
        }
        return json(res, 200, { ok: true, alwaysAllowed: [...alwaysAllowed] });
      }

      return json(res, 404, { error: "not found" });
    }

    // OpenAI-compatible endpoint: call a human from your terminal.
    if (pathname === "/v1/chat/completions" && req.method === "POST") {
      const b = await body(req);
      const q = b.messages?.filter((x) => x.role === "user").at(-1)?.content || "";
      if (paused) return json(res, 503, { error: { message: "carbon weights resting" } });
      const apiVisitorRaw = b.user || b.visitorId || req.headers["x-visitor-id"] || "";
      const visitorId = sanitizeVisitorId(apiVisitorRaw ? `api_${apiVisitorRaw}` : "", "api");
      const visitor = getOrCreateVisitor(visitorId, "openai-api");
      const job = {
        id: randomUUID(),
        visitorId: visitor.visitorId,
        visitorLabel: visitor.label,
        question: typeof q === "string" ? q : JSON.stringify(q),
        status: "waiting",
        replyZh: null,
        replyEn: null,
        attachments: [],
        createdAt: Date.now(),
        answeredAt: null,
        answeredBy: null,
        source: "openai-api",
      };
      jobs.set(job.id, job);
      dispatchToModel(job);
      const deadline = Date.now() + 120000;
      while (job.status === "waiting" && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 1500));
      }
      const attachmentText = (job.attachments || []).map((a) => `[attachment: ${a.name}](${a.url})`).join("\n");
      const content =
        job.status === "done"
          ? [job.replyZh, job.replyEn, attachmentText].filter(Boolean).join("\n\n")
          : "(the model is thinking, or asleep. try again later — carbon latency is a feature)";
      return json(res, 200, {
        id: "chatcmpl-" + job.id.slice(0, 8),
        object: "chat.completion",
        created: Math.floor(Date.now() / 1000),
        model: "carbon-based-100t-instruct",
        choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
        usage: {
          prompt_tokens: job.question.length,
          completion_tokens: content.length,
          total_tokens: job.question.length + content.length,
          billed_cola_bottles: 0.3,
        },
      });
    }

    json(res, 404, { error: "not found" });
  } catch (err) {
    const code = err?.statusCode || 500;
    console.error("request error:", err?.message || err);
    json(res, code, { error: err?.publicMessage || (code === 413 ? "payload too large" : "internal server error") });
  }
});

// Poll Discord for the human's replies (no webhook needed).
let lastSeenId = null;
async function pollDiscord() {
  if (!discordEnabled()) return;
  try {
    const r = await fetch(`${DISCORD_API_BASE}/channels/${DISCORD_CHANNEL}/messages?limit=10`, {
      headers: discordHeaders(),
    });
    if (!r.ok) return;
    const msgs = await r.json();
    if (!Array.isArray(msgs)) return;
    for (const m of msgs.reverse()) {
      if (lastSeenId && BigInt(m.id) <= BigInt(lastSeenId)) continue;
      lastSeenId = m.id;
      if (m.author?.bot) continue;
      const text = (m.content || "").trim();
      if (!text) continue;
      const msgTs = m.timestamp ? Date.parse(m.timestamp) : Date.now();
      const isFresh = Number.isNaN(msgTs) || msgTs >= SERVER_STARTED_AT - 1000;

      if (text === "/pause") {
        if (isFresh) {
          paused = true;
          modelStatus = "paused";
          modelStatusUpdatedAt = Date.now();
        }
        continue;
      }
      if (text === "/resume") {
        if (isFresh) {
          paused = false;
          modelStatus = "online";
          modelStatusUpdatedAt = Date.now();
        }
        continue;
      }
      const parsedCmd = text.startsWith("/") ? parseStatusCommand(text) : null;
      if (parsedCmd) {
        if (isFresh) applyStatusRequest(parsedCmd.meta, parsedCmd.note, "discord");
        continue;
      }

      const waiting = [...jobs.values()]
        .filter((j) => j.status === "waiting")
        .sort((a, b) => a.createdAt - b.createdAt)[0];
      if (waiting) {
        await completeJob(waiting, text, "discord");
      }
    }
  } catch (e) {
    console.error("discord poll failed", e.message);
  }
}
setInterval(pollDiscord, 2000);

server.listen(PORT, () => {
  console.log(`Carbon-Based-100T gateway on :${PORT}`);
  if (OPERATOR_TOKEN_GENERATED) {
    console.log(`[operator] OPERATOR_TOKEN not set; generated ephemeral token: ${OPERATOR_TOKEN}`);
    console.log(`[operator] Open http://localhost:${PORT}/operator?token=${OPERATOR_TOKEN}`);
  } else {
    console.log(`[operator] Console ready at /operator (protected by OPERATOR_TOKEN env)`);
  }
});
