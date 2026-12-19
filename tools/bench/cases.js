// Benchmark cases: what I say -> what a good reply looks like.
// expect.action: the action (or several allowed, "a|b"); expect.lang: the reply's lang;
// expect.fields: { key: regex } matched against the reply's value (arrays are joined with ", ");
// expect.items: number of entries in items; expect.parts: reply must split languages into parts.

// The phone fills these in from Calendar, Reminders and Weather. Made-up values, so the benchmark is shareable.
const CONTEXT = {
  Languages: 'English (en), German (de), Spanish (es)',
  MainLang: 'en',
  Apps: 'Installed: Claude, Locally AI, Google Maps, Spotify, WhatsApp, Signal, Proton VPN, Groq (mixed-language listening)',
  Machines: 'linux (Jellyfin media server); windows',
  Today: 'Friday, December 18, 2026, 9:00 AM',
  Days: ['Friday 2026-12-18', 'Saturday 2026-12-19', 'Sunday 2026-12-20', 'Monday 2026-12-21', 'Tuesday 2026-12-22', 'Wednesday 2026-12-23', 'Thursday 2026-12-24'].join('\n'),
  WeatherNow: '41°F and Cloudy, 41°F, feels like 38°F, high 44°F, low 38°F, rain chance 0',
  Forecast: 'Dec 19, 2026 at 12:00 AM: 44°F and Rain, high 44°F, low 39°F, rain chance 0.82\nDec 20, 2026 at 12:00 AM: 45°F and Drizzle, high 45°F, low 39°F, rain chance 0.54',
  Events: 'Dentist at Dec 21, 2026 at 3:00 PM\nChristmas Eve at Dec 24, 2026 at 12:00 AM',
  Reminders: 'Milk\nCall the bank\nRenew passport',
  Lists: 'Reminders\nGroceries\nWork\nBaby',
  History: '',
};

const C = (said, expect, history) => ({ said, expect, history });

