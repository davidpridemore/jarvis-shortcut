# Jarvis — an OpenCode-powered voice assistant for iPhone

Jarvis is an Apple Shortcut that replaces most of what you use Siri for. You speak, an
OpenCode server works out what you want and answers with a small JSON command (with on-device
Locally AI as fallback), and the shortcut runs that command with native iOS
actions: calls, messages, alarms, timers, weather, directions, music, phone settings and more.
It keeps listening for follow-ups until you say stop or stay quiet (with a safety limit of 100 turns),
so it feels like a conversation.

The shortcut is generated from code (`src/build.js`), so it can be built and signed on
**Windows or Linux — no Mac needed**.

> Status: personal project, work in progress. Many actions are encoded from memory of the
> Shortcuts file format and have not all been confirmed on a phone yet. See
> [docs/ACTIONS.md](docs/ACTIONS.md) for what each action does and its status.

## What it can do

| Area | Examples |
|---|---|
| Questions & chat | "How far is the moon?", "Let's talk" (continuous voice conversation) |
| Daily summary | "Good morning", "What's my day?" (calendar, reminders, weather) |
| Calendar & reminders | "Lunch with Sam Friday at 1", "Remind me at 5 to call mom", "Add milk to my grocery list" |
| Notes | "Take a note: the wifi password is on the router" |
| Calls & messages | "Call Alex", "FaceTime Alex", "Text Alex I'm late" (reads it back, asks before sending), WhatsApp, Signal |
| Location | "Where am I?", "Send Alex my location", "Remember where I parked", "Take me to my car" |
| Clock | "Wake me at 6:30", "10 minute timer", "Open the stopwatch" |
| Weather | "Weather?", "Weather tomorrow in Munich", "Weather this week in Austin" |
| Navigation | "Directions to the airport", "Find a pharmacy nearby" (Google Maps) |
| Music | "Play Amon Amarth" (Spotify), "Pause", "Next song", "What song is this?" (Shazam) |
| Phone settings | Flashlight, volume, brightness, Do Not Disturb, Wi-Fi, Bluetooth, Low Power Mode, battery level |
| Camera & screen | "What is this?" (snaps a photo and asks OpenCode), "Read this sign", "Translate this menu", "Summarize my screen" |
| Apps & web | "Open Instagram", "When does the pharmacy close?", "Look up…" (Tavily search API, free key; the on-device model answers from the results and shows the best links: [details](docs/ACTIONS.md)) |
| Your own AI | "Use my PC" (your own model, e.g. Ollama), "Use Groq", "Debug mode on" ([details](#bring-your-own-model)) |
| Your computers | "Shut down the Linux box", "Scan the Jellyfin libraries", "Send my last 5 photos to Linux", "Super Mario Bros is the wrong movie, it's Gone with the Wind" ([details](#control-your-computers)) |

It listens and speaks in the languages you pick in setup (English, German, Spanish, French, Italian,
Portuguese, Dutch, Polish, Turkish, Japanese), including mixed speech like Denglish or Spanglish
and garbled dictation (see [Languages](#languages)).

**Help wanted:** CarPlay, especially music, is the weakest part. See
[Help wanted: CarPlay](#help-wanted-carplay).

## Requirements

- iPhone with iOS 18 or later (Vocal Shortcuts need iOS 18).
- An **OpenCode** server (`opencode serve`, e.g. over Tailscale) — Jarvis asks for its URL and password on the first run and saves them in `Shortcuts/jarvis-opencode.txt`.
- Optional: **Locally AI** (on-device fallback model, Gemma 4 E2B), **Google Maps**, **Spotify**, **WhatsApp**, **Signal**, **Shazam** (built into iOS).
- To build: [Node.js](https://nodejs.org) 18 or later. No npm packages are needed.

## Install on your iPhone

**Download (latest release, open these links on the iPhone):**
- [Jarvis.shortcut](https://github.com/davidpridemore/jarvis-shortcut/releases/latest/download/Jarvis.shortcut): the assistant
- [Hey-Jarvis.shortcut](https://github.com/davidpridemore/jarvis-shortcut/releases/latest/download/Hey-Jarvis.shortcut): a one-step launcher for your voice trigger (see below)
- [Jarvis-Test.shortcut](https://github.com/davidpridemore/jarvis-shortcut/releases/latest/download/Jarvis-Test.shortcut): tests every action

1. Build and sign (see below), or take `Jarvis.shortcut` from the latest release.
2. Put the file somewhere your iPhone can reach (iCloud Drive, Proton Drive, any cloud folder, AirDrop, email).
3. On the iPhone, open the file from the Files app and tap **Add Shortcut**. Updating later: choose **Replace**.
4. Run it once by tapping it in the Shortcuts app and allow each permission it asks for.
   Tap **Always Allow** where offered so it stops asking. Replacing the shortcut with a new
   version can reset these, so expect one more round after each update.
5. On the first run Jarvis asks **which apps you have** (Locally AI, Google Maps,
   Spotify, WhatsApp, Signal, Proton VPN, Groq) and for your **OpenCode server URL and password**.
   The answers are saved in `Shortcuts/jarvis-apps.txt` and `Shortcuts/jarvis-opencode.txt` in iCloud Drive.
   Then it asks **which languages you speak** and which one to start in (saved in `jarvis-languages.txt`).
   Say "setup" any time to change your apps or languages.

## Which AI answers, and app fallbacks

Jarvis can mix several AIs. One answers first, and if its reply is missing or not usable, the next one
gets the same request, silently:

| Say | Main AI | Prompt |
|---|---|---|
| **"use OpenCode"** (default) | OpenCode server (`/api/session` + `/prompt` + `/wait` + `/message`), configured in `jarvis-opencode.txt` | full |
| **"use Locally"** | Locally AI on the phone (Gemma 4 E2B, download it in the app), works offline | trimmed (`src/prompt.locally.txt`) |
| **"use my PC"** | your own OpenAI-compatible model server: Ollama, LM Studio, etc. ([setup](#bring-your-own-model)) | short |
| **"use Groq"** | Qwen3.8 27B on Groq's free tier (needs the Groq key from setup) | short |

By default Jarvis asks **OpenCode** first. If its reply is empty or not valid JSON, it moves on to the
next AI in the order `main AI -> OpenCode -> Locally AI`, skipping any that aren't set up. The choice is
saved in `jarvis-ai.txt`. Say **"debug mode on"** to hear which AI answered after each reply
("debug off" to stop); every turn is also logged in `jarvis-log.txt`, and while debug is on the exact
prompt sent to the AIs (date, weather, calendar, conversation) is saved in `jarvis-prompt.txt`.

One limit: Shortcuts can't catch errors. A reply that is empty or not valid JSON moves on to the next AI,
but a server that fails outright (for example if the host is unreachable) stops the shortcut with
an error. Then switch with "use Locally" or "use OpenCode".

### OpenCode fallback model

OpenCode first uses the model configured on the server. If that turn returns no text (for example,
when the OpenCode Go 5-hour usage limit is reached), Jarvis retries the same prompt with a fallback
model. The default fallback is `google/gemini-3.1-flash-lite`. Override it with a `fallback:` line in
`jarvis-opencode.txt`:

```
url: http://your-pc:4096
password: ...
fallback: opencode/deepseek-v4.1-flash-free
```

The value must be a `provider/model` available on that OpenCode server, for example
`google/gemini-3.1-flash-lite`, `groq/openai/gpt-oss-120b`, or
`opencode/deepseek-v4.1-flash-free` (free while the OpenCode free quota is available).

If the fallback also returns nothing, Jarvis asks Locally AI. After a failed OpenCode attempt both
models are skipped for 15 minutes, so the following turns go straight to Locally AI instead of
waiting on OpenCode again.

### Locally AI prompt trimming

Locally AI gets its own shorter template, `src/prompt.locally.txt`, plus trimmed context so the
on-device model stays under its message limit (the full lite prompt can fail with
"your message is too long"). On the phone it receives:

- the next 4 days instead of 7
- 3 forecast days instead of 8
- the first 900 characters of reminders (about the next 20 items)
- the first 500 characters of events and 300 of reminder lists
- the last 700 characters of conversation history instead of 2,500

Groq and PC models keep using `src/prompt.lite.txt`.

Shortcuts can't detect installed apps by itself, so Jarvis uses your setup answer:

| Situation | What happens |
|---|---|
| No WhatsApp / Signal | The AI is told and uses Messages instead |
| No Spotify | Music opens Apple Music search |
| No Google Maps | Directions, map search and "find my car" use Apple Maps |
| No AI reachable | Jarvis says it can't reach an assistant |

## Bring your own model

OpenCode is the default brain, and you can also point Jarvis directly at a local model server — free, private and with no usage limits. Jarvis
talks to any OpenAI-compatible chat API (`/v1/chat/completions`): Ollama, LM Studio, llama.cpp, vLLM,
OpenRouter, Groq and others. Small models get `src/prompt.lite.txt`, a short version of the prompt
(about 1,800 tokens instead of 7,000) tuned with the benchmark below; Locally AI gets the even
shorter `src/prompt.locally.txt` with trimmed context (see [Locally AI prompt trimming](#locally-ai-prompt-trimming)).

**Your PC with Ollama, reachable from anywhere through Tailscale (both free):**

1. Install [Ollama](https://ollama.com) and pull a model: `ollama pull gemma4:26b` (needs about 16 GB of
   graphics memory; see the benchmark for smaller options).
2. Set these Windows user environment variables (Settings → System → About → Advanced system settings →
   Environment Variables), then quit and restart Ollama from the tray:
   - `OLLAMA_HOST` = `0.0.0.0` (accept connections from your phone, not only from the PC itself)
   - `OLLAMA_CONTEXT_LENGTH` = `16384` (the default 4096 cuts off Jarvis's prompt)
   - `OLLAMA_KEEP_ALIVE` = `30m` (keeps the model loaded; the first request after unloading takes ~45 s)
   Allow Ollama through Windows Firewall when asked. That also lets in every device on your home network, so limit it
   to Tailscale afterwards, in PowerShell as administrator (the [install script](#control-your-computers) does this too):
   ```powershell
   Get-NetFirewallApplicationFilter | Where-Object Program -like '*ollama*' | Get-NetFirewallRule |
     Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' } | Set-NetFirewallRule -RemoteAddress 100.64.0.0/10
   ```
3. Install [Tailscale](https://tailscale.com) on the PC and the iPhone and sign in with the same account.
   Your PC gets a private name like `my-pc` that only your devices can reach; nothing is exposed to the internet.
4. On the phone, say **"use my PC"**. The first time, Jarvis asks for the address and the model:
   `http://my-pc:11434/v1/chat/completions` and `gemma4:26b`. They're saved in `jarvis-pc.txt`.

`jarvis-pc.txt` can also hold `key: …` for a hosted API that needs one, and `prompt: full` to send the
full prompt instead of the short one:

```
url: http://my-pc:11434/v1/chat/completions
model: gemma4:26b
```

### Benchmark: how well does a model run Jarvis?

`tools/bench/bench.js` sends Jarvis's real prompt with 67 test requests (`tools/bench/cases.js`: everyday
commands, commands for your computers, German and mixed speech, follow-ups, stop words, a crisis check) to a model and checks each JSON
reply: the right action, the right fields, the right language and mixed-language parts. The calendar,
reminders and weather are made up, so results can be shared.

```
node tools/bench/bench.js --url http://127.0.0.1:11434/api/chat --model gemma4:26b --prompt src/prompt.lite.txt
GROQ_API_KEY=... node tools/bench/bench.js --url https://api.groq.com/openai/v1/chat/completions --model qwen/qwen3.8-27b --key-env GROQ_API_KEY --prompt src/prompt.lite.txt --delay 7000
```

Results on an AMD Radeon RX 9070 XT (16 GB) with Ollama, December 2026:

| Model | Prompt | Passed | Right action | Avg time per reply |
|---|---|---|---|---|
| gemma4:26b | short | 59/60 | 60/60 | 3.8 s |
| gemma4:26b | full | 48/54 | 52/54 | 7.9 s |
| qwen3-coder:30b | full | 38/54 | 44/54 | 9.4 s |
| qwen3-coder:30b | short | 37/54 | 44/54 | 4.2 s |

The /54 rows ran before the six computer commands were added, the /60 row before the three photo requests
(gemma4:26b short passes those too).

Results for more models are welcome as pull requests (`tools/bench/results/`).

## Control your computers

Jarvis can run a few commands on your computers with the Shortcuts action **Run Script Over SSH**,
through Tailscale. The phone's SSH key may only run one small script on each computer, which runs a
command from its `commands` folder by name. The AI picks the name; it can never run anything else.

| Say | Command | Linux | Windows |
|---|---|---|---|
| "Shut down the Linux box" / "the Windows box" | `shutdown` (right away, or after a delay) | ✓ | ✓ |
| "Cancel the shutdown" | `cancel-shutdown` | ✓ | ✓ |
| "Shut down the media server" / "start Jellyfin" | `jellyfin-stop`, `jellyfin-start` | ✓ | |
| "Scan the Jellyfin libraries" / "rescan" | `jellyfin-scan` | ✓ | |
| "Update the metadata for the Jellyfin libraries" | `jellyfin-metadata` (fills in what's missing, keeps your edits) | ✓ | |
| "What's playing on Jellyfin?" / "is anyone watching?" | `jellyfin-playing` (who, what, on which device, time left) | ✓ | |
| "Super Mario Bros is the wrong movie, it's Gone with the Wind" | `jellyfin-identify` (like Identify in Jellyfin) | ✓ | |
| "Send my last 5 photos to the Windows box" / "let me pick photos to send to Linux" | `save-photos` (originals, one at a time) | ✓ | ✓ |
| "Is everything OK?" / "how's the Windows box?" | `status` (the media server unless you name a computer; see below) | ✓ | ✓ |

**Setup:**

1. Install Tailscale on each computer and the phone (see [Bring your own model](#bring-your-own-model)).
2. Get the phone's SSH key: in the Shortcuts app, make a new shortcut, add **Run Script Over SSH**, set
   Authentication to **SSH Key**, tap the key and share or copy the **public key**. Send it to your computer (e.g. a
   note to yourself). Jarvis uses the same key. You can delete that shortcut afterwards.
3. On Linux (Jellyfin running as a systemd service or a Docker container named `jellyfin`):
   ```
   git clone https://github.com/davidpridemore/jarvis-shortcut
   bash jarvis-shortcut/tools/machines/linux/install.sh "ssh-ed25519 AAAA…"
   ```
   It copies the scripts to `~/jarvis`, limits the key to them, allows exactly shutdown and Jellyfin
   start/stop without a password, and asks for a Jellyfin API key (Dashboard → API Keys) and a folder
   for photos sent from the phone (saved in `~/jarvis/photos.env`).
4. On Windows, in PowerShell **as administrator**:
   ```
   powershell -ExecutionPolicy Bypass -File tools\machines\windows\install.ps1 "ssh-ed25519 AAAA…"
   ```
   It turns on Windows' OpenSSH Server and lets only Tailscale devices reach SSH and Ollama. Photos from the
   phone go to `Pictures\Jarvis` (or `PHOTOS_DIR=` in `C:\ProgramData\jarvis\photos.env`).
   Before connecting, Jarvis checks that Tailscale is on (and turns it on if not; iOS then disconnects any other VPN).
   At home with a FRITZ!Box set up for waking, it also checks that the computer is on. If something is wrong, it says so.
5. Say a command. The first time Jarvis asks for that computer's login (`user@name`, as printed by the
   install script) and saves it in `jarvis-machines.txt`, one line per computer:
   ```
   linux: you@media-box Jellyfin media server
   windows: you@gaming-pc
   ```
   The AI sees the names and descriptions, never the logins.
   For your own builds you can also list them in `src/machines.local.txt` (same format, gitignored): the phone's
   file is replaced with it once, when it doesn't have its first line yet.

Both install scripts also set up a nightly update (4:17, and after a restart or a missed night). It installs
only the `machines` tag, and only if that tag is signed by a key in the computer's own `allowed_signers` file
(copied once from `tools/machines/allowed_signers` at install, never by the update). After merging a change to
the computer scripts, run `npm run release:machines` on the PC that has the signing key
(`~/.ssh/jarvis_signing`): it signs GitHub's `main` and pushes the tag. A push to GitHub alone, even from a
hacked account, changes nothing on the computers. You only run the install script again when a change needs new
sudo rules on Linux. Logs: `~/.local/state/jarvis-update.log` and `C:\ProgramData\jarvis\update.log`.
If you fork this repo, put your own key in `tools/machines/allowed_signers` before installing.

**Branches:** `main` is the stable line. New work lands on `dev` first, and experimental builds come from there
(GitHub pre-releases, and `npm run release:machines -- dev` to send `dev`'s computer scripts to your machines).

`status` answers in one or two sentences, problems first ("One problem on media-box: Immich isn't answering.
Everything else is fine."). On Linux it checks disks (90% full is a problem), memory, failed systemd services,
Jellyfin (answers, API key, a failed library scan in the last two days, who is watching), Immich (if
`~/immich-app` exists or `IMMICH_URL=` is set), an NVIDIA GPU's temperature, a restart waiting after updates,
and which of your other Tailscale computers are online or asleep, so you can ask about a computer that's off
without Jarvis stopping. Leave checks out with `SKIP=tailscale,gpu` and disks with `IGNORE_MOUNTS=/mnt/x` in
`~/jarvis/status.env`. On Windows it checks drives, memory, Ollama (if installed) and a waiting restart.

**Everyday PC commands.** `shutdown` and `restart` act right away, or after a delay you give ("restart in 10
minutes"), which "cancel shutdown" can stop. If the delay can't be read, nothing happens. Besides `status`, both computers answer `restart`, `lock`, `volume` (a number, up, down,
mute, unmute), `media` (play, pause, next, previous, stop), `disk` (free space), `temperature` (CPU and graphics
card, plus CPU load) and `downloads` (browser downloads still running, Steam downloads and game updates). Windows
also has `sleep` and `screenshot`: the screenshot comes back to the phone and opens in Quick Look.

- *Windows:* SSH logins run in a background session with no screen, sound or keyboard, so `lock`, `sleep`, `volume`,
  `media` and `screenshot` hand the job to a scheduled task, **Jarvis desktop**, that runs as you in your signed-in
  session (a locked screen counts as signed in). The task is made on first use, so these need no install step. If
  nobody is signed in, Jarvis says so. Windows has no reliable CPU temperature of its own: install
  [LibreHardwareMonitor](https://github.com/LibreHardwareMonitor/LibreHardwareMonitor) and let it start with Windows,
  and `temperature` reads its CPU and graphics card sensors.
- *Linux:* `lock`, `volume` and `media` act on your desktop session (logind, PipeWire or PulseAudio, and MPRIS media
  players), so someone must be signed in there. `shutdown` and `restart` need the install script run once more for their sudo rules.
- *Wake-on-LAN:* "turn on my PC" runs `wake` on the Linux machine, which sends the wake-up packet on your home
  network, so it works while the PC is asleep or off. Add the PC's wired network address to `~/jarvis/wake.env`
  (`gaming-pc=aa:bb:cc:dd:ee:ff`, from `Get-NetAdapter` on Windows), turn on "Wake on Magic Packet" in the network
  adapter's Advanced settings (and Wake-on-LAN in the BIOS to wake it from off), and turn off Fast Startup.
- *Wake through a FRITZ!Box:* the Linux machine can't wake anything while it is off itself. With a FRITZ!Box at its
  default address (`192.168.178.1`), Jarvis asks the box to send the wake-up packet instead (TR-064,
  `X_AVM-DE_WakeOnLANByMACAddress`; on the home network it needs no login). This works while the phone is on the home
  Wi-Fi. The first "turn on my PC" asks for the PC's MAC address and saves it in `jarvis-fritz.txt` on the phone
  (`gaming-pc=aa:bb:cc:dd:ee:ff`); personal builds can carry it in `src/fritz.local.txt`. Add `url: http://...:49000`
  to that file for a box at another address, or `url: none` to keep waking through the Linux machine. "Allow access
  for applications" must be on in the FRITZ!Box (Home Network > Network > Network Settings).

To add your own command, put a script in `~/jarvis/commands` (Linux) or
`C:\ProgramData\jarvis\commands\NAME.ps1` (Windows) that prints one sentence for Jarvis to read
out, and add its name to the "machine" action in `src/prompt.txt`. A computer that is asleep or off
can't be reached, and Shortcuts stops Jarvis when the connection fails.

## Test every action on your phone: Jarvis Test

`Jarvis Test.shortcut` is a second shortcut built from the same code. Instead of listening and
asking OpenCode, it shows a list of 45 ready-made commands (the exact JSON the AI would send) and
runs whichever you pick, then shows the list again. It first asks for a contact name to use for
the call and message tests.

- If a step fails, Shortcuts stops and shows the action that failed — screenshot that.
- Message, WhatsApp and location tests ask "yes or no" before sending. Call, FaceTime and
  Signal tests really start the call or chat.
- Tests change real settings (volume, brightness, Do Not Disturb, Wi-Fi, Low Power Mode) and
  create a test event, reminder, note and alarm you can delete afterwards.

## Start it with your voice (and other quick ways)

**Point triggers at the launcher, not at Jarvis.** `Hey Jarvis` only runs the shortcut named
"Jarvis". You install it once and never replace it, so your Vocal Shortcut, Action Button and
Back Tap settings stay put when you update Jarvis. Vocal Shortcut recordings live only on the
phone and can't be exported or backed up, so this is the way to keep them. Keep the main
shortcut named exactly "Jarvis".

**Vocal Shortcuts — say "Hey Jarvis" (recommended, iOS 18+)**
1. Settings → Accessibility → **Vocal Shortcuts** → Set Up Vocal Shortcut.
2. Choose **Shortcut** → **Hey Jarvis**.
3. Type the phrase "Hey Jarvis" and say it three times when asked.
4. Short, distinct phrases are recognized best.

**Siri** — "Hey Siri, Jarvis" runs a shortcut by its name.

**Voice Control** (hands-free, also for other commands)
1. Settings → Accessibility → **Voice Control** → turn on.
2. Commands → **Create New Command…** → Phrase "Jarvis" → Action **Run Shortcut** → Jarvis.
   Voice Control keeps the microphone on and shows a blue mic icon while active.

**Action Button** (iPhone 15 Pro and later) — Settings → Action Button → **Shortcut** → Jarvis.

**Back Tap** — Settings → Accessibility → Touch → **Back Tap** → Double Tap → Jarvis.

**Lock Screen / Control Center** — add a Shortcuts control or widget and pick Jarvis.

**AssistiveTouch** — Settings → Accessibility → Touch → AssistiveTouch → Custom Actions → Jarvis.

Tip: if Jarvis can't hear you, check Settings → Apps → Shortcuts → Advanced →
**Allow Sharing Large Amounts of Data** (needed for long prompts) and that Shortcuts has
microphone and speech-recognition access.

## Build and sign

```sh
npm run build        # writes build/Jarvis.plist (unsigned)
npm run sign         # signs it via the Cherri Playground, writes build/Jarvis.shortcut
npm run build:test   # the Jarvis Test shortcut
npm run sign:test
```

Or everything at once: `npm run all`. Every build checks that variable references, text
placeholders and If/Repeat blocks are consistent before writing the file.

iOS only imports **signed** shortcuts. Signing normally needs a Mac; `tools/sign.js` uses the
public signing service of the [Cherri Playground](https://playground.cherrilang.org) instead.
This uploads the unsigned shortcut (including your prompt) to that third-party server, so keep
secrets out of the prompt.

## Update without reinstalling

Jarvis can load its prompt from a file you publish each time it starts, so a prompt change
reaches the phone without a rebuild. The same file tells the phone when there is a newer build;
Jarvis then says "A new version of Jarvis is ready" and opens it (iOS can't replace a shortcut
silently, so you tap Download, open the file and choose Replace). "Later" waits until the next day.

**Keep that file on a host that is always on.** Shortcuts can't catch a failed download: if the
phone is online but the host doesn't answer, iOS stops that run with an error (Jarvis then skips
the download on the next run). A private GitHub repo works well: it is up whenever the phone is
online, and your personal prompt stays private.

1. **Private repo and token.** On github.com, create a private repo (e.g. `jarvis-private`).
   Then make a fine-grained token (Settings › Developer settings › Fine-grained tokens) with
   access to only that repo and **Contents: Read-only**. Jarvis asks for it once and keeps it in
   `jarvis-sync-token.txt` on the phone.
2. **Where the signed build is downloaded from** (optional, for update offers): a Linux machine
   on your tailnet, as your normal user, no sudo:
   ```sh
   bash tools/server/install.sh "ssh-ed25519 AAAA... jarvis-publish"
   ```
   The key comes from `npm run publish` (it makes one on first run). This installs a small web
   server in `~/jarvis-www` (port 8765, Tailscale address only, restarted by cron) and lets that
   key run only `receive.sh`. If that machine is off when you tap Install, Safari just shows an
   error; Jarvis itself is unaffected.
3. **On your PC**, write `src/sync.local.txt` (gitignored):
   ```
   url: https://api.github.com/repos/YOU/jarvis-private/contents/jarvis.json
   token: yes
   install: http://100.x.y.z:8765/Jarvis.shortcut
   ```
   then
   ```sh
   npm run build && npm run sign
   npm run publish -- you@server     # the server is remembered in src/publish.local.txt
   ```
   Publishing pushes `jarvis.json` to the repo with your usual git login and uploads the build
   to the server. If the server is off, it publishes the prompts only and offers no new build.
   Install that build on the phone once. From then on:
   - **Prompt change:** edit `src/prompt.local.txt` (or `prompt.txt`, `prompt.lite.txt`,
     `prompt.locally.txt`) and run `npm run publish`. The next "Hey Jarvis" uses it.
   - **Shortcut change:** `npm run build && npm run sign && npm run publish`. The build id is a
     hash of the code, not the prompts, so a prompt-only rebuild doesn't ask the phone to reinstall.

On the phone, Jarvis keeps the last downloaded copy in `jarvis-sync.json` and uses it when the
phone is offline or the answer has no prompt (a wrong token is noted in `jarvis-log.txt`);
before the first download it uses the prompt built into the shortcut. `url:` may also point
straight at the server (`http://100.x.y.z:8765/jarvis.json`), if that machine never sleeps.
Without `src/sync.local.txt` the build works exactly as before.

## Personalize it

- Copy `src/prompt.txt` to `src/prompt.local.txt` and edit it. The build uses the local file if
  it exists, and `.gitignore` keeps it out of git. Put your own nicknames there, e.g. who
  "my sister" is in your contacts.
- The speaking voice is set in `src/build.js` (`com.apple.siri.natural.simone` for English,
  the default voice for German).
- Calls prefer a mobile number using a pattern for **German** mobile numbers
  (`015x`/`016x`/`017x`). Change the regex in `src/build.js` for other countries.
- The on-device fallback model (Locally AI, Gemma 4 E2B) is set in `src/build.js` (`LOCALLY_MODEL`); its prompt is `src/prompt.locally.txt`.

## How it works

1. Before listening, the shortcut gathers context: today's date, the next 7 days, upcoming
   calendar events, open reminders, current weather and forecast.
2. It dictates what you say and sends it, with that context and the conversation so far, to
   your OpenCode server with the instructions in `src/prompt.txt`.
3. OpenCode replies with one JSON object, e.g.
   `{"action":"timer","seconds":"600","say":"Ten minutes, starting now.","lang":"en"}`.
4. The shortcut speaks `say`, then runs the branch for `action`.
5. If OpenCode's default model returns no text, Jarvis retries with the fallback model from
   `jarvis-opencode.txt` (default `google/gemini-3.1-flash-lite`). If that also returns nothing,
   it asks the on-device Locally AI model with `src/prompt.locally.txt` and trimmed context. If the
   server request fails outright (for example when unreachable), Shortcuts stops the run; there is
   no way to catch that error inside a shortcut.

## Project layout

```
src/build.js        generates the shortcut (actions, branches, validation, XML plist)
src/prompt.txt      instructions sent to the AI (public template)
src/prompt.lite.txt short version of the prompt for small or rate-limited models
src/prompt.locally.txt trimmed prompt for Locally AI on the phone
tools/bench/        benchmark: how well a model runs Jarvis (cases, script, results)
tools/machines/     scripts that let Jarvis run commands on your Linux and Windows computers
tools/server/       optional server for new builds (and prompts) over Tailscale (see above)
tools/publish.js    publishes the prompts (GitHub or server) and the newest build (server)
tools/sign.js       signs a plist through the Cherri Playground
tools/bplist.js     decodes binary plists, for studying shortcuts others share
docs/ACTIONS.md     every action, its keys and status
docs/FORMAT.md      notes on the shortcut file format used here
docs/COMPARISON.md  other LLM-for-Siri shortcuts and how they compare
```

## Learning from other shortcuts

To copy how an action is encoded, take any iCloud shortcut link
`https://www.icloud.com/shortcuts/<id>`, fetch
`https://www.icloud.com/shortcuts/api/records/<id>`, download `fields.shortcut.value.downloadURL`
and decode it with `node tools/bplist.js in.plist out.json`.

## Credits

- Signing: [Cherri](https://github.com/electrikmilk/cherri) Playground by electrikmilk.
- Prior art: [S-GPT](https://www.macstories.net/ios/introducing-s-gpt-a-shortcut-to-connect-openais-chatgpt-with-native-features-of-apples-operating-systems/) by MacStories and other ChatGPT-for-Siri shortcuts.

## License

MIT

## Spotify: play an artist, song or mood

Jarvis uses Spotify's own **Create a Playlist** action: it builds a playlist from what you
asked for ("Slipknot", "Moskau by Dschinghis Khan", "Wheels on the Bus", "90s nu metal") and
starts playing it right away. "Play some music" uses Spotify's **Play Radio** action. Without
Spotify, Jarvis opens an Apple Music search.

## Help wanted: CarPlay

Jarvis runs in CarPlay (start it with "Hey Siri, Jarvis" or a Vocal Shortcut), but music is
unreliable there:

- Spotify doesn't always open or start playing when a shortcut asks it to. Jarvis opens the app
  and waits 3 seconds before the Create a Playlist / Play Radio actions, which helps but
  doesn't fix it.
- Spotify's Shortcuts actions are limited: there is no "play this artist / song / album" action,
  only Create a Playlist and Play Radio.
- Without Spotify, Jarvis only opens an Apple Music search page, which doesn't play anything.

If you've found a reliable way to start music from a shortcut in CarPlay, with Spotify, Apple
Music or another app, please open an issue or a pull request. The music code is in
`src/build.js` (search for `'music'` and `'radio'`).

## Languages

On the first run (and whenever you say **"setup"**) Jarvis asks which languages you speak, from English, German, Spanish, French, Italian, Portuguese, Dutch, Polish, Turkish and Japanese, and which one to start in. Pick only English and Spanish, for example, and Jarvis only listens and answers in those two. The list is saved in `jarvis-languages.txt` (first line `main: en`, second line `English (en), Spanish (es)`). Adding another language is one line in `LANGS` at the top of `src/build.js`.

**Listening.** Apple dictation understands one language at a time and stops as soon as you stop talking. Jarvis starts in your main language and switches to the language of its last reply, so answering in Spanish means it listens in Spanish next. Say "English", "Deutsch", "en español" and so on to switch.

**Mixed speech (Groq).** For Denglish, Spanglish or any mix of your languages, tick **Groq** in setup and paste a free API key: sign in at [console.groq.com](https://console.groq.com), open **API Keys**, tap **Create API Key** and copy it. You only do this once; the key is stored only in your Shortcuts folder (jarvis-groq.txt). With Groq ticked, Jarvis listens mixed from then on (or say **"Denglish"**, **"Spanglish"** or **"mixed"**): it records 15 seconds per command (if you say nothing, it ends) and Groq's free Whisper large-v3 transcribes any mix of your languages. Say a single language ("English", "Deutsch") to switch back to dictation. If Groq fails, Jarvis falls back to dictation. (Groq, with a q, is an AI hosting company, unrelated to xAI's Grok.)

**Mixed speech on the phone (no cloud).** Instead of Groq, a speech-to-text app on the iPhone can transcribe, so the recording never leaves the phone. Any app with a Shortcuts action that turns an audio file into text works, for example [Whisper Notes](https://whispernotes.app/) ("Transcribe Audio File", on-device Whisper and Parakeet models, one-time purchase). Make a small shortcut for it once:

1. In Shortcuts, tap **+**, name the shortcut exactly **Jarvis Transcribe**.
2. Add the app's transcribe action (Whisper Notes: **Transcribe Audio File**) and set its input to **Shortcut Input**. Turn timestamps off.
3. Add **Stop and Output** with the transcribed text. In the shortcut's details, let it receive **Audio** (or Any) input.
4. Run Jarvis, say **"setup"** and tick **Jarvis Transcribe**.

From then on Jarvis records 15 seconds per command (tap stop to finish sooner) and hands the audio to Jarvis Transcribe. It is used instead of Groq when both are ticked. Say a single language ("English", "Deutsch") to switch back to Apple dictation, and "mixed" to go back.

**Voices.** Replies are read by the voice of their language. Mixed answers (say, an English explanation with German examples) are read piece by piece, each in its own voice. Say **"use the German voice"** to have one voice read everything, so English sounds German-accented and German is pronounced right; **"normal voices"** switches back (saved in jarvis-voice.txt). For more natural voices, download them in iPhone Settings → Accessibility → Spoken Content → Voices.

## Reading your text messages (Jarvis Inbox)

Shortcuts can't read the Messages app, so a small helper saves texts as they arrive:

1. Install **Jarvis Inbox** ([download](https://github.com/davidpridemore/jarvis-shortcut/releases/latest/download/Jarvis-Inbox.shortcut)).
2. Shortcuts → **Automation** → **+** → **Message**. Pick the senders (or leave it open if your iOS allows), choose **Run Immediately**, then **New Blank Automation** → add **Run Shortcut** → **Jarvis Inbox**, and set its input to **Shortcut Input**.
3. Ask Jarvis "read my messages", "any new messages?", or "what did Alex last write?".

Only texts that arrive after step 2 are saved, in `jarvis-inbox.txt` in your Shortcuts folder. "Unread" means new since you last asked Jarvis. Delete the file any time to clear it.
