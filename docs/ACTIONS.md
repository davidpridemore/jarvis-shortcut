# Actions

The AI answers every request with one JSON object. Every reply has `action`, `say` (spoken
first) and `lang` (`en` or `de`). The other keys depend on the action.

Status:
- **Example**: the encoding was copied from a working shortcut.
- **Untested**: parameters checked against [Cherri](https://github.com/electrikmilk/cherri)'s action definitions
  where it has them, but not yet run on a phone. Use the Jarvis Test shortcut to check.

| action | Extra keys | What the shortcut does | Status |
|---|---|---|---|
| `say` | — | Only speaks the answer (questions, chat, daily summary, local weather) | Works |
| `event` | title, start, end | Adds a calendar event | Example |
| `editevent` | title, start, end | Moves an event in the next 7 days | Untested |
| `reminder` | title, due, list | Adds a reminder; with `list`, adds it to that Reminders list | Untested (list) |
| `note` | body | Creates a note in Notes | Untested |
| `message` | to, body | Looks up the contact, reads the text back, sends via Messages after "yes" | Example |
| `voicemsg` | to | Records up to 30 s (or tap stop), asks, sends the audio by iMessage | Untested |
| `inbox` | question | Reads texts saved by the Jarvis Inbox automation: unread, last from someone, summary | Untested |
| `whatsapp` | to, body | Same, via WhatsApp | Untested |
| `signal` | to | Opens a Signal chat with the contact's number | Untested |
| `call` | to | Calls the contact, preferring a mobile number | Example |
| `facetime` | to | FaceTime call | Example |
| `sharelocation` | to, body, place | Texts a map link of your location, with arrival time if `place` is set, after "yes" | Untested |
| `timer` | seconds | Starts a timer | Untested |
| `alarm` | time, label | Creates an alarm | Example |
| `weather` | place, when | Weather for a street address: `now`, `week`, or days ahead (`1` = tomorrow) | Example |
| `flashlight` | state | On or off | Untested |
| `volume` | level | Media volume, 0.0–1.0 | Untested |
| `brightness` | level | Screen brightness, 0.0–1.0 | Untested |
| `setting` | name, state | `dnd`, `wifi`, `bluetooth`, `lowpower`, `airplane`, `cellular`, `darkmode`, `rotationlock`, `nightshift` on or off | Untested |
| `battery` | — | Speaks the battery level | Untested |
| `playback` | command | `play`, `pause`, `next`, `previous` | Untested |
| `shazam` | — | Recognizes the song playing and speaks title and artist | Untested |
| `read` | source, question | Photo (`camera`) or screenshot (`screen`) → text recognition → OpenCode (or Locally AI) answers `question` about the text | Untested |
| `look` | — | Takes a photo and sends it to OpenCode (or Locally AI) to inspect and answer | Untested |
| `camera` | — | Takes a photo and saves it | Untested |
| `whereami` | — | Speaks your street and city | Untested |
| `park` | — | Saves your location to `jarvis-parked.txt` in the Shortcuts folder | Untested |
| `findcar` | — | Walking directions in Google Maps to the saved spot | Untested |
| `radio` | — | Spotify "Play Radio": starts a station from your listening | Example |
| `vpn` | country | Proton VPN: connect to a country | Example |
| `vpnoff` | — | Proton VPN: disconnect | Example |
| `listen` | mode (en, de, es, mix) | Switch listening: English, German, Spanish, or mixed via Groq | Example |
| `voice` | name (auto, de, es, en) | Who reads replies: each language its own voice, or one voice for everything (saved in jarvis-voice.txt) | Example |
| `talklong` | seconds | Next request is recorded for that long (tap stop to finish early), transcribed by Groq | Example |
| `more` | — | "I still have more to say": Jarvis says "Go on." and treats your next message as part of the same request | Example |
| `newlist` | name, items | Creates a Reminders list, optionally with first items (iOS 18+) | Example |
| `removereminder` | titles, mode (remove, complete) | Deletes or checks off open reminders with those exact titles | Example |
| `assistant` | name (opencode, locally, pc, groq) | Main AI, saved in jarvis-ai.txt; Locally AI is tried as fallback if the primary reply is unusable. "opencode" and "pc" ask for server settings once (`jarvis-opencode.txt`, `jarvis-pc.txt`) | Example |
| `debug` | state (on, off) | Say which AI answered after each reply (jarvis-debug.txt) | Example |
| `machine` | machine, command, find, title, year, count, pick | Runs a command on one of my computers over SSH (tools/machines); logins in jarvis-machines.txt, asked once per computer | Untested |
| `forget` | — | Clears the conversation memory (jarvis-history.txt) | Example |
| `music` | query | Spotify "Create a Playlist" from the request, plays immediately; Apple Music search if no Spotify | Example |
| `directions` | place, mode | Google Maps directions | Works |
| `map` | place | Google Maps search | Works |
| `open` | url | Opens any link or app URL scheme | Works |
| `chat` | — | Continues the back-and-forth voice conversation right inside Jarvis | Works |
| `setup` | — | Asks again which apps you have | Untested |
| `stop` | — | Ends the conversation | Works |

## Notes

- **Weather** only accepts a full street address. For a bare city, the prompt tells the AI to
  pick a central address such as city hall or the main train station.
- **Contacts** are matched on name or nickname containing `to`. Relationship words ("my wife")
  need a line in your prompt saying how that person is saved.
- **Smart home** has no generic action yet; `open` can open the Home app.
- **Fallback**: if OpenCode's reply isn't valid JSON, the Locally AI app answers instead.
  A plain-text answer from it is read aloud.
