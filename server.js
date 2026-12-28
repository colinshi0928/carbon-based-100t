// Carbon-Based-100T gateway. Zero dependencies, Node >= 18.
// The model is a human. This server only dispatches and displays.
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const PORT = process.env.PORT || 8080;
const DISCORD_TOKEN = process.env.DISCORD_BOT_TOKEN || "";
const DISCORD_CHANNEL = process.env.DISCORD_CHANNEL_ID || "";
const DISCORD_API_BASE = (process.env.DISCORD_API_BASE || "https://discord.com/api/v10").replace(/\/$/, "");
const USING_SPRITE_GATEWAY = DISCORD_API_BASE.includes('sprite.internal');
const MODEL_TOKEN = process.env.MODEL_TOKEN || ""; // guards /api/reply
const jobs = new Map(); // id -> {id, question, status, replyZh, replyEn, createdAt}
let paused = false;

async function dispatchToModel(job) {
  if ((!DISCORD_TOKEN && !USING_SPRITE_GATEWAY) || !DISCORD_CHANNEL) return; // local dev: job waits in queue
  try {
    await fetch(`${DISCORD_API_BASE}/channels/${DISCORD_CHANNEL}/messages`, {
      method: "POST",
      headers: { ...(DISCORD_TOKEN ? { Authorization: `Bot ${DISCORD_TOKEN}` } : {}), 'User-Agent': 'CarbonBased100T (https://github.com/colinshi0928/carbon-based-100t, 1.0)', "Content-Type": "application/json" },
      body: JSON.stringify({ allowed_mentions: { parse: [] }, content: `🧠 New inference request \`${job.id.slice(0, 8)}\`\n> ${job.question}\nReply in this channel to answer.` }),
    });
  } catch (e) { console.error("discord dispatch failed", e.message); }
}

async function translate(zh) {
  // Faithful translation only. Uses OpenRouter if configured (via Sprites
  // Connector in production, key never lives on the Sprite), else echoes.
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return "(translation pending)";
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.TRANSLATE_MODEL || "google/gemini-2.5-flash",
        messages: [
          { role: "system", content: "Translate the user's Chinese into English faithfully and literally. Keep the tone, slang and grumpiness. Do not polish, soften or add anything. Output only the translation." },
          { role: "user", content: zh },
        ],
      }),
    });
    const j = await r.json();
    return j.choices?.[0]?.message?.content?.trim() || "(translation failed)";
  } catch { return "(translation failed)"; }
}

function json(res, code, obj) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(obj));
}
async function body(req) {
  let s = "";
  for await (const c of req) s += c;
  try { return JSON.parse(s || "{}"); } catch { return {}; }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/" && req.method === "GET") {
    const html = await readFile(new URL("./public/index.html", import.meta.url), "utf8");
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(html);
  }
  if (url.pathname === "/api/status") {
    return json(res, 200, { model: "carbon-based-100t", status: paused ? "paused" : "online", queue: [...jobs.values()].filter(j => j.status === "waiting").length });
  }
  if (url.pathname === "/api/ask" && req.method === "POST") {
    const { question } = await body(req);
    if (!question?.trim()) return json(res, 400, { error: "question required" });
    if (paused) return json(res, 503, { error: "model is paused (carbon weights resting)" });
    const job = { id: randomUUID(), question: question.trim(), status: "waiting", replyZh: null, replyEn: null, createdAt: Date.now() };
    jobs.set(job.id, job);
    dispatchToModel(job);
    return json(res, 200, { id: job.id, status: job.status });
  }
  const m = url.pathname.match(/^\/api\/job\/([\w-]+)$/);
  if (m && req.method === "GET") {
    const job = jobs.get(m[1]);
    if (!job) return json(res, 404, { error: "not found" });
    return json(res, 200, job);
  }
  // The human model answers here (or via Discord polling, wired in production).
  if (url.pathname === "/api/reply" && req.method === "POST") {
    if (MODEL_TOKEN && req.headers["x-model-token"] !== MODEL_TOKEN) return json(res, 401, { error: "unauthorized" });
    const { id, reply } = await body(req);
    const job = jobs.get(id);
    if (!job) return json(res, 404, { error: "not found" });
    job.replyZh = reply;
    job.replyEn = await translate(reply);
    job.status = "done";
    return json(res, 200, job);
  }
  if (url.pathname === "/api/pause" && req.method === "POST") {
    if (MODEL_TOKEN && req.headers["x-model-token"] !== MODEL_TOKEN) return json(res, 401, { error: "unauthorized" });
    const { paused: p } = await body(req);
    paused = !!p;
    return json(res, 200, { paused });
  }
  // OpenAI-compatible endpoint: call a human from your terminal.
  if (url.pathname === "/v1/chat/completions" && req.method === "POST") {
    const b = await body(req);
    const q = b.messages?.filter(x => x.role === "user").at(-1)?.content || "";
    if (paused) return json(res, 503, { error: { message: "carbon weights resting" } });
    const job = { id: randomUUID(), question: q, status: "waiting", replyZh: null, replyEn: null, createdAt: Date.now() };
    jobs.set(job.id, job);
    dispatchToModel(job);
    const deadline = Date.now() + 120000;
    while (job.status === "waiting" && Date.now() < deadline) await new Promise(r => setTimeout(r, 1500));
    const content = job.status === "done"
      ? `${job.replyZh}\n\n${job.replyEn}`
      : "(the model is thinking, or asleep. try again later — carbon latency is a feature)";
    return json(res, 200, {
      id: "chatcmpl-" + job.id.slice(0, 8), object: "chat.completion", created: Math.floor(Date.now() / 1000),
      model: "carbon-based-100t-instruct",
      choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
      usage: { prompt_tokens: q.length, completion_tokens: content.length, total_tokens: q.length + content.length, billed_cola_bottles: 0.3 },
    });
  }
  json(res, 404, { error: "not found" });
});

// Poll Discord for the human's replies (no webhook needed).
let lastSeenId = null;
async function pollDiscord() {
  if ((!DISCORD_TOKEN && !USING_SPRITE_GATEWAY) || !DISCORD_CHANNEL) return;
  try {
    const r = await fetch(`${DISCORD_API_BASE}/channels/${DISCORD_CHANNEL}/messages?limit=10`, {
      headers: { ...(DISCORD_TOKEN ? { Authorization: `Bot ${DISCORD_TOKEN}` } : {}), 'User-Agent': 'CarbonBased100T (https://github.com/colinshi0928/carbon-based-100t, 1.0)' },
    });
    if (!r.ok) return;
    const msgs = await r.json();
    for (const m of msgs.reverse()) {
      if (lastSeenId && BigInt(m.id) <= BigInt(lastSeenId)) continue;
      lastSeenId = m.id;
      if (m.author?.bot) continue;
      const text = (m.content || "").trim();
      if (!text) continue;
      if (text === "/pause") { paused = true; continue; }
      if (text === "/resume") { paused = false; continue; }
      const waiting = [...jobs.values()].filter(j => j.status === "waiting").sort((a,b)=>a.createdAt-b.createdAt)[0];
      if (waiting) {
        waiting.replyZh = text;
        waiting.replyEn = await translate(text);
        waiting.status = "done";
      }
    }
  } catch (e) { console.error("discord poll failed", e.message); }
}
setInterval(pollDiscord, 2000);

server.listen(PORT, () => console.log(`Carbon-Based-100T gateway on :${PORT}`));