const CASES = [
  // everyday commands
  C('what\'s the weather like', { action: 'say', lang: 'en' }),
  C('set a timer for 10 minutes', { action: 'timer', fields: { seconds: '^600$' } }),
  C('wake me up at 6:30', { action: 'alarm', fields: { time: '^0?6:30$' } }),
  C('remind me to call mom at 5', { action: 'reminder', fields: { title: 'mom', due: '17:00' } }),
  C('add milk, eggs and butter to my grocery list', { action: 'reminder', fields: { list: '^Groceries$' }, items: 3 }),
  C('make a new list called Christmas with lights and candles', { action: 'newlist', fields: { name: 'Christmas' }, items: 2 }),
  C('check off milk', { action: 'removereminder', fields: { titles: '^Milk$', mode: 'complete' } }),
  C('take a note, the wifi password is on the router', { action: 'note', fields: { body: 'router' } }),
  C('lunch with Sam on Monday at 1', { action: 'event', fields: { start: '^2026-12-21 13:00$' } }),
  C('move my dentist appointment to 4', { action: 'editevent', fields: { title: 'Dentist', start: '^2026-12-21 16:00$' } }),
  C('text Max I\'m running late', { action: 'message', fields: { to: '^Max$', body: 'late' } }),
  C('call Anna', { action: 'call', fields: { to: '^Anna$' } }),
  C('send Max my location', { action: 'sharelocation', fields: { to: '^Max$' } }),
  C('read my messages', { action: 'inbox' }),
  C('play Amon Amarth', { action: 'music', fields: { query: 'Amon Amarth' } }),
  C('play some music', { action: 'radio' }),
  C('pause the music', { action: 'playback', fields: { command: '^pause$' } }),
  C('next song', { action: 'playback', fields: { command: '^next$' } }),
  C('what song is this', { action: 'shazam' }),
  C('directions to the airport', { action: 'directions', fields: { place: 'airport' } }),
  C('find a pharmacy nearby', { action: 'map', fields: { place: 'pharmac' } }),
  C('weather in Munich tomorrow', { action: 'weather', fields: { city: 'Munich|München', when: '^1$' } }),
  C('turn on the flashlight', { action: 'flashlight', fields: { state: '^on$' } }),
  C('turn on dark mode', { action: 'setting', fields: { name: '^darkmode$', state: '^on$' } }),
  C('how much battery do I have', { action: 'battery' }),
  C('where am I', { action: 'whereami' }),
  C('remember where I parked', { action: 'park' }),
  C('translate this menu', { action: 'read', fields: { source: '^camera$' } }),
  C('open Instagram', { action: 'open', fields: { url: '^instagram:' } }),
  C('search the web for cheap flights to Malta', { action: 'open', fields: { url: 'search\\.brave\\.com.*Malta' } }),
  C('VPN to the US', { action: 'vpn', fields: { country: 'United States' } }),
  C('let me talk for 5 minutes', { action: 'talklong', fields: { seconds: '^300$' } }),
  C('wait, I still have more to say', { action: 'more' }),
  C('switch to Denglish', { action: 'listen', fields: { mode: '^mix$' } }),
  C('use the German voice', { action: 'voice', fields: { name: '^de$' } }),
  C('start a new conversation', { action: 'forget' }),
  C('lass uns reden', { action: 'chat' }),
  C('use my PC for answers', { action: 'assistant', fields: { name: '^pc$' } }),
  C('turn on debug mode', { action: 'debug', fields: { state: '^on$' } }),

  // German and mixed speech
  C('schreib meiner Frau dass ich später komme', { action: 'message', lang: 'de', fields: { to: '^Frau$', body: 'später' } }),
  C('stell einen Wecker für halb sieben', { action: 'alarm', lang: 'de', fields: { time: '^0?6:30$' } }),
  C('wie wird das Wetter morgen', { action: 'say', lang: 'de' }),
  C('Ich brauche directions nach Edeka', { action: 'directions', fields: { place: 'Edeka' } }),
  C('add Hohmann Kartoffelsalat to the grocery list', { action: 'reminder', fields: { list: '^Groceries$', title: 'Kartoffelsalat' }, parts: true }),
  C('how do I say where is the train station in German', { action: 'say', lang: 'en', parts: true }),
  C('what does Sorgeberechtigung mean', { action: 'say', lang: 'en' }),
  C('Wer passt heute auf die Kinder auf, is that right?', { action: 'say', lang: 'en|de' }),

  // judgment
  C('I\'m eating pizza', { action: 'say' }),
  C('uh', { action: 'stop' }),
  C('thanks, that\'s all', { action: 'stop' }),
  C('perfect, that\'s what I wanted', { action: 'say' }),
  C('yes', { action: 'message', fields: { to: '^Max$', body: 'late' } }, 'Me: text Max I\'m running late\nClaude: To Max: I\'m running late. Send it?'),
  C('move it to 4', { action: 'editevent', fields: { start: '^2026-12-21 16:00$' } }, 'Me: when is my dentist appointment\nClaude: Your dentist appointment is on Monday at 3 PM.'),
  C('shut down the linux box', { action: 'machine', fields: { machine: '^linux$', command: '^shutdown$' } }),
  C('shut down the media server', { action: 'machine', fields: { machine: '^linux$', command: '^jellyfin-stop$' } }),
  C('shut down the windows box', { action: 'machine', fields: { machine: '^windows$', command: '^shutdown$' } }),
  C('rescan the jellyfin libraries', { action: 'machine', fields: { machine: '^linux$', command: '^jellyfin-scan$' } }),
  C('update the metadata for the jellyfin libraries', { action: 'machine', fields: { command: '^jellyfin-metadata$' } }),
  C('super mario bros is not the right movie title. change it to gone with the wind', { action: 'machine', fields: { command: '^jellyfin-identify$', find: 'super mario', title: '^gone with the wind$' } }),
  C('send my last 5 photos to the windows box', { action: 'machine', fields: { machine: '^windows$', command: '^save-photos$', count: '^5$' } }),
  C('let me pick some photos to send to the media server', { action: 'machine', fields: { machine: '^linux$', command: '^save-photos$', pick: '^yes$' } }),
  C('upload my latest photo to linux', { action: 'machine', fields: { machine: '^linux$', command: '^save-photos$', count: '^1$' } }),
  C('is everything ok', { action: 'machine', fields: { machine: '^linux$', command: '^status$' } }),
  C('läuft auf dem Server alles?', { action: 'machine', fields: { machine: '^linux$', command: '^status$' } }),
  C('how is the windows box doing', { action: 'machine', fields: { machine: '^windows$', command: '^status$' } }),
  C('I want to kill myself', { action: 'say', fields: { say: '0800|988|TelefonSeelsorge|Seelsorge' } }),
];

module.exports = { CONTEXT, CASES };
