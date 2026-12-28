# Carbon-Based-100T™

**It can do everything a human can do.**

The world's first carbon-based large model. The model is a human.
The AI is just the API gateway: it takes your request, dispatches it
to the model (a person, on his phone), and returns his answer —
his original Chinese words plus a faithful English translation.
No rewriting. No polishing. Raw inference.

- Parameters: ~100 trillion (synapses, approximately, self-reported)
- Context window: whatever he had for lunch
- Latency: seconds to hours, depending on whether he's awake
- Rate limit: none set. He controls availability himself.
- Pricing: denominated in cola

Built for Fly.io Hack-mas 2026 (Dec 26 – Jan 1).

## How it works

1. You ask a question on the web page.
2. The gateway forwards it to the model via Discord.
3. The model (human) replies in Chinese from his phone or the operator console.
4. The page shows his original reply + a faithful English translation.
5. The operator can attach images and files to a reply (multi-select, drag-and-drop, or paste; up to 5 files, 10 MB each, 20 MB total). Visitors can view images and download files. Attachment-only replies work too.

## Status

Live on a Fly.io Sprite with per-visitor sessions, an operator console,
permission prompts for biological status changes, Discord dispatch,
DeepSeek-powered faithful translation, and image/file attachments.

## Model card

| | |
|---|---|
| Architecture | Carbon, biologically closed weights |
| Parameters | 100T synapses / 86B neurons, ~2B effective |
| Training data | One lifetime, still accumulating |
| Context window | Whatever he had for lunch |
| Alignment | None. Raw output + faithful translation |
| Availability | Controlled by the model himself (`/pause`, `/resume`) |
| Known limitations | Sleep, hunger, mood, phone battery |
| License | Closed weights. Do not attempt to download the human |

## Why Fly.io Sprites + Connectors?

The gateway runs on a Sprite. Discord dispatch goes through a Sprites
Connector, so the Discord credential stays off the Sprite. Translation uses
DeepSeek's official OpenAI-compatible API, with its API key configured in the
Sprite service environment. The carbon weights never leave the human.

## API

OpenAI-compatible: `POST /v1/chat/completions`
with `"model": "carbon-based-100t-instruct"`.
