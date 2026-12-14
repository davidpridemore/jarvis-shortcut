# Other LLM-for-Siri shortcuts (reviewed December 2026)

None of these projects lets the AI pick a phone action (call, message, alarm, setting) and then
carries it out. Nearly all are chat-only. That gap is why Jarvis exists.

| Project | What it does | AI / key | Last activity | Works now? |
|---|---|---|---|---|
| [Yue-Yang/ChatGPT-Siri](https://github.com/Yue-Yang/ChatGPT-Siri) | Voice chat with follow-ups, custom system prompt, saved transcripts. Chat only. | OpenAI (gpt-5.2, gpt-4o) or any OpenAI-compatible endpoint; paid key | Feb 2026 | Probably; open issues about token limits and voice input |
| [fatwang2/siri-ultra](https://github.com/fatwang2/siri-ultra) | Chat with live web search and page summaries. No phone control. | Any model via your own Cloudflare Worker | Jun 2026 | Likely, if you host it; default model may be retired |
| [twilsonco/sirishortcuts](https://github.com/twilsonco/sirishortcuts) | ChatGPT/Gemini assistants plus weather and calendar helpers. Fixed tasks only. | ChatGPT app or OpenAI/Gemini keys | Oct 2025 | Probably |
| [S-GPT (MacStories)](https://www.macstories.net/ios/introducing-s-gpt-a-shortcut-to-connect-openais-chatgpt-with-native-features-of-apples-operating-systems/) | Best native integration of the old projects (calendar, reminders, clipboard, Live Text, Music), triggered by fixed keywords | OpenAI key; `gpt-3.5-turbo` hard-coded | Apr 2023 | Broken as shipped: that model was shut down in Oct 2026 |
| [nicolodiamante/SiriGPT](https://github.com/nicolodiamante/SiriGPT) | Chat, image generation, transcription | OpenAI key | Aug 2024 | Uncertain, unmaintained |
| AzureGPT-Siri, Kimi-Siri, siri-chatgpt, apple-shortcut-llm-for-siri | Forks or early chat shortcuts | Various | 2023–2024 | Stale or likely broken |

Not checked on a phone; status is from repositories, issues and model deprecation notices.

**Best of the rest:** ChatGPT-Siri: active, popular, works with current models, but chat-only
and needs a paid API key.

**Ideas taken or worth taking:**
- Follow-up loop and an editable system prompt (ChatGPT-Siri) — Jarvis has both.
- Context injection: date, calendar, reminders (S-GPT) — Jarvis has it; clipboard is a candidate.
- Web-search grounding (siri-ultra) — candidate.
- iOS 26 **Use Model** can return a Dictionary directly and needs no key; a possible
  alternative or fallback to the Claude app.
