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
3. The model (human) replies in Chinese from his phone.
4. The page shows his original reply + a faithful English translation.

## Status

Day 1: minimal loop under construction.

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

The gateway runs on a Sprite. External calls (Discord dispatch,
translation) go through Sprites Connectors, so no API keys live
on the Sprite itself. The carbon weights never leave the human.

## API

OpenAI-compatible: `POST /v1/chat/completions`
with `"model": "carbon-based-100t-instruct"`.
