// Builds the Jarvis voice-assistant shortcut as an unsigned XML plist.
// Usage: node src/build.js [out.plist]   (default: build/Jarvis.plist)
// Uses src/prompt.local.txt if it exists (your personal, untracked prompt), else src/prompt.txt.
// With src/sync.local.txt, the phone fetches newer prompts and builds from your server (tools/server, tools/publish.js).
const fs = require('fs');
const path = require('path');
const TEST = process.argv.includes('--test');   // builds "Jarvis Test": pick canned commands instead of speaking
const SHORTCUT_NAME = TEST ? 'Jarvis Test' : 'Jarvis';
const crypto = require('crypto');
const { PROMPT_VARS, checkPromptVars, promptFileName } = require('./prompt-vars');
// Where Jarvis gets its prompt and hears about new builds: src/sync.local.txt (see src/sync-config.js).
// Without that file, Jarvis uses its built-in prompt only.
const SYNC = require('./sync-config').readSyncConfig(__dirname);
const SYNC_URL = SYNC ? SYNC.url : '';
// This build's id: a hash of the code (not the prompts), so rebuilding with only a new prompt doesn't ask the phone to reinstall.
const BUILD = crypto.createHash('sha256').update(['build.js', 'confirm.js', 'prompt-vars.js', 'sync-config.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n')).join('\n')).digest('hex').slice(0, 10);
console.log('build: ' + BUILD + (SYNC ? ', prompt and updates from ' + SYNC.url + (SYNC.token ? ' (with token)' : '') : ', no sync server (src/sync.local.txt)'));
const U = () => crypto.randomUUID().toUpperCase();
const OBJ = '￼';

// ---------- token helpers ----------
const out = (uuid, name, aggr) => Object.assign({ OutputUUID: uuid, Type: 'ActionOutput', OutputName: name }, aggr ? { Aggrandizements: aggr } : {});
const variable = (name, aggr) => Object.assign({ VariableName: name, Type: 'Variable' }, aggr ? { Aggrandizements: aggr } : {});
const prop = name => [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: name }];
const key = k => [{ Type: 'WFDictionaryValueVariableAggrandizement', DictionaryKey: k }];
const attach = a => ({ Value: a, WFSerializationType: 'WFTextTokenAttachment' });
function tok(...parts) {
  let s = ''; const r = {};
  for (const p of parts) {
    if (typeof p === 'string') s += p;
    else { r[`{${s.length}, 1}`] = p; s += OBJ; }
  }
  return { Value: Object.keys(r).length ? { string: s, attachmentsByRange: r } : { string: s }, WFSerializationType: 'WFTextTokenString' };
}
const A = [];
const act = (id, params) => { A.push({ WFWorkflowActionIdentifier: id, WFWorkflowActionParameters: params }); return params; };
const text = (...parts) => { const u = U(); act('is.workflow.actions.gettext', { UUID: u, WFTextActionText: tok(...parts) }); return out(u, 'Text'); };
const ifStart = (input, cond, str) => {
  const g = U();
  const p = { WFInput: { Type: 'Variable', Variable: attach(input) }, WFControlFlowMode: 0, GroupingIdentifier: g, WFCondition: cond };
  if (str !== undefined) p.WFConditionalActionString = str;
  act('is.workflow.actions.conditional', p); return g;
};
const ifElse = g => act('is.workflow.actions.conditional', { GroupingIdentifier: g, WFControlFlowMode: 1 });
const ifEnd = g => act('is.workflow.actions.conditional', { GroupingIdentifier: g, WFControlFlowMode: 2, UUID: U() });
const IS = 4, CONTAINS = 99, HAS_VALUE = 100, NO_VALUE = 101;
const eachStart = input => { const g = U(); act('is.workflow.actions.repeat.each', { WFInput: attach(input), GroupingIdentifier: g, WFControlFlowMode: 0 }); return g; };
const eachEnd = g => { const u = U(); act('is.workflow.actions.repeat.each', { UUID: u, GroupingIdentifier: g, WFControlFlowMode: 2 }); return out(u, 'Repeat Results'); };
const speak = (t, lang, voice, rate) => act('is.workflow.actions.speaktext', Object.assign({ WFText: tok(t), WFSpeakTextLanguage: lang }, voice ? { WFSpeakTextVoice: voice } : {}, rate ? { WFSpeakTextRate: rate } : {}));
// the Spanish voice reads fast; slow it down a bit (0.5 is normal speed)
const ES_RATE = 0.42;
// The languages Jarvis can listen and speak in: [code, name, locale for Apple dictation and the reading voice].
// Setup asks which of them you speak (saved in jarvis-languages.txt); the AI is told to use only those.
// To add a language: add a line here (Whisper on Groq understands about 100 languages; Apple dictation and voices cover these and more).
const LANGS = [
  ['en', 'English', 'en-US'], ['de', 'German', 'de-DE'], ['es', 'Spanish', 'es-ES'], ['fr', 'French', 'fr-FR'],
  ['it', 'Italian', 'it-IT'], ['pt', 'Portuguese', 'pt-BR'], ['nl', 'Dutch', 'nl-NL'], ['pl', 'Polish', 'pl-PL'],
  ['tr', 'Turkish', 'tr-TR'], ['ja', 'Japanese', 'ja-JP'],
];
const LANG_CODES = LANGS.map(l => l[0]);
// If valueT is one of the language codes, run each(code, locale); otherwise fallback() (English)
const langSwitch = (valueT, each, fallback) => {
  const gs = [];
  for (const [c, , loc] of LANGS.slice(1)) { const g = ifStart(valueT, IS, c); each(c, loc); ifElse(g); gs.push(g); }
  fallback();
  gs.reverse().forEach(ifEnd);
};
const speakIn = (t, code, loc) => code === 'es' ? speak(t, loc, null, ES_RATE) : code === 'en' ? speak(t, 'en-US', 'com.apple.siri.natural.simone') : speak(t, loc);
// voices: en (Simone), then the system voice for each other language. speakLang picks by the text's language;
// speakAs reads in SpeakLang: the saved Voice setting (jarvis-voice.txt) if it names a language, else the reply's lang
const speakLang = (t, langT) => langSwitch(langT, (c, loc) => speakIn(t, c, loc), () => speakIn(t, 'en'));
const speakAs = t => speakLang(t, text(variable('SpeakLang')));
// Asking before something is sent. The phone reads back the contact it really found and the text it will really send
// (not the AI's wording), in the reply's language. A language without a line here asks in English.
const { YES_PATTERN } = require('./confirm');
const ASK_SEND = {
  message: {
    en: ['To ', ': ', '. Send it?'], de: ['An ', ': ', '. Abschicken?'], es: ['Para ', ': ', '. ¿Lo envío?'], fr: ['À ', ' : ', '. Je l\'envoie ?'],
    it: ['A ', ': ', '. Lo invio?'], pt: ['Para ', ': ', '. Envio?'], nl: ['Aan ', ': ', '. Versturen?'], pl: ['Do ', ': ', '. Wysłać?'],
    tr: ['Alıcı ', ': ', '. Göndereyim mi?'], ja: ['宛先 ', '：', '。送信しますか？'],
  },
  voicemsg: {
    en: ['Send the recording to ', '?'], de: ['Aufnahme an ', ' schicken?'], es: ['¿Envío la grabación a ', '?'], fr: ['J\'envoie l\'enregistrement à ', ' ?'],
    it: ['Invio la registrazione a ', '?'], pt: ['Envio a gravação para ', '?'], nl: ['Opname versturen naar ', '?'], pl: ['Wysłać nagranie do ', '?'],
    tr: ['Kaydı göndereyim mi? Alıcı ', '.'], ja: ['録音を送信しますか？宛先 ', '。'],
  },
  sharelocation: {
    en: ['Send your location to ', '? With the text: ', ''], de: ['Deinen Standort an ', ' schicken? Mit dem Text: ', ''], es: ['¿Envío tu ubicación a ', '? Con el texto: ', ''],
    fr: ['J\'envoie ta position à ', ' ? Avec le texte : ', ''], it: ['Invio la tua posizione a ', '? Con il testo: ', ''], pt: ['Envio a tua localização para ', '? Com o texto: ', ''],
    nl: ['Je locatie versturen naar ', '? Met de tekst: ', ''], pl: ['Wysłać twoją lokalizację do ', '? Z tekstem: ', ''], tr: ['Konumunu göndereyim mi? Alıcı ', '. Metin: ', ''],
    ja: ['現在地を送信しますか？宛先 ', '。本文：', ''],
  },
};
// reads the question back (values fill the gaps), listens, and returns the match: it has a value only for a clear yes
const askToSend = (kind, ...values) => {
  const question = code => text(...(ASK_SEND[kind][code] || ASK_SEND[kind].en).flatMap((s, i) => i < values.length ? [s, values[i]] : [s]));
  const ask = (code, loc) => {
    const q = question(code);
    act('is.workflow.actions.setvariable', { WFInput: attach(q), WFVariableName: 'Said' });
    speakIn(q, code, loc);
  };
  langSwitch(text(variable('SpeakLang')), ask, () => ask('en'));
  const dU = U(); act('is.workflow.actions.dictatetext', { WFSpeechLanguage: 'en-US', WFDictateTextStopListening: 'After Pause', UUID: dU });
  const yU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: YES_PATTERN, text: tok(out(dU, 'Dictated Text')), WFMatchTextCaseSensitive: false, UUID: yU });
  return out(yU, 'Matches');
};
const notSent = () => {
  speak("Okay, I didn't send it.", 'en-US', 'com.apple.siri.natural.simone');
  act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('Said'), " (Not sent: I didn't clearly say yes.)")), WFVariableName: 'Said' });
};
// debug mode ("debug on"): name the AI that answered
// Computers that may be off (the media server sleeps at night). Shortcuts can't catch a failed SSH call or download:
// the shortcut stops with an error. So before calling one, its name is written to jarvis-down.txt with the time,
// and removed when the call comes back. A name still there means the last try never came back: for DOWN_MIN
// minutes Jarvis doesn't try that computer again and falls through (next AI, or says so) instead of failing again.
const DOWN_MIN = 15;
const downFile = (t) => {
  act('is.workflow.actions.setvariable', { WFInput: attach(t), WFVariableName: 'DownCfg' });
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('DownCfg'))), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-down.txt' });
};
// the file without the line for hostT
const downWithout = (hostT) => {
  const u = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('DownCfg'))), WFReplaceTextFind: tok(text('(?im)^', hostT, '\\|.*$\\n?')), WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: u });
  return out(u, 'Updated Text');
};
const markTrying = (hostT) => {
  const nU = U(); act('is.workflow.actions.date', { UUID: nU });
  const fU = U(); act('is.workflow.actions.format.date', { WFDateFormatStyle: 'Custom', WFDateFormat: 'yyyy-MM-dd HH:mm:ss', UUID: fU, WFDate: tok(out(nU, 'Date')) });
  downFile(text(downWithout(hostT), hostT, '|', out(fU, 'Formatted Date'), '\n'));
};
const markAnswered = (hostT) => downFile(text(downWithout(hostT)));
// sets IsDown to "yes" when hostT didn't answer within the last DOWN_MIN minutes
const downCheck = (hostT) => {
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'IsDown' });
  const mU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok(text('(?im)(?<=^', hostT, '\\|).+$')), text: tok(text(variable('DownCfg'))), WFMatchTextCaseSensitive: false, UUID: mU });
  const fU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(mU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fU });
  const gHas = ifStart(out(fU, 'Item from List'), HAS_VALUE);
  const when = getDates(text(out(fU, 'Item from List')));
  const nU = U(); act('is.workflow.actions.date', { UUID: nU });
  const tbU = U(); act('is.workflow.actions.gettimebetweendates', { WFInput: attach(when), WFTimeUntilFromDate: tok(out(nU, 'Date')), WFTimeUntilUnit: 'Minutes', UUID: tbU });
  // the sign depends on the order of the dates, so allow both: within DOWN_MIN minutes either way
  const okU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^-?(' + Array.from({ length: DOWN_MIN }, (_, i) => i).join('|') + ')([.,]\\d+)?$', text: tok(text(out(tbU, 'Time Between Dates'))), WFMatchTextCaseSensitive: false, UUID: okU });
  const gRecent = ifStart(out(okU, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'IsDown' });
  ifEnd(gRecent);
  ifEnd(gHas);
};
const debugSay = who => { const gd = ifStart(text(variable('Debug')), IS, 'on'); speak(text('Answered by ', who, '.'), 'en-US', 'com.apple.siri.natural.simone'); ifEnd(gd); };
// Text can't be turned into a Location reliably, so build one with the Street Address action
const addressFromReply = () => {
  const u = U(); act('is.workflow.actions.address', {
    WFAddressLine1: tok(D('street')), WFCity: tok(D('city')), WFState: tok(D('state')),
    WFPostalCode: tok(D('zip')), WFCountry: tok(D('country')), UUID: u,
  });
  return out(u, 'Street Address');
};
const dictField = pairs => ({ Value: { WFDictionaryFieldValueItems: pairs.map(([k, v]) => ({ WFItemType: 0, WFKey: tok(k), WFValue: v })) }, WFSerializationType: 'WFDictionaryFieldValue' });
const getDates = input => { const u = U(); act('is.workflow.actions.detect.date', { WFInput: attach(input), UUID: u }); return out(u, 'Dates'); };

// add text to the end of a file in the Shortcuts folder. Read + save instead of the Append to File action, which
// wrote only empty lines on the phone. Keeps the last ~30000 characters so the file can't grow without end.
const appendFile = (path, t) => {
  const oU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: path, WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: oU });
  const kU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '[\\s\\S]{0,30000}$', text: tok(text(out(oU, 'File'), t)), WFMatchTextCaseSensitive: false, UUID: kU });
  const cU = U(); act('is.workflow.actions.text.combine', { text: attach(out(kU, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: cU });
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(out(cU, 'Combined Text'))), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: path });
};
// ---------- TEST CASES (Jarvis Test) ----------
// Each is the JSON the model would return. "test" is a label shown in the picker.
function TEST_CASES(C) {
  const j = (label, rest, ...extra) => ['{"test":"' + label + '",' + rest, ...extra];
  const say = (msg) => '"say":"' + msg + '","lang":"en"}';
  const W = '"city":"Austin","state":"TX","country":"United States",';
  return [
    j('01 Speak', say('Speech works.')),
    j('02 Calendar event', '"action":"event","title":"Jarvis test","start":"tomorrow at 9:00","end":"tomorrow at 10:00",' + say('Added a test event tomorrow at nine.')),
    j('03 Reminder', '"action":"reminder","title":"Jarvis test","due":"tomorrow at 9:00",' + say('Added a test reminder.')),
    j('04 Reminder in a list', '"action":"reminder","title":"Jarvis test item","list":"Groceries",' + say('Added to Groceries.')),
    j('05 Note', '"action":"note","body":"Jarvis test note",' + say('Note saved.')),
    j('06 Message (asks first)', '"action":"message","to":"', C, '","body":"Jarvis test message",' + say('Send a test message? Say yes or no.')),
    j('07 WhatsApp (opens chat)', '"action":"whatsapp","to":"', C, '","body":"Jarvis test",' + say('Opening WhatsApp. Tap send.')),
    j('08 Signal', '"action":"signal","to":"', C, '",' + say('Opening Signal.')),
    j('09 Call', '"action":"call","to":"', C, '",' + say('Calling.')),
    j('10 FaceTime', '"action":"facetime","to":"', C, '",' + say('Starting FaceTime.')),
    j('11 Share location (asks first)', '"action":"sharelocation","to":"', C, '","body":"Jarvis test location.",' + say('Send your location? Say yes or no.')),
    j('12 Timer 10 s', '"action":"timer","seconds":"10",' + say('Ten second timer.')),
    j('13 Alarm 07:00', '"action":"alarm","time":"07:00","label":"Jarvis test",' + say('Alarm set for seven.')),
    j('14 Weather now', '"action":"weather",' + W + '"when":"now",' + say('Weather now.')),
    j('15 Weather tomorrow', '"action":"weather",' + W + '"when":"1",' + say('Weather tomorrow.')),
    j('16 Weather week', '"action":"weather",' + W + '"when":"week",' + say('Weather this week.')),
    j('17 Flashlight on', '"action":"flashlight","state":"on",' + say('Flashlight on.')),
    j('18 Flashlight off', '"action":"flashlight","state":"off",' + say('Flashlight off.')),
    j('19 Volume 50%', '"action":"volume","level":"0.5",' + say('Volume half.')),
    j('20 Brightness 60%', '"action":"brightness","level":"0.6",' + say('Brightness sixty percent.')),
    j('21 Do Not Disturb on', '"action":"setting","name":"dnd","state":"on",' + say('Do not disturb on.')),
    j('22 Do Not Disturb off', '"action":"setting","name":"dnd","state":"off",' + say('Do not disturb off.')),
    j('23 Wi-Fi on', '"action":"setting","name":"wifi","state":"on",' + say('Wi-Fi on.')),
    j('24 Bluetooth on', '"action":"setting","name":"bluetooth","state":"on",' + say('Bluetooth on.')),
    j('25 Low Power on', '"action":"setting","name":"lowpower","state":"on",' + say('Low power mode on.')),
    j('26 Low Power off', '"action":"setting","name":"lowpower","state":"off",' + say('Low power mode off.')),
    j('27 Battery', '"action":"battery",' + say('')),
    j('28 Play', '"action":"playback","command":"play",' + say('')),
    j('29 Pause', '"action":"playback","command":"pause",' + say('')),
    j('30 Next song', '"action":"playback","command":"next",' + say('')),
    j('31 Previous song', '"action":"playback","command":"previous",' + say('')),
    j('32 Shazam', '"action":"shazam",' + say('Listening.')),
    j('33 Read text (camera)', '"action":"read","source":"camera","question":"Read it out",' + say('Point the camera at some text.')),
    j('34 Read text (screen)', '"action":"read","source":"screen","question":"Summarize it",' + say('Reading your screen.')),
    j('35 Where am I', '"action":"whereami",' + say('')),
    j('36 Remember parking', '"action":"park",' + say('Parking spot saved.')),
    j('37 Find car', '"action":"findcar",' + say('Taking you to your car.')),
    j('38b Spotify radio', '"action":"radio",' + say('Playing your Spotify radio.')),
    j('38d Spotify song', '"action":"music","query":"Twilight of the Thunder God by Amon Amarth",' + say('Playing Twilight of the Thunder God.')),
    j('46 VPN Germany', '"action":"vpn","country":"Germany",' + say('Connecting the VPN to Germany.')),
    j('47 VPN off', '"action":"vpnoff",' + say('VPN disconnected.')),
    j('48 Move event', '"action":"editevent","title":"Jarvis test","start":"tomorrow at 11:00","end":"tomorrow at 12:00",' + say('Moving your Jarvis test event to eleven.')),
    j('49 Voice message', '"action":"voicemsg","to":"', C, '",' + say('Recording a voice message for up to 30 seconds. Tap stop when you are done.')),
    j('50 Denglish mode on', '"action":"listen","mode":"mix",' + say('Denglish mode. Each command records for 10 seconds.')),
    j('51 Denglish mode off', '"action":"listen","mode":"en",' + say('Back to English.')),
    j('52 Read messages', '"action":"inbox","question":"Read my unread messages",' + say('Checking your messages.')),
    j('53 Use Locally AI', '"action":"assistant","name":"locally",' + say('Okay, Locally AI answers first now.')),
    j('54 Use OpenCode', '"action":"assistant","name":"opencode",' + say('Okay, OpenCode answers first now.')),
    j('55 Mixed voices', '"action":"say","parts":[{"lang":"en","text":"In German you would say:"},{"lang":"de","text":"Wo ist der Bahnhof?"},{"lang":"en","text":"and in Spanish:"},{"lang":"es","text":"¿Dónde está la estación?"}],' + say('In German you would say: Wo ist der Bahnhof? And in Spanish: ¿Dónde está la estación?')),
    j('56 German voice for everything', '"action":"voice","name":"de",' + say('Okay, the German voice reads everything now.')),
    j('57 Normal voices', '"action":"voice","name":"auto",' + say('Okay, every language in its own voice again.')),
    j('59 New list', '"action":"newlist","name":"Jarvis Test List","items":["First item","Second item"],' + say('Made a new list called Jarvis Test List with two items.')),
    j('60 Talk for 1 minute', '"action":"talklong","seconds":"60",' + say('Go ahead, you have one minute. Tap stop when you are done.')),
    j('61 More to say', '"action":"more",' + say('Go on.')),
    j('62 Several list items', '"action":"reminder","list":"Jarvis Test List","items":["Oregano","Roma tomatoes","Chicken breast"],' + say('Added oregano, Roma tomatoes and chicken breast to Jarvis Test List.')),
    j('63 Photo to list', '"action":"read","source":"camera","list":"Jarvis Test List","question":"Add all the items on this list",' + say('Point the camera at the list.')),
    j('64 Remove reminder', '"action":"removereminder","titles":["First item"],"mode":"remove",' + say('Removed First item.')),
    j('65 Check off reminder', '"action":"removereminder","titles":["Second item"],"mode":"complete",' + say('Checked off Second item.')),
    j('66 Use my PC (asks for address and model once)', '"action":"assistant","name":"pc",' + say('Okay, your PC answers first now.')),
    j('67 Use OpenCode again', '"action":"assistant","name":"opencode",' + say('Okay, OpenCode answers first again.')),
    j('68 Debug on', '"action":"debug","state":"on",' + say('Debug mode is on.')),
    j('70 Web search', '"action":"search","query":"Kita Gebühren 2027",' + say('Let me look that up.')),
    j('69 Debug off', '"action":"debug","state":"off",' + say('Debug mode is off.')),
    j('58 Spanish reply', '"action":"say","say":"Hola, ¿en qué te puedo ayudar?","lang":"es"}'),
    j('38 Music', '"action":"music","query":"Amon Amarth",' + say('Playing Amon Amarth.')),
    j('39 Directions', '"action":"directions","place":"Marienplatz, Munich","mode":"walking",' + say('Directions to Marienplatz.')),
    j('40 Map search', '"action":"map","place":"pharmacy",' + say('Finding a pharmacy.')),
    j('41 Open link', '"action":"open","url":"https://example.com",' + say('Opening a website.')),
    j('42 Take photo', '"action":"camera",' + say('Say cheese.')),
    j('43 OpenCode camera', '"action":"look",' + say('Taking a look.')),
    j('44 Conversation mode', '"action":"chat",' + say('Go ahead, I am listening.')),
    j('45 Setup apps', '"action":"setup",' + say('Pick your apps.')),
  ];
}

// ---------- BEFORE THE LOOP ----------
if (TEST) {
  const askU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Contact name to use for call and message tests (first name as saved)', WFInputType: 'Text', UUID: askU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(askU, 'Provided Input')), WFVariableName: 'TestContact' });
}
const dateU = U(); act('is.workflow.actions.date', { UUID: dateU });
const NOW = out(dateU, 'Date');
const TODAY_FORMAT = { WFDateFormatStyle: 'Custom', WFDateFormat: 'EEEE, MMMM d, yyyy, h:mm a' };
const fdU = U(); act('is.workflow.actions.format.date', { ...TODAY_FORMAT, UUID: fdU, WFDate: tok(NOW) });
const TODAY = out(fdU, 'Formatted Date');

const listU = U(); act('is.workflow.actions.list', { WFItems: ['0', '1', '2', '3', '4', '5', '6'], UUID: listU });
let g = eachStart(out(listU, 'List'));
const adjU = U(); act('is.workflow.actions.adjustdate', { WFDate: tok(NOW), WFDuration: { Value: { Unit: 'days', Magnitude: variable('Repeat Item') }, WFSerializationType: 'WFQuantityFieldValue' }, UUID: adjU });
const dayU = U(); act('is.workflow.actions.format.date', { WFDateFormatStyle: 'Custom', WFDateFormat: 'EEEE yyyy-MM-dd', UUID: dayU, WFDate: tok(out(adjU, 'Adjusted Date')) });
text(out(dayU, 'Formatted Date'));
const DAYS = eachEnd(g);

const evU = U(); act('is.workflow.actions.filter.calendarevents', { UUID: evU });
g = eachStart(out(evU, 'Calendar Events'));
text(variable('Repeat Item', prop('Title')), ' at ', variable('Repeat Item', prop('Start Date')));
const EVENTS = eachEnd(g);

// open reminders with their list, so "what's on my grocery list?" can be answered (60: enough for a few lists, short enough for the prompt)
const remU = U(); act('is.workflow.actions.filter.reminders', {
  WFContentItemLimitEnabled: true, WFContentItemSortProperty: 'Due Date', UUID: remU, WFContentItemSortOrder: 'Ascending', WFContentItemLimitNumber: 60,
  WFContentItemFilter: { Value: { WFActionParameterFilterTemplates: [{ Operator: 4, Values: { Bool: false }, Removable: true, Property: 'Is Completed' }], WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false }, WFSerializationType: 'WFContentPredicateTableTemplate' },
});
g = eachStart(out(remU, 'Reminders'));
const rmT = text(variable('Repeat Item', prop('Title')), ' (list: ', variable('Repeat Item', prop('List')), ') due ', variable('Repeat Item', prop('Due Date')));
act('is.workflow.actions.text.replace', { WFInput: tok(rmT), WFReplaceTextFind: '\\s+due\\s*$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: U() });
const REMINDERS = eachEnd(g);

// reminder list names: the lists of up to 300 open reminders, plus lists Jarvis created (jarvis-lists.txt), duplicates removed
const rlnU = U(); act('is.workflow.actions.filter.reminders', {
  WFContentItemLimitEnabled: true, WFContentItemLimitNumber: 300, UUID: rlnU,
  WFContentItemFilter: { Value: { WFActionParameterFilterTemplates: [{ Operator: 4, Values: { Bool: false }, Removable: true, Property: 'Is Completed' }], WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false }, WFSerializationType: 'WFContentPredicateTableTemplate' },
});
g = eachStart(out(rlnU, 'Reminders'));
text(variable('Repeat Item', prop('List')));
const LN = eachEnd(g);
const jlU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-lists.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: jlU });
const lnAll = text(LN, '\n', out(jlU, 'File'));
const lnDdU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(lnAll), WFReplaceTextFind: '(?m)^[ \\t]*(.+?)[ \\t]*\\n(?=[\\s\\S]*^[ \\t]*\\1[ \\t]*$)|^\\s*\\n', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: lnDdU });
const LISTS = out(lnDdU, 'Updated Text');



// weather: current conditions + daily forecast
const wcU = U(); act('is.workflow.actions.weather.currentconditions', { UUID: wcU });
const WC = out(wcU, 'Weather Conditions');
const WEATHER_NOW = text(WC,', ', { ...WC, Aggrandizements: prop('Temperature') }, ', feels like ', { ...WC, Aggrandizements: prop('Feels Like') },
  ', high ', { ...WC, Aggrandizements: prop('High') }, ', low ', { ...WC, Aggrandizements: prop('Low') }, ', rain chance ', { ...WC, Aggrandizements: prop('Precipitation Chance') });
const wfU = U(); act('is.workflow.actions.weather.forecast', { WFWeatherForecastType: 'Daily', UUID: wfU });
g = eachStart(out(wfU, 'Weather Conditions'));
text(variable('Repeat Item', prop('Date')), ': ', variable('Repeat Item'), ', high ', variable('Repeat Item', prop('High')), ', low ', variable('Repeat Item', prop('Low')), ', rain chance ', variable('Repeat Item', prop('Precipitation Chance')));
const FORECAST = eachEnd(g);

const emptyT = text('');
// conversation memory between runs, kept in the Shortcuts folder (last ~2500 characters)
const hfU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-history.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: hfU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(hfU, 'File'))), WFVariableName: 'History' });

// which optional apps are installed: asked once, saved in the Shortcuts folder as jarvis-apps.txt
const APP_CHOICES = ['Locally AI', 'Google Maps', 'Spotify', 'WhatsApp', 'Signal', 'Proton VPN', 'Groq (mixed-language listening)', 'Jarvis Transcribe (mixed-language listening on the phone)'];
function setupApps() {
  const lU = U(); act('is.workflow.actions.list', { WFItems: APP_CHOICES, UUID: lU });
  const chU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(out(lU, 'List')), WFChooseFromListActionPrompt: 'Jarvis setup: which of these apps do you have?', WFChooseFromListActionSelectMultiple: true, UUID: chU });
  const cbU = U(); act('is.workflow.actions.text.combine', { text: attach(out(chU, 'Chosen Item')), WFTextSeparator: 'Custom', WFTextCustomSeparator: ', ', UUID: cbU });
  const appsT = text('Installed: ', out(cbU, 'Combined Text'));
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(appsT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-apps.txt' });
  act('is.workflow.actions.setvariable', { WFInput: attach(appsT), WFVariableName: 'Apps' });
  // Groq: ask for the free API key once, keep it only in the Shortcuts folder on this phone
  const gK = ifStart(text(variable('Apps')), CONTAINS, 'Groq');
  const kU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Paste your free Groq API key (console.groq.com → API Keys)', WFInputType: 'Text', UUID: kU });
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(out(kU, 'Provided Input')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-groq.txt' });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(kU, 'Provided Input')), WFVariableName: 'GroqKey' });
  ifEnd(gK);
}
const cfgU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-apps.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: cfgU });
// check the File itself (an empty Text would count as a value), but keep Apps as Text so "contains" works
g = ifStart(out(cfgU, 'File'), NO_VALUE);
setupApps();
ifElse(g);
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(cfgU, 'File'))), WFVariableName: 'Apps' });
ifEnd(g);

// your languages, picked in setup and saved in jarvis-languages.txt as two lines:
//   main: es
//   English (en), Spanish (es)
function setupLanguages() {
  const lU = U(); act('is.workflow.actions.list', { WFItems: LANGS.map(([c, n]) => `${n} (${c})`), UUID: lU });
  const chU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(out(lU, 'List')), WFChooseFromListActionPrompt: 'Jarvis setup: which languages do you speak with Jarvis?', WFChooseFromListActionSelectMultiple: true, UUID: chU });
  const cbU = U(); act('is.workflow.actions.text.combine', { text: attach(out(chU, 'Chosen Item')), WFTextSeparator: 'Custom', WFTextCustomSeparator: ', ', UUID: cbU });
  const mnU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(out(chU, 'Chosen Item')), WFChooseFromListActionPrompt: 'Which one should Jarvis start in?', UUID: mnU });
  const mcU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(mnU, 'Chosen Item')), WFReplaceTextFind: '^.*\\((\\w+)\\)\\s*$', WFReplaceTextReplace: '$1', WFReplaceTextRegularExpression: true, UUID: mcU });
  const cfgT = text('main: ', out(mcU, 'Updated Text'), '\n', out(cbU, 'Combined Text'));
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(cfgT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-languages.txt' });
  act('is.workflow.actions.setvariable', { WFInput: attach(cfgT), WFVariableName: 'LangCfg' });
}
// read LangCfg into MainLang ("es"), Languages ("English (en), Spanish (es)") and GroqHint ("Mixed English and Spanish speech.")
function loadLanguages() {
  const mU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<=main: )\\w+', text: tok(text(variable('LangCfg'))), WFMatchTextCaseSensitive: false, UUID: mU });
  const fU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(mU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fU });
  act('is.workflow.actions.setvariable', { WFInput: attach(text(out(fU, 'Item from List'))), WFVariableName: 'MainLang' });
  const lsU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('LangCfg'))), WFReplaceTextFind: '(?s)^\\s*main:[^\\n]*\\n\\s*|\\s+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: lsU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(lsU, 'Updated Text')), WFVariableName: 'Languages' });
  // Whisper's hint names your languages. Never Spanish next to German: it made Whisper write German as Spanish ("¿Quién ha…" for "Wer hat…")
  const nmU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('Languages'))), WFReplaceTextFind: ' \\(\\w+\\)', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: nmU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(nmU, 'Updated Text')), WFVariableName: 'HintLangs' });
  const gDe = ifStart(text(variable('Languages')), CONTAINS, '(de)');
  const nsU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('HintLangs'))), WFReplaceTextFind: ', Spanish\\b|\\bSpanish, ', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: nsU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(nsU, 'Updated Text')), WFVariableName: 'HintLangs' });
  ifEnd(gDe);
  const andU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('HintLangs'))), WFReplaceTextFind: ', (?=[^,]*$)', WFReplaceTextReplace: ' and ', WFReplaceTextRegularExpression: true, UUID: andU });
  act('is.workflow.actions.setvariable', { WFInput: attach(text('Mixed ', out(andU, 'Updated Text'), ' speech.')), WFVariableName: 'GroqHint' });
}
const lcU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-languages.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: lcU });
g = ifStart(out(lcU, 'File'), NO_VALUE);
setupLanguages();
ifElse(g);
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(lcU, 'File'))), WFVariableName: 'LangCfg' });
ifEnd(g);
loadLanguages();

// last listening language (a language code, or "mix" for mixed speech via Groq), saved in the Shortcuts folder; starts in your main language
const lgU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-lang.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: lgU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(lgU, 'File'))), WFVariableName: 'Listen' });
const lsChk = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\w', text: tok(text(variable('Listen'))), WFMatchTextCaseSensitive: false, UUID: lsChk });
g = ifStart(out(lsChk, 'Matches'), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('MainLang'))), WFVariableName: 'Listen' });
// with Groq or Jarvis Transcribe (Whisper on the phone) mixed listening is the default: Apple dictation hears one language only
for (const app of ['Groq', 'Jarvis Transcribe']) {
  const gMixDef = ifStart(text(variable('Apps')), CONTAINS, app);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('mix')), WFVariableName: 'Listen' });
  ifEnd(gMixDef);
}
ifEnd(g);

// main assistant: "opencode" (default), "locally", "pc" or "groq", saved in jarvis-ai.txt.
// Any unrecognized or empty value defaults to "opencode".
const aiU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-ai.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: aiU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(aiU, 'File'))), WFVariableName: 'AI' });
const aiKnownU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^(opencode|locally|pc|groq)$', text: tok(variable('AI')), WFMatchTextCaseSensitive: false, UUID: aiKnownU });
const gAiDefault = ifStart(out(aiKnownU, 'Matches'), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('opencode')), WFVariableName: 'AI' });
ifEnd(gAiDefault);
// computers that didn't answer lately (see downCheck)
const dnU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-down.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: dnU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(dnU, 'File'))), WFVariableName: 'DownCfg' });

// reading voice: empty/"auto" = each language in its own voice, or "de"/"es"/"en" = one voice reads everything (jarvis-voice.txt)
const voU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-voice.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: voU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(voU, 'File'))), WFVariableName: 'Voice' });

// Groq API key (only used when Groq is ticked in setup)
const gkU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-groq.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: gkU });
const gK0 = ifStart(out(gkU, 'File'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(gkU, 'File'))), WFVariableName: 'GroqKey' });
ifElse(gK0);
const gK1 = ifStart(text(variable('Apps')), CONTAINS, 'Groq');
const k2U = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Paste your free Groq API key (console.groq.com → API Keys)', WFInputType: 'Text', UUID: k2U });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(out(k2U, 'Provided Input')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-groq.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(k2U, 'Provided Input')), WFVariableName: 'GroqKey' });
ifEnd(gK1);
ifEnd(gK0);

// your own model (Ollama, LM Studio or any OpenAI-compatible server), saved by "use my PC" in jarvis-pc.txt:
//   url: https://my-pc.my-tailnet.ts.net/v1/chat/completions
//   model: gemma4:26b
//   key: (optional)
//   prompt: full (optional: the full prompt instead of the short one)
const pcU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-pc.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: pcU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(pcU, 'File'))), WFVariableName: 'PcCfg' });
const pcField = (name, varName) => {
  const m = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?im)(?<=^' + name + ':[ \\t]{0,9})\\S+', text: tok(text(variable('PcCfg'))), WFMatchTextCaseSensitive: false, UUID: m });
  const fi = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(m, 'Matches')), WFItemSpecifier: 'First Item', UUID: fi });
  // the match itself, not Text: an empty Text would count as "has a value"
  act('is.workflow.actions.setvariable', { WFInput: attach(out(fi, 'Item from List')), WFVariableName: varName });
};
pcField('url', 'PcUrl'); pcField('model', 'PcModel'); pcField('key', 'PcKey'); pcField('prompt', 'PcPrompt');

// OpenCode server (opencode serve, or OpenCode's remote server). Saved in jarvis-opencode.txt:
//   url: http://your-pc:4096
//   password: your server password
// The server username is OpenCode's default "opencode". A trailing slash on url is stripped.
const ocU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-opencode.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: ocU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(ocU, 'File'))), WFVariableName: 'OcCfg' });
const ocField = (name, varName) => {
  const m = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?im)(?<=^' + name + ':[ \\t]{0,9})\\S+', text: tok(text(variable('OcCfg'))), WFMatchTextCaseSensitive: false, UUID: m });
  const fi = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(m, 'Matches')), WFItemSpecifier: 'First Item', UUID: fi });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(fi, 'Item from List')), WFVariableName: varName });
};
ocField('url', 'OcUrl'); ocField('password', 'OcPass');
// Optional fallback model on the OpenCode server when the default (OpenCode Go) model fails or is out of
// quota: provider/model, e.g. google/gemini-3.1-flash-lite (paid API key, tested to follow the Jarvis prompt)
// or opencode/deepseek-v4.1-flash-free (free, when the OpenCode free limit is not reached).
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'OcFallback' });
const fbMU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?im)(?<=^fallback:[ \\t]{0,9})\\S+', text: tok(text(variable('OcCfg'))), WFMatchTextCaseSensitive: false, UUID: fbMU });
const gFbHas = ifStart(out(fbMU, 'Matches'), HAS_VALUE);
const fbFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fbMU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fbFU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fbFU, 'Item from List')), WFVariableName: 'OcFallback' });
ifEnd(gFbHas);
const gFbDef = ifStart(variable('OcFallback'), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('google/gemini-3.1-flash-lite')), WFVariableName: 'OcFallback' });
ifEnd(gFbDef);
const fbPU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^[^/]+', text: tok(variable('OcFallback')), WFMatchTextCaseSensitive: false, UUID: fbPU });
const fbPFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fbPU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fbPFU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fbPFU, 'Item from List')), WFVariableName: 'OcFbProv' });
const fbIU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<=^[^/]+/).+$', text: tok(variable('OcFallback')), WFMatchTextCaseSensitive: false, UUID: fbIU });
const fbIFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fbIU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fbIFU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fbIFU, 'Item from List')), WFVariableName: 'OcFbModel' });

if (!TEST) {
  const gNoOc = ifStart(variable('OcUrl'), NO_VALUE);
  const ocUrlAskU = U();
  act('is.workflow.actions.ask', { WFAskActionPrompt: 'OpenCode server URL (for example http://your-pc:4096 or your OpenCode remote URL)', WFAskActionDefaultAnswer: 'http://YOUR-PC:4096', WFInputType: 'Text', UUID: ocUrlAskU });
  const ocPassAskU = U();
  act('is.workflow.actions.ask', { WFAskActionPrompt: 'OpenCode server password (OPENCODE_PASSWORD / the password printed by opencode serve)', WFInputType: 'Text', UUID: ocPassAskU });
  const ocCfgText = text('url: ', out(ocUrlAskU, 'Provided Input'), '\npassword: ', out(ocPassAskU, 'Provided Input'), '\n');
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(ocCfgText), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-opencode.txt' });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(ocUrlAskU, 'Provided Input')), WFVariableName: 'OcUrl' });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(ocPassAskU, 'Provided Input')), WFVariableName: 'OcPass' });
  ifEnd(gNoOc);
}
const ocTrimU = U();
act('is.workflow.actions.text.replace', { WFInput: tok(variable('OcUrl')), WFReplaceTextFind: '/+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: ocTrimU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(ocTrimU, 'Updated Text')), WFVariableName: 'OcBase' });

// debug: "on" = say which AI answered after each reply (jarvis-debug.txt)
const dbU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-debug.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: dbU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(dbU, 'File'))), WFVariableName: 'Debug' });

// your computers for the "machine" action (jarvis-machines.txt), one per line: name: user@host description
//   linux: you@media-box Jellyfin media server
// the AI only sees the names and descriptions, not the logins
const mcU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-machines.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: mcU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(mcU, 'File'))), WFVariableName: 'MachCfg' });
// src/machines.local.txt (gitignored, personal builds only): your computers in the same format. If the phone's file
// doesn't have its first line yet, the phone's file is replaced with it once (fixes a file saved with a wrong name)
const machSeedFile = path.join(__dirname, 'machines.local.txt');
if (fs.existsSync(machSeedFile)) {
  const seed = fs.readFileSync(machSeedFile, 'utf8').replace(/\r\n/g, '\n').split('\n').map(l => l.trim()).filter(l => /^[^:#]+:\s*\S+@\S+/.test(l)).join('\n');
  if (seed) {
    console.log('machines: seeded from src/machines.local.txt (' + seed.split('\n').length + ')');
    const gSeed = ifStart(text(variable('MachCfg')), CONTAINS, seed.split('\n')[0]);
    ifElse(gSeed);
    act('is.workflow.actions.setvariable', { WFInput: attach(text(seed)), WFVariableName: 'MachCfg' });
    act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(seed, '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-machines.txt' });
    ifEnd(gSeed);
  }
}
const mdU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('MachCfg'))), WFReplaceTextFind: '(?m)^([^:\\n]+):[ \\t]*\\S+[ \\t]+(\\S.*?)[ \\t]*$', WFReplaceTextReplace: '$1 ($2)', WFReplaceTextRegularExpression: true, UUID: mdU });
const mnU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(mdU, 'Updated Text')), WFReplaceTextFind: '(?m):[ \\t]*\\S+', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: mnU });
const mn2U = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(mnU, 'Updated Text')), WFReplaceTextFind: '\\s*\\n\\s*(?=\\S)', WFReplaceTextReplace: '; ', WFReplaceTextRegularExpression: true, UUID: mn2U });
act('is.workflow.actions.setvariable', { WFInput: attach(out(mn2U, 'Updated Text')), WFVariableName: 'Machines' });

// ---------- PROMPT FROM YOUR SERVER + UPDATE CHECK ----------
// The prompts are templates: [Today], [Dictated]... are filled in on the phone each turn (see fillPrompt in the loop),
// so a newer prompt can come from your server without rebuilding. Order: built-in copy < saved copy < fresh copy.
const readSrc = f => fs.readFileSync(path.join(__dirname, f), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const promptFile = promptFileName(__dirname);
console.log('prompt: src/' + promptFile);
const PROMPT = readSrc(promptFile);
const LITE = readSrc('prompt.lite.txt');
const LOCAL = readSrc('prompt.locally.txt');
checkPromptVars(PROMPT, promptFile); checkPromptVars(LITE, 'prompt.lite.txt'); checkPromptVars(LOCAL, 'prompt.locally.txt');
act('is.workflow.actions.setvariable', { WFInput: attach(text(PROMPT)), WFVariableName: 'PromptTpl' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(LITE)), WFVariableName: 'LiteTpl' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(LOCAL)), WFVariableName: 'LocallyTpl' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('built in')), WFVariableName: 'PromptFrom' });
// take prompt/lite/locally from a jarvis.json dictionary (a missing key keeps the one we have)
const usePrompts = (dictOut, from) => {
  const gPr = ifStart(dictOut('prompt'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(dictOut('prompt'))), WFVariableName: 'PromptTpl' });
  act('is.workflow.actions.setvariable', { WFInput: attach(text(from)), WFVariableName: 'PromptFrom' });
  ifEnd(gPr);
  const gLi = ifStart(dictOut('lite'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(dictOut('lite'))), WFVariableName: 'LiteTpl' });
  ifEnd(gLi);
  const gLo = ifStart(dictOut('locally'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(dictOut('locally'))), WFVariableName: 'LocallyTpl' });
  ifEnd(gLo);
};
if (!TEST && SYNC_URL) {
  // the copy saved by the last successful fetch
  const scU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-sync.json', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: scU });
  const gSc = ifStart(out(scU, 'File'), HAS_VALUE);
  const scdU = U(); act('is.workflow.actions.detect.dictionary', { WFInput: attach(out(scU, 'File')), UUID: scdU });
  usePrompts(k => out(scdU, 'Dictionary', key(k)), 'saved copy');
  ifEnd(gSc);

  // Shortcuts can't catch a failed download: if the server can't be reached, iOS stops the shortcut with an error.
  // So "pending" is saved before the download and "ok" after it. Finding "pending" means the last try stopped:
  // this run skips the download and uses the saved copy, and the next run tries again.
  const stU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-sync-state.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: stU });
  const saveState = s => act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(s)), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-sync-state.txt' });
  const gPend = ifStart(text(out(stU, 'File')), IS, 'pending');
  saveState('skipped');
  appendFile('jarvis-log.txt', text('=== ', TODAY, ' | prompt: the last download from ', SYNC_URL, " didn't finish, using the saved copy\n"));
  ifElse(gPend);
  if (SYNC.token) {
    // a read-only GitHub token for the private repo with jarvis.json, asked once and kept only on this phone
    const tkU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-sync-token.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: tkU });
    const gTk = ifStart(out(tkU, 'File'), HAS_VALUE);
    act('is.workflow.actions.setvariable', { WFInput: attach(text(out(tkU, 'File'))), WFVariableName: 'SyncToken' });
    ifElse(gTk);
    const tkAU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Paste the read-only GitHub token Jarvis uses to load its instructions', WFInputType: 'Text', UUID: tkAU });
    act('is.workflow.actions.documentpicker.save', { WFInput: attach(out(tkAU, 'Provided Input')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-sync-token.txt' });
    act('is.workflow.actions.setvariable', { WFInput: attach(text(out(tkAU, 'Provided Input'))), WFVariableName: 'SyncToken' });
    ifEnd(gTk);
  }
  // offline (no external IP): don't try, the saved copy is used
  const sipU = U(); act('is.workflow.actions.getipaddress', { WFIPAddressSourceOption: 'External', WFIPAddressTypeOption: 'IPv4', UUID: sipU });
  const gSOn = ifStart(out(sipU, 'Current IP Address'), HAS_VALUE);
  saveState('pending');
  const syncHeaders = [['Accept', tok('application/vnd.github.raw+json')], ['Cache-Control', tok('no-cache')]];
  if (SYNC.token) syncHeaders.push(['Authorization', tok(text('Bearer ', variable('SyncToken')))]);
  const syU = U(); act('is.workflow.actions.downloadurl', { WFURL: SYNC_URL, WFHTTPMethod: 'GET', WFHTTPHeaders: dictField(syncHeaders), ShowWhenRun: false, UUID: syU });
  saveState('ok');
  const sydU = U(); act('is.workflow.actions.detect.dictionary', { WFInput: attach(out(syU, 'Contents of URL')), UUID: sydU });
  const SY = k => out(sydU, 'Dictionary', key(k));
  const gSyOk = ifStart(SY('prompt'), HAS_VALUE);
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(out(syU, 'Contents of URL')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-sync.json' });
  usePrompts(SY, 'server');

  // a new build of this shortcut: offer it once a day ("Later" waits until tomorrow)
  const gNew = ifStart(SY('build'), HAS_VALUE);
  const gSame = ifStart(text(SY('build')), IS, BUILD);
  ifElse(gSame);
  const ymdU = U(); act('is.workflow.actions.format.date', { WFDateFormatStyle: 'Custom', WFDateFormat: 'yyyy-MM-dd', UUID: ymdU, WFDate: tok(NOW) });
  const skipKey = text(SY('build'), ' ', out(ymdU, 'Formatted Date'));
  const skU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-update-skip.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: skU });
  const skmU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok('^\\s*', skipKey, '\\s*$'), text: tok(text(out(skU, 'File'))), WFMatchTextCaseSensitive: false, UUID: skmU });
  const gAsk = ifStart(out(skmU, 'Matches'), NO_VALUE);
  speak('A new version of Jarvis is ready.', 'en-US', 'com.apple.siri.natural.simone');
  const upLU = U(); act('is.workflow.actions.list', { WFItems: ['Install it now', 'Later'], UUID: upLU });
  const upCU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(out(upLU, 'List')), WFChooseFromListActionPrompt: 'A new version of Jarvis is ready', UUID: upCU });
  const gInst = ifStart(text(out(upCU, 'Chosen Item')), IS, 'Install it now');
  // Safari downloads the signed .shortcut; open it and choose Replace to keep your Jarvis settings files
  act('is.workflow.actions.openurl', { WFInput: tok(text(SY('shortcut'))) });
  act('is.workflow.actions.exit', {});
  ifElse(gInst);
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(skipKey), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-update-skip.txt' });
  ifEnd(gInst);
  ifEnd(gAsk);
  ifEnd(gSame);
  ifEnd(gNew);
  ifElse(gSyOk);
  // an answer without a prompt (wrong token, missing file): keep the saved copy and note why in the log
  appendFile('jarvis-log.txt', text('=== ', TODAY, ' | prompt: no prompt from ', SYNC_URL, ', using the saved copy. The answer was: ', out(syU, 'Contents of URL'), '\n'));
  ifEnd(gSyOk);
  ifEnd(gSOn);
  ifEnd(gPend);
}

// Inside the main Repeat loop, a nested Repeat with Each names its item "Repeat Item 2" ("Repeat Item" would be the last item of an earlier loop).
// ---------- LOOP ----------
// Silence or "stop" ends a conversation. This limit only stops a runaway loop (background talk or TV heard as requests);
// at 10 it cut real conversations off without a word right after an answer.
const MAX_TURNS = 100;
const loopG = U();
act('is.workflow.actions.repeat.count', { GroupingIdentifier: loopG, WFRepeatCount: TEST ? 60 : MAX_TURNS, WFControlFlowMode: 0 });

let DICTATED;
if (TEST) {
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Tests' });
  for (const t of TEST_CASES(variable('TestContact'))) act('is.workflow.actions.appendvariable', { WFInput: attach(text(...t)), WFVariableName: 'Tests' });
  const pickU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(variable('Tests')), WFChooseFromListActionPrompt: 'Pick a test (Cancel to stop)', UUID: pickU });
  DICTATED = out(pickU, 'Chosen Item');
} else {
  // Apple dictation understands one language at a time: listen in the language of the last reply (remembered between runs)
  const dictate = () => langSwitch(text(variable('Listen')), (c, loc) => {
    const dU = U(); act('is.workflow.actions.dictatetext', { WFSpeechLanguage: loc, WFDictateTextStopListening: 'After Pause', UUID: dU });
    act('is.workflow.actions.setvariable', { WFInput: attach(out(dU, 'Dictated Text')), WFVariableName: 'Heard' });
  }, () => {
    const dU = U(); act('is.workflow.actions.dictatetext', { WFSpeechLanguage: 'en-US', WFDictateTextStopListening: 'After Pause', UUID: dU });
    act('is.workflow.actions.setvariable', { WFInput: attach(out(dU, 'Dictated Text')), WFVariableName: 'Heard' });
  });
  // mixed mode ("mix", switched on by saying "Denglish", "Spanglish", "mixed"...): Groq (Whisper large-v3) understands your languages, also mixed.
  // Record 15 seconds, upload, read back the text. Otherwise Apple dictation, which stops when I stop talking.
  const fileItem = (k, v) => ({ WFItemType: 5, WFKey: tok(k), WFValue: { Value: attach(v), WFSerializationType: 'WFTokenAttachmentParameterState' } });
  const textItem = (k, v) => ({ WFItemType: 0, WFKey: tok(k), WFValue: tok(v) });
  const groqListen = (secs) => {
  const recU = U(); act('is.workflow.actions.recordaudio', { WFRecordingCompression: 'Normal', WFRecordingStart: 'Immediately', WFRecordingEnd: 'After Time', WFRecordingTimeInterval: { Value: { Unit: 'sec', Magnitude: secs }, WFSerializationType: 'WFQuantityFieldValue' }, UUID: recU });
  const gqU = U(); act('is.workflow.actions.downloadurl', {
    WFURL: 'https://api.groq.com/openai/v1/audio/transcriptions', WFHTTPMethod: 'POST', WFHTTPBodyType: 'Form',
    WFHTTPHeaders: dictField([['Authorization', tok(text('Bearer ', variable('GroqKey')))]]),
    WFFormValues: { Value: { WFDictionaryFieldValueItems: [
      fileItem('file', out(recU, 'Recorded Audio')),
      textItem('model', 'whisper-large-v3'),
      // the hint names your languages (see loadLanguages). It must never read like a request: on silence Whisper
      // sometimes repeats it word for word (the old hint "Ich brauche directions nach Edeka" started navigation by itself)
      textItem('prompt', variable('GroqHint')),
      // verbose_json adds no_speech_prob per segment, so silence can be told apart from Whisper's made-up sentences
      textItem('response_format', 'verbose_json'),
      textItem('temperature', '0'),
    ] }, WFSerializationType: 'WFDictionaryFieldValue' },
    UUID: gqU });
  const gtU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(gqU, 'Contents of URL')), WFDictionaryKey: 'text', WFGetDictionaryValueType: 'Value', UUID: gtU });
  const gqChk = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(out(gtU, 'Dictionary Value')), WFMatchTextCaseSensitive: false, UUID: gqChk });
  // silence: Whisper invents sentences ("I'm going to the airport") from a quiet recording. If Groq answered with
  // segments but none is likely speech (no_speech_prob under 0.6), treat it as silence: Heard stays empty and Jarvis ends.
  const segU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '"segments"', text: tok(text(out(gqU, 'Contents of URL'))), WFMatchTextCaseSensitive: false, UUID: segU });
  const spU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '"no_speech_prob"\\s*:\\s*(0(\\.[0-5]\\d*)?|\\d+(\\.\\d+)?[eE]-\\d+)\\s*[,}]', text: tok(text(out(gqU, 'Contents of URL'))), WFMatchTextCaseSensitive: false, UUID: spU });
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Silent' });
  const gSeg = ifStart(out(segU, 'Matches'), HAS_VALUE);
  const gNoSp = ifStart(out(spU, 'Matches'), NO_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'Silent' });
  ifEnd(gNoSp);
  ifEnd(gSeg);
  // Whisper repeating its hint (current or old) also means silence
  const echoU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^\\W*(mixed [\\p{L} ,]+ speech|mixed english, german|[ie]ch brauche directions nach edeka)', text: tok(text(out(gtU, 'Dictionary Value'))), WFMatchTextCaseSensitive: false, UUID: echoU });
  const gEcho = ifStart(out(echoU, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'Silent' });
  ifEnd(gEcho);
  const gSil = ifStart(text(variable('Silent')), IS, 'yes');
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Heard' });
  ifElse(gSil);
  const gOk = ifStart(out(gqChk, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(out(gtU, 'Dictionary Value'))), WFVariableName: 'Heard' });
  ifElse(gOk);
  speak("Groq didn't understand that, using normal dictation.", 'en-US', 'com.apple.siri.natural.simone');
  act('is.workflow.actions.showresult', { Text: tok(text('Groq replied: ', out(gqU, 'Contents of URL'))) });
  appendFile('jarvis-log.txt', text('=== ', TODAY, ' | Groq failed: ', out(gqU, 'Contents of URL'), '\n'));
  act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'DoDictate' });
  ifEnd(gOk);
  ifEnd(gSil);
  };
  // mixed listening on the phone: record, then hand the audio to your own shortcut "Jarvis Transcribe", which runs an
  // on-device speech-to-text app (for example Whisper Notes' "Transcribe Audio File" action) and outputs the text.
  // Nothing leaves the phone. Ticked as "Jarvis Transcribe" in setup; used instead of Groq.
  const localListen = (secs) => {
  const recU = U(); act('is.workflow.actions.recordaudio', { WFRecordingCompression: 'Normal', WFRecordingStart: 'Immediately', WFRecordingEnd: 'After Time', WFRecordingTimeInterval: { Value: { Unit: 'sec', Magnitude: secs }, WFSerializationType: 'WFQuantityFieldValue' }, UUID: recU });
  const rwU = U(); act('is.workflow.actions.runworkflow', { WFWorkflow: { isSelf: false, workflowName: 'Jarvis Transcribe' }, WFWorkflowName: 'Jarvis Transcribe', WFShowWorkflow: false, WFInput: attach(out(recU, 'Recorded Audio')), UUID: rwU });
  act('is.workflow.actions.setvariable', { WFInput: attach(text(out(rwU, 'Shortcut Result'))), WFVariableName: 'Heard' });
  };
  const mixedListen = (secs) => {
  const gJt = ifStart(text(variable('Apps')), CONTAINS, 'Jarvis Transcribe');
  localListen(secs);
  ifElse(gJt);
  groqListen(secs);
  ifEnd(gJt);
  };
  // "let me talk for 5 minutes": the next recording runs for RecSecs seconds (tap stop to finish early), then RecSecs is cleared
  const rsU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^\\d+$', text: tok(text(variable('RecSecs'))), WFMatchTextCaseSensitive: false, UUID: rsU });
  // dictation runs in one place below (it has a branch per language): DoDictate asks for it
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'DoDictate' });
  const gLong = ifStart(out(rsU, 'Matches'), HAS_VALUE);
  mixedListen(variable('RecSecs'));
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'RecSecs' });
  ifElse(gLong);
  const gGq = ifStart(text(variable('Listen')), IS, 'mix');
  mixedListen('15');
  ifElse(gGq);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'DoDictate' });
  ifEnd(gGq);
  ifEnd(gLong);
  const gDd = ifStart(text(variable('DoDictate')), IS, 'yes');
  dictate();
  ifEnd(gDd);
  const ddU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(variable('Heard')), WFReplaceTextFind: '(?s)^\\s*(.{4,}?)[\\s.,!?]*\\1[\\s.,!?]*$', WFReplaceTextReplace: '$1', WFReplaceTextRegularExpression: true, UUID: ddU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(ddU, 'Updated Text')), WFVariableName: 'Heard' });
  DICTATED = variable('Heard');
  g = ifStart(DICTATED, NO_VALUE); act('is.workflow.actions.exit', {}); ifEnd(g);
  // noise: nothing with 2+ letters, or a known Whisper silence phrase -> end quietly
  const nzU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^(?!.*(untertitel|amara\\.org|subtitles by|www\\.)).*\\p{L}{2}', text: tok(DICTATED), WFMatchTextCaseSensitive: false, UUID: nzU });
  g = ifStart(out(nzU, 'Matches'), NO_VALUE); act('is.workflow.actions.exit', {}); ifEnd(g);
  // instant stop: a bare stop word ends Jarvis without asking the model
  const qsU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^\\W*((ok|okay|alright|gut|ja|vale|bueno)\\W+)?(stop|stopp|cancel|quit|exit|end|abort|never ?mind|that\'?s all|thanks|thank you|bye|abbrechen|beenden|ende|aufhören|halt|danke|tschüss|fertig|das war\'?s|para|basta|cancelar|cancela|gracias|adiós|adios|listo|ya está)\\W*$', text: tok(DICTATED), WFMatchTextCaseSensitive: false, UUID: qsU });
  g = ifStart(out(qsU, 'Matches'), HAS_VALUE); speak('Bye.', 'en-US', 'com.apple.siri.natural.simone'); act('is.workflow.actions.exit', {}); ifEnd(g);
}

// the time of this turn, not of the start: a long conversation would otherwise work out "at 11 PM" from an old time
const tnU = U(); act('is.workflow.actions.date', { UUID: tnU });
const tfU = U(); act('is.workflow.actions.format.date', { ...TODAY_FORMAT, UUID: tfU, WFDate: tok(out(tnU, 'Date')) });
const TURN_TIME = out(tfU, 'Formatted Date');
const vars = { Languages: variable('Languages'), MainLang: variable('MainLang'), Apps: variable('Apps'), Machines: variable('Machines'), Today: TURN_TIME, Days: DAYS, Events: EVENTS, Reminders: REMINDERS, Lists: LISTS, WeatherNow: WEATHER_NOW, Forecast: FORECAST, History: variable('History'), Dictated: DICTATED };
// Small trimmed pieces of the context for Locally AI (Gemma 4 E2B on the phone): the full lite prompt
// plus 60 reminders, 7 forecast days and 2500 chars of history can exceed its message limit ("your message is too long").
const clipText = (t, pattern) => {
  const u = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: pattern, text: tok(t), WFMatchTextCaseSensitive: false, UUID: u });
  const c = U(); act('is.workflow.actions.text.combine', { text: attach(out(u, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: c });
  return text(out(c, 'Combined Text'));
};
const clipHead = (t, n) => clipText(t, '^[\\s\\S]{0,' + n + '}');
const clipTail = (t, n) => clipText(t, '[\\s\\S]{0,' + n + '}$');
const clipLines = (t, n) => clipText(t, '^[^\\n]*(?:\\n[^\\n]*){0,' + (n - 1) + '}');
const localVars = Object.assign({}, vars, {
  Days: clipLines(DAYS, 4),
  Events: clipHead(EVENTS, 500),
  Reminders: clipHead(REMINDERS, 900),
  Lists: clipHead(LISTS, 300),
  Forecast: clipLines(FORECAST, 3),
  History: clipTail(variable('History'), 700),
});
// fill the [Name] placeholders (plain text replace, so $ and \\ in the values stay as they are).
// Dictated and History come last, so words you said can't be mistaken for a placeholder.
const fillPrompt = (tplVar, vals = vars) => {
  let cur = text(variable(tplVar));
  for (const name of PROMPT_VARS) {
    const u = U(); act('is.workflow.actions.text.replace', { WFInput: tok(cur), WFReplaceTextFind: '[' + name + ']', WFReplaceTextReplace: tok(vals[name]), WFReplaceTextRegularExpression: false, WFReplaceTextCaseSensitive: true, UUID: u });
    cur = out(u, 'Updated Text');
  }
  return cur;
};

// any OpenAI-compatible chat API (Groq, Ollama, LM Studio, OpenRouter...): the prompt goes in a JSON body written as text,
// so backslashes, quotes, line breaks and control characters are escaped first
// Groq's model: answers commands (short prompt) and, being a vision model, looks at screenshots and photos for "read"
const GROQ_MODEL = 'qwen/qwen3.8-27b';
// the model Locally AI runs (download it in the Locally AI app first): Gemma 4 E2B, 4-bit. It follows the JSON
// instructions far better than the 2-bit Ternary Bonsai 8B used before, which chatted instead of picking an action.
const LOCALLY_MODEL = { title: { key: 'Gemma 4 (E2B)' }, identifier: 'mlx-community/gemma-4-e2b-it-4bit' };
const jsonEsc = (t) => {
  let cur = t;
  for (const [find, repl] of [['\\\\', '\\\\\\\\'], ['"', '\\\\"'], ['\\r?\\n', '\\\\n'], ['[\\x00-\\x1F]', ' ']]) {
    const u = U(); act('is.workflow.actions.text.replace', { WFInput: tok(cur), WFReplaceTextFind: find, WFReplaceTextReplace: repl, WFReplaceTextRegularExpression: true, UUID: u });
    cur = out(u, 'Updated Text');
  }
  return cur;
};

// OpenCode v2 server API. Each turn creates a tool-denied session, posts the prompt, waits for
// completion, and pulls the last assistant text part from /message.
const OC_TEXT_PART_RE = '(?s)\\{\\s*"type"\\s*:\\s*"text"\\s*,\\s*"text"\\s*:\\s*"(?:\\\\.|[^"\\\\])*"\\s*\\}';
const openCodeAsk = (prompt, opts = {}, model) => {
  const credT = text('opencode:', variable('OcPass'));
  const authU = U();
  act('is.workflow.actions.base64encode', { WFInput: attach(credT), WFEncodeMode: 'Encode', WFBase64LineBreakMode: 'None', UUID: authU });
  const authT = text('Basic ', out(authU, 'Base64 Encoded'));
  const headers = dictField([
    ['Content-Type', tok('application/json')],
    ['Authorization', tok(authT)],
  ]);

  let imageUri = null;
  if (opts.image) {
    const imgU = U();
    act('is.workflow.actions.base64encode', { WFInput: attach(opts.image), WFEncodeMode: 'Encode', WFBase64LineBreakMode: 'None', UUID: imgU });
    imageUri = text('data:image/jpeg;base64,', out(imgU, 'Base64 Encoded'));
  }

  const bodyParts = ['{"text":"', jsonEsc(prompt), '"'];
  if (imageUri) bodyParts.push(',"files":[{"uri":"', imageUri, '","name":"jarvis-camera.jpg"}]');
  bodyParts.push('}');
  const promptBody = text(...bodyParts);

  const createBody = model
    ? text('{"title":"Jarvis","permissions":[{"action":"*","resource":"*","effect":"deny"}],"model":{"providerID":"', model.provider, '","id":"', model.id, '"}}')
    : text('{"title":"Jarvis","permissions":[{"action":"*","resource":"*","effect":"deny"}]}');
  const createU = U();
  act('is.workflow.actions.downloadurl', {
    WFURL: tok(text(variable('OcBase'), '/api/session')),
    WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(createBody),
    WFHTTPHeaders: headers, ShowWhenRun: false, UUID: createU,
  });
  const createDataU = U();
  act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(createU, 'Contents of URL')), WFDictionaryKey: 'data', WFGetDictionaryValueType: 'Value', UUID: createDataU });
  const sidU = U();
  act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(createDataU, 'Dictionary Value')), WFDictionaryKey: 'id', WFGetDictionaryValueType: 'Value', UUID: sidU });
  const sid = out(sidU, 'Dictionary Value');

  const sendU = U();
  act('is.workflow.actions.downloadurl', {
    WFURL: tok(text(variable('OcBase'), '/api/session/', sid, '/prompt')),
    WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(promptBody),
    WFHTTPHeaders: headers, ShowWhenRun: false, UUID: sendU,
  });

  const waitU = U();
  act('is.workflow.actions.downloadurl', {
    WFURL: tok(text(variable('OcBase'), '/api/experimental/session/', sid, '/wait')),
    WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(text('{}')),
    WFHTTPHeaders: headers, ShowWhenRun: false, UUID: waitU,
  });

  const messagesU = U();
  act('is.workflow.actions.downloadurl', {
    WFURL: tok(text(variable('OcBase'), '/api/session/', sid, '/message')),
    WFHTTPMethod: 'GET', WFHTTPHeaders: headers, ShowWhenRun: false, UUID: messagesU,
  });

  // A failed turn (for example OpenCode Go out of usage) has an assistant error and no text
  // part. Leave OcReply empty in that case so the caller moves on to the next brain instead
  // of asking Shortcuts for the last item of an empty match list, which stops the shortcut.
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'OcReply' });
  const partU = U();
  act('is.workflow.actions.text.match', {
    WFMatchTextPattern: OC_TEXT_PART_RE, text: tok(out(messagesU, 'Contents of URL')),
    WFMatchTextCaseSensitive: false, UUID: partU,
  });
  const gPart = ifStart(out(partU, 'Matches'), HAS_VALUE);
  const lastPartU = U();
  act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(partU, 'Matches')), WFItemSpecifier: 'Last Item', UUID: lastPartU });
  const partDictU = U();
  act('is.workflow.actions.detect.dictionary', { WFInput: attach(out(lastPartU, 'Item from List')), UUID: partDictU });
  const partTextU = U();
  act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(partDictU, 'Dictionary')), WFDictionaryKey: 'text', WFGetDictionaryValueType: 'Value', UUID: partTextU });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(partTextU, 'Dictionary Value')), WFVariableName: 'OcReply' });
  ifEnd(gPart);
  return variable('OcReply');
};

// Try OpenCode's default model, then the configured fallback model (jarvis-opencode.txt "fallback:" line,
// default google/gemini-3.1-flash-lite) when the default model returns nothing (quota, outage...).
const openCodeTry = (prompt, opts = {}) => {
  act('is.workflow.actions.setvariable', { WFInput: attach(text('OpenCode')), WFVariableName: 'OcBy' });
  const primary = openCodeAsk(prompt, opts);
  const needFbU = U();
  act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(primary)), WFMatchTextCaseSensitive: false, UUID: needFbU });
  const gNeedFb = ifStart(out(needFbU, 'Matches'), NO_VALUE);
  const gHasFb = ifStart(variable('OcFbProv'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('OpenCode (', variable('OcFallback'), ')')), WFVariableName: 'OcBy' });
  openCodeAsk(prompt, opts, { provider: variable('OcFbProv'), id: variable('OcFbModel') });
  ifEnd(gHasFb);
  ifEnd(gNeedFb);
  return variable('OcReply');
};

// Free-form secondary AI call (used by read, inbox and look): tries OpenCode first (skipping it
// for DOWN_MIN minutes if it recently failed to return), then Locally AI on the phone as fallback.
const askPlainText = (prompt, opts = {}) => {
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SubReply' });
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SubBy' });
  const gOc = ifStart(variable('OcBase'), HAS_VALUE);
  downCheck('opencode-ai');
  const gOcDown = ifStart(text(variable('IsDown')), IS, 'yes');
  ifElse(gOcDown);
  markTrying('opencode-ai');
  const ocOut = openCodeTry(prompt, opts);
  const chkOcU = U();
  act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(ocOut)), WFMatchTextCaseSensitive: false, UUID: chkOcU });
  const gHasOc = ifStart(out(chkOcU, 'Matches'), HAS_VALUE);
  markAnswered('opencode-ai');
  act('is.workflow.actions.setvariable', { WFInput: attach(text(ocOut)), WFVariableName: 'SubReply' });
  act('is.workflow.actions.setvariable', { WFInput: attach(variable('OcBy')), WFVariableName: 'SubBy' });
  ifEnd(gHasOc);
  ifEnd(gOcDown);
  ifEnd(gOc);

  const chkNeedU = U();
  act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(variable('SubReply')), WFMatchTextCaseSensitive: false, UUID: chkNeedU });
  const gNeedLoc = ifStart(out(chkNeedU, 'Matches'), NO_VALUE);
  const gLo = ifStart(text(variable('Apps')), CONTAINS, 'Locally');
  const locU = U();
  act('app.locallyai.Locally.AskLocallyIntent', Object.assign({
    ShowWhenRun: false,
    AppIntentDescriptor: { TeamIdentifier: 'D65G88RHWN', BundleIdentifier: 'app.locallyai.Locally', Name: 'Locally', AppIntentIdentifier: 'AskLocallyIntent' },
    model: LOCALLY_MODEL,
    systemPrompt: '',
    UUID: locU,
    prompt: tok(prompt),
  }, opts.image ? { attachment: attach(opts.image) } : {}));
  act('is.workflow.actions.setvariable', { WFInput: attach(out(locU, 'Ask Locally AI')), WFVariableName: 'SubReply' });
  act('is.workflow.actions.setvariable', { WFInput: attach(text('Locally AI')), WFVariableName: 'SubBy' });
  ifEnd(gLo);
  ifEnd(gNeedLoc);

  return variable('SubReply');
};
if (TEST) {
  act('is.workflow.actions.setvariable', { WFInput: attach(DICTATED), WFVariableName: 'Reply' });
} else {
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Reply' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Brain' });
// "setup" on its own opens setup without asking an AI: dictation writes it as "Set up", and a small model
// doesn't always know what to do with that
const suU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^\\W*((jarvis|hey jarvis)\\W+)?(set ?up|setup jarvis|einrichten|einstellungen|configurar|configuración)\\W*$', text: tok(text(DICTATED)), WFMatchTextCaseSensitive: false, UUID: suU });
const gSu = ifStart(out(suU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('{"action":"setup","say":"","lang":"en"}')), WFVariableName: 'Reply' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('Jarvis (setup)')), WFVariableName: 'Brain' });
ifEnd(gSu);
// same for switching to mixed listening ("mixed", "Denglish", "Spanglish")
const mxU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^\\W*((jarvis|hey jarvis)\\W+)?(mixed|mix|mixed mode|denglish|danish|dänisch|dinglish|spanglish|gemischt)\\W*$', text: tok(text(DICTATED)), WFMatchTextCaseSensitive: false, UUID: mxU });
const gMxQ = ifStart(out(mxU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('{"action":"listen","mode":"mix","say":"Mixed listening is on.","lang":"en"}')), WFVariableName: 'Reply' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('Jarvis (listen)')), WFVariableName: 'Brain' });
ifEnd(gMxQ);
const promptT = fillPrompt('PromptTpl');
// the short prompt (src/prompt.lite.txt) for small or rate-limited models: Groq's free tier, a PC model with "prompt: lite"
const promptLiteT = fillPrompt('LiteTpl');
// Locally AI gets its own shorter template and trimmed context so the on-phone model never refuses a too-long message
const promptLocallyT = fillPrompt('LocallyTpl', localVars);
// debug mode: save the exact prompts the AIs get (with the date, weather, calendar...) to jarvis-prompt.txt in the
// Shortcuts folder, since Locally AI and the other apps don't show what Jarvis sent them
const gDbgP = ifStart(text(variable('Debug')), IS, 'on');
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text('=== Locally AI prompt (trimmed) ===\n', promptLocallyT, '\n\n=== short prompt (Groq, PC) ===\n', promptLiteT, '\n\n=== full prompt (OpenCode) ===\n', promptT)), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-prompt.txt' });
ifEnd(gDbgP);

// keep only the JSON object when the AI adds a line before or after it (plain-text replies stay as they are)
const keepJson = () => {
  const kjU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?s)\\{.*\\}', text: tok(text(variable('Reply'))), WFMatchTextCaseSensitive: false, UUID: kjU });
  const gKj = ifStart(out(kjU, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(out(kjU, 'Matches'))), WFVariableName: 'Reply' });
  ifEnd(gKj);
};

const askOpenCode = () => {
  const gOc = ifStart(variable('OcBase'), HAS_VALUE);
  // skip OpenCode for DOWN_MIN minutes if the last attempt failed to return, so Locally AI takes over immediately
  downCheck('opencode-ai');
  const gOcDown = ifStart(text(variable('IsDown')), IS, 'yes');
  ifElse(gOcDown);
  markTrying('opencode-ai');
  if (!TEST) appendFile('jarvis-log.txt', text('OpenCode: asking at ', TURN_TIME, '\n'));
  const ocAns = openCodeTry(promptT);
  // A failed/quota-limited turn returns no text: keep the down marker (so the next turn
  // skips OpenCode for DOWN_MIN minutes) and leave Reply empty for the fallback brains.
  const chkAnsU = U();
  act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(ocAns)), WFMatchTextCaseSensitive: false, UUID: chkAnsU });
  const gAns = ifStart(out(chkAnsU, 'Matches'), HAS_VALUE);
  markAnswered('opencode-ai');
  act('is.workflow.actions.setvariable', { WFInput: attach(text(ocAns)), WFVariableName: 'Reply' });
  keepJson();
  act('is.workflow.actions.setvariable', { WFInput: attach(variable('OcBy')), WFVariableName: 'Brain' });
  ifEnd(gAns);
  ifEnd(gOcDown);
  ifEnd(gOc);
};
const askLocally = () => {
  const gLo = ifStart(text(variable('Apps')), CONTAINS, 'Locally');
  const locU = U();
  act('app.locallyai.Locally.AskLocallyIntent', {
    ShowWhenRun: false,
    AppIntentDescriptor: { TeamIdentifier: 'D65G88RHWN', BundleIdentifier: 'app.locallyai.Locally', Name: 'Locally', AppIntentIdentifier: 'AskLocallyIntent' },
    model: LOCALLY_MODEL,
    systemPrompt: '',
    UUID: locU,
    prompt: tok(promptLocallyT),
  });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(locU, 'Ask Locally AI')), WFVariableName: 'Reply' });
  keepJson();
  act('is.workflow.actions.setvariable', { WFInput: attach(text('Locally AI')), WFVariableName: 'Brain' });
  ifEnd(gLo);
};
const askAPI = (brain, urlT, modelT, keyT, prompt) => {
  const body = text('{"model":"', modelT, '","messages":[{"role":"user","content":"', jsonEsc(prompt), '"}],"temperature":0,"stream":false,"response_format":{"type":"json_object"}}');
  const rU = U(); act('is.workflow.actions.downloadurl', {
    WFURL: tok(urlT), WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(body),
    WFHTTPHeaders: dictField([['Content-Type', tok('application/json')], ['Authorization', tok(text('Bearer ', keyT))]]),
    ShowWhenRun: false, UUID: rU });
  const chU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(rU, 'Contents of URL')), WFDictionaryKey: 'choices', WFGetDictionaryValueType: 'Value', UUID: chU });
  const c1U = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(chU, 'Dictionary Value')), WFItemSpecifier: 'First Item', UUID: c1U });
  const msU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(c1U, 'Item from List')), WFDictionaryKey: 'message', WFGetDictionaryValueType: 'Value', UUID: msU });
  const ctU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(msU, 'Dictionary Value')), WFDictionaryKey: 'content', WFGetDictionaryValueType: 'Value', UUID: ctU });
  // keep only the JSON object (some models wrap it in thinking or code fences)
  const jU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?s)\\{.*\\}', text: tok(text(out(ctU, 'Dictionary Value'))), WFMatchTextCaseSensitive: false, UUID: jU });
  const gJ = ifStart(out(jU, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(out(jU, 'Matches'))), WFVariableName: 'Reply' });
  act('is.workflow.actions.setvariable', { WFInput: attach(text(brain)), WFVariableName: 'Brain' });
  ifEnd(gJ);
};
const askGroq = () => {
  const gG = ifStart(text(variable('Apps')), CONTAINS, 'Groq');
  const gK = ifStart(variable('GroqKey'), HAS_VALUE);
  askAPI('Groq (' + GROQ_MODEL + ')', text('https://api.groq.com/openai/v1/chat/completions'), text(GROQ_MODEL), variable('GroqKey'), promptLiteT);
  ifEnd(gK);
  ifEnd(gG);
};
const askPC = () => {
  const gU = ifStart(variable('PcUrl'), HAS_VALUE);
  // a PC that didn't answer in the last minutes is skipped: the next AI answers instead
  downCheck('pc-ai');
  const gPcUp = ifStart(text(variable('IsDown')), IS, 'yes');
  ifElse(gPcUp);
  markTrying('pc-ai');
  // the short prompt by default (gemma4:26b: 51/52 with it, 48/52 with the full one); "prompt: full" in jarvis-pc.txt for the full prompt
  const gLite = ifStart(text(variable('PcPrompt')), IS, 'full');
  askAPI('PC', variable('PcUrl'), variable('PcModel'), variable('PcKey'), promptT);
  ifElse(gLite);
  askAPI('PC', variable('PcUrl'), variable('PcModel'), variable('PcKey'), promptLiteT);
  ifEnd(gLite);
  markAnswered('pc-ai');
  ifEnd(gPcUp);
  ifEnd(gU);
};
// Try the main AI (jarvis-ai.txt: opencode, locally, pc or groq), then OpenCode -> Locally AI as fallback,
// until one returns usable JSON. A failed answer moves on silently; if OpenCode didn't answer last time,
// downCheck skips it for DOWN_MIN minutes so Locally AI answers right away.
const tailU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text('\nopencode\nlocally')), WFReplaceTextFind: tok('\\n', variable('AI'), '(?=\\n|$)'), WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: tailU });
const orderU = U(); act('is.workflow.actions.text.split', { text: tok(text(variable('AI'), out(tailU, 'Updated Text'))), WFTextSeparator: 'New Lines', UUID: orderU });
const brainG = eachStart(out(orderU, 'Split Text'));
// A text match is safe on an empty Reply; parse only once a JSON reply with an action is present.
const okU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '"action"\\s*:\\s*"', text: tok(variable('Reply')), WFMatchTextCaseSensitive: false, UUID: okU });
const gNeed = ifStart(out(okU, 'Matches'), NO_VALUE);
const BR = () => text(variable('Repeat Item 2'));
let gb = ifStart(BR(), IS, 'opencode'); askOpenCode(); ifEnd(gb);
gb = ifStart(BR(), IS, 'groq'); askGroq(); ifEnd(gb);
gb = ifStart(BR(), IS, 'pc'); askPC(); ifEnd(gb);
gb = ifStart(BR(), IS, 'locally'); askLocally(); ifEnd(gb);
ifEnd(gNeed);
eachEnd(brainG);
}
const dictU = U(); act('is.workflow.actions.detect.dictionary', { WFInput: attach(variable('Reply')), UUID: dictU });
const D = k => out(dictU, 'Dictionary', key(k));
const ACTION = text(D('action'));
const SAY = text(D('say'));
// what Jarvis said this turn, for the history: say, or what the phone itself answered (battery, location, a computer's reply...)
act('is.workflow.actions.setvariable', { WFInput: attach(SAY), WFVariableName: 'Said' });
// history: add this turn (what I said and what Jarvis said or did), keep the last part, save it.
// Also run before actions that leave Jarvis (open a link or app), so the next conversation knows about them.
const recordHistory = () => {
  // which AI answered goes into the history only in debug mode (it showed up in the prompt with debug off)
  const gHd = ifStart(text(variable('Debug')), IS, 'on');
  act('is.workflow.actions.setvariable', { WFInput: attach(text(' (answered by ', variable('Brain'), ')')), WFVariableName: 'HistWho' });
  ifElse(gHd);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'HistWho' });
  ifEnd(gHd);
  const histT = text('Me: ', DICTATED, '\nJarvis', variable('HistWho'), ': ', variable('Said'));
  act('is.workflow.actions.appendvariable', { WFInput: attach(histT), WFVariableName: 'History', UUID: U() });
  // keep the last ~2500 characters, starting at a line (not mid-word); if one entry is longer, just the last 2500 characters
  const hfull = text(variable('History'));
  const hmU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?m)^[^\\n][\\s\\S]{0,2499}\\z', text: tok(hfull), WFMatchTextCaseSensitive: false, UUID: hmU });
  const hcU = U(); act('is.workflow.actions.text.combine', { text: attach(out(hmU, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: hcU });
  const hkU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(out(hcU, 'Combined Text')), WFMatchTextCaseSensitive: false, UUID: hkU });
  const gHk = ifStart(out(hkU, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(out(hcU, 'Combined Text')), WFVariableName: 'History' });
  ifElse(gHk);
  const hm2U = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '[\\s\\S]{0,2500}$', text: tok(hfull), WFMatchTextCaseSensitive: false, UUID: hm2U });
  const hc2U = U(); act('is.workflow.actions.text.combine', { text: attach(out(hm2U, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: hc2U });
  act('is.workflow.actions.setvariable', { WFInput: attach(out(hc2U, 'Combined Text')), WFVariableName: 'History' });
  ifEnd(gHk);
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('History'))), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-history.txt' });
};
const LANG = text(D('lang'));
// navigation leaves Jarvis for a maps app: save the turn first, or the next conversation doesn't know about it
const recordLeaving = what => {
  act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' (', what, ')')), WFVariableName: 'Said' });
  recordHistory();
};
// one log line per step: Shortcuts stops without an error when iOS refuses to open an app or link (locked phone, CarPlay),
// so the last line in jarvis-log.txt shows which step it was
const logLine = (...t) => { if (!TEST) appendFile('jarvis-log.txt', text(...t, '\n')); };
const logStep = (...t) => logLine('Maps: ', ...t);

// log every turn to jarvis-log.txt (Shortcuts folder) so problems talking to Jarvis can be reviewed later
if (!TEST) appendFile('jarvis-log.txt', text('=== ', TURN_TIME, ' | listen ', variable('Listen'), ' | voice ', variable('Voice'), ' | ai ', variable('AI'), ' | answered ', variable('Brain'), '\nHeard: ', DICTATED, '\nReply: ', variable('Reply'), '\n'));

// a plain-text (non-JSON) reply from the local model: just read it out
g = ifStart(D('action'), NO_VALUE);
const replyChkU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(variable('Reply')), WFMatchTextCaseSensitive: false, UUID: replyChkU });
const gEmpty = ifStart(out(replyChkU, 'Matches'), HAS_VALUE);
speak(variable('Reply'), 'en-US', 'com.apple.siri.natural.simone');
ifElse(gEmpty);
speak("Sorry, I can't reach an assistant right now. Check your connection, or install Locally AI for offline use.", 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gEmpty);
ifEnd(g);

// setup: re-pick installed apps
g = ifStart(ACTION, IS, 'setup');
setupApps(); setupLanguages(); loadLanguages();
// start listening in the (new) main language
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('MainLang'))), WFVariableName: 'Listen' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('MainLang'))), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-lang.txt' });
// Groq or Jarvis Transcribe ticked: listen mixed from now on (Apple dictation hears one language only)
for (const app of ['Groq', 'Jarvis Transcribe']) {
  const gMixSet = ifStart(text(variable('Apps')), CONTAINS, app);
  act('is.workflow.actions.setvariable', { WFInput: attach(text('mix')), WFVariableName: 'Listen' });
  act('is.workflow.actions.documentpicker.save', { WFInput: attach(text('mix')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-lang.txt' });
  ifEnd(gMixSet);
}
speak('Saved.', 'en-US', 'com.apple.siri.natural.simone');
ifEnd(g);

// speak reply first, in the right voice. A fixed Voice setting reads all of say;
// otherwise "parts" (mixed languages, e.g. English explanation + German example) are read piece by piece in their own voices
const vfU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^(' + LANG_CODES.join('|') + ')$', text: tok(text(variable('Voice'))), WFMatchTextCaseSensitive: false, UUID: vfU });
act('is.workflow.actions.setvariable', { WFInput: attach(LANG), WFVariableName: 'SpeakLang' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'UseParts' });
g = ifStart(out(vfU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('Voice'))), WFVariableName: 'SpeakLang' });
ifElse(g);
const gHp = ifStart(D('parts'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'UseParts' });
ifEnd(gHp);
ifEnd(g);
// message and sharelocation ask with the phone's own read-back below (askToSend), so the AI's version isn't read as well
const afU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^(message|sharelocation)\\|\\s*\\S', text: tok(text(ACTION, '|', D('to'))), WFMatchTextCaseSensitive: false, UUID: afU });
const gAf = ifStart(out(afU, 'Matches'), NO_VALUE);
const gPt = ifStart(text(variable('UseParts')), IS, 'yes');
const pg = eachStart(D('parts'));
const ptU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(variable('Repeat Item 2')), WFDictionaryKey: 'text', WFGetDictionaryValueType: 'Value', UUID: ptU });
const plU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(variable('Repeat Item 2')), WFDictionaryKey: 'lang', WFGetDictionaryValueType: 'Value', UUID: plU });
speakLang(text(out(ptU, 'Dictionary Value')), text(out(plU, 'Dictionary Value')));
eachEnd(pg);
ifElse(gPt);
speakAs(SAY);
ifEnd(gPt);
ifEnd(gAf);
// debug mode ("debug on"): name the AI that answered
if (!TEST) {
  const gDbg = ifStart(text(variable('Debug')), IS, 'on');
  // not on the "debug off" reply itself (the switch happens after this)
  const gDbA = ifStart(ACTION, IS, 'debug');
  ifElse(gDbA);
  const gBr = ifStart(variable('Brain'), HAS_VALUE);
  speak(text('Answered by ', variable('Brain'), '.'), 'en-US', 'com.apple.siri.natural.simone');
  ifEnd(gBr);
  ifEnd(gDbA);
  ifEnd(gDbg);
}
const gMx = ifStart(text(variable('Listen')), IS, 'mix');
ifElse(gMx);
const gLc = ifStart(D('lang'), HAS_VALUE);
const gLd = ifStart(text(variable('Listen')), IS, tok(LANG));
ifElse(gLd);
act('is.workflow.actions.setvariable', { WFInput: attach(LANG), WFVariableName: 'Listen' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(LANG), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-lang.txt' });
ifEnd(gLd);
ifEnd(gLc);
ifEnd(gMx);

// editevent: move an existing event (searched among the next 7 days' events loaded above)
g = ifStart(ACTION, IS, 'editevent');
act('is.workflow.actions.setvariable', { WFInput: attach(out(evU, 'Calendar Events')), WFVariableName: 'EvList' });
const geU = U(); act('is.workflow.actions.filter.calendarevents', { UUID: geU, WFContentItemInputParameter: attach(variable('EvList')), WFContentItemLimitEnabled: true, WFContentItemLimitNumber: 1,
  WFContentItemFilter: { Value: { WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false, WFActionParameterFilterTemplates: [
    { Operator: 99, Values: { String: tok(D('title')) }, Removable: true, Property: 'Title' } ] }, WFSerializationType: 'WFContentPredicateTableTemplate' } });
const EV = out(geU, 'Calendar Events');
const gEv = ifStart(EV, HAS_VALUE);
const nS = getDates(text(D('start')));
const nE = getDates(text(D('end')));
const e1 = U(); act('is.workflow.actions.setters.calendarevents', { WFInput: attach(EV), WFContentItemPropertyName: 'Start Date', WFCalendarEventContentItemStartDate: tok(nS), UUID: e1 });
act('is.workflow.actions.setters.calendarevents', { WFInput: attach(out(e1, 'Updated Event')), WFContentItemPropertyName: 'End Date', WFCalendarEventContentItemEndDate: tok(nE), UUID: U() });
ifElse(gEv);
speak(text("I couldn't find an event called ", D('title'), ' in the next 7 days.'), 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gEv);
ifEnd(g);

// event
g = ifStart(ACTION, IS, 'event');
const S = getDates(text(D('start')));
const E = getDates(text(D('end')));
act('is.workflow.actions.addnewevent', { WFCalendarItemTitle: tok(D('title')), WFCalendarItemStartDate: tok(S), WFCalendarItemEndDate: tok(E), UUID: U() });
ifEnd(g);

// reminder (default list)
g = ifStart(ACTION, IS, 'reminder');
const DUE = getDates(text(D('due')));
const RL = text(D('list'));
const gRL = ifStart(D('list'), HAS_VALUE);
const gRI = ifStart(D('items'), HAS_VALUE);
const rig = eachStart(D('items'));
act('is.workflow.actions.addnewreminder', { WFCalendarItemTitle: tok(variable('Repeat Item 2')), WFCalendarItemCalendar: tok(RL), UUID: U() });
eachEnd(rig);
ifElse(gRI);
act('is.workflow.actions.addnewreminder', { WFCalendarItemTitle: tok(D('title')), WFCalendarItemCalendar: tok(RL), UUID: U() });
ifEnd(gRI);
ifElse(gRL);
act('is.workflow.actions.addnewreminder', { WFCalendarItemTitle: tok(D('title')), WFAlertEnabled: 'Alert', WFAlertCustomTime: tok(DUE), UUID: U() });
ifEnd(gRL);
ifEnd(g);

// removereminder: delete or check off open reminders whose title matches one of "titles"
g = ifStart(ACTION, IS, 'removereminder');
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Removed' });
const rrU = U(); act('is.workflow.actions.filter.reminders', {
  WFContentItemLimitEnabled: true, WFContentItemLimitNumber: 500, UUID: rrU,
  WFContentItemFilter: { Value: { WFActionParameterFilterTemplates: [{ Operator: 4, Values: { Bool: false }, Removable: true, Property: 'Is Completed' }], WFActionParameterFilterPrefix: 1, WFContentPredicateBoundedDate: false }, WFSerializationType: 'WFContentPredicateTableTemplate' },
});
// one loop (no nesting): the reminder's title must appear as a whole line in the titles list
const rtjU = U(); act('is.workflow.actions.text.combine', { text: attach(D('titles')), WFTextSeparator: 'New Lines', UUID: rtjU });
const TL = text('\n', out(rtjU, 'Combined Text'), '\n');
const rrg = eachStart(out(rrU, 'Reminders'));
const gRm = ifStart(TL, CONTAINS, tok('\n', variable('Repeat Item 2', prop('Title')), '\n'));
const gCp = ifStart(text(D('mode')), IS, 'complete');
act('is.workflow.actions.setters.reminders', { WFReminderContentItemIsCompleted: true, WFInput: attach(variable('Repeat Item 2')), WFContentItemPropertyName: 'Is Completed', Mode: 'Set', UUID: U() });
ifElse(gCp);
act('is.workflow.actions.removereminders', { WFInputReminders: attach(variable('Repeat Item 2')) });
ifEnd(gCp);
act('is.workflow.actions.appendvariable', { WFInput: attach(text(variable('Repeat Item 2', prop('Title')))), WFVariableName: 'Removed', UUID: U() });
ifEnd(gRm);
eachEnd(rrg);
const rmChk = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(variable('Removed'))), WFMatchTextCaseSensitive: false, UUID: rmChk });
const gRmN = ifStart(out(rmChk, 'Matches'), NO_VALUE);
speakAs(text("I couldn't find a reminder called ", D('titles'), '.'));
ifEnd(gRmN);
ifEnd(g);

// note
g = ifStart(ACTION, IS, 'note');
act('com.apple.mobilenotes.SharingExtension', { WFCreateNoteInput: tok(D('body')), ShowWhenRun: false, UUID: U() });
ifEnd(g);

// people: look the person up on the phone (name OR nickname contains "to"), then message / call / FaceTime / WhatsApp
// clean the name: drop leading/trailing spaces and punctuation, squeeze inner spaces ("  Alex. " -> "Alex")
const toTrimU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(D('to')), WFReplaceTextFind: '^[\\s\\p{P}]+|[\\s\\p{P}]+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: toTrimU });
const toSqU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(toTrimU, 'Updated Text')), WFReplaceTextFind: '\\s+', WFReplaceTextReplace: ' ', WFReplaceTextRegularExpression: true, UUID: toSqU });
const TO = out(toSqU, 'Updated Text');
g = ifStart(D('to'), HAS_VALUE);
// Cands: every contact whose name, nickname or company contains "to". Person ends up as one of them, or empty (never
// text), so Send Message always gets a contact.
const setPerson = v => act('is.workflow.actions.setvariable', { WFInput: attach(v), WFVariableName: 'Person' });
const candU = U(); act('is.workflow.actions.filter.contacts', {
  UUID: candU,
  WFContentItemFilter: { Value: { WFActionParameterFilterPrefix: 0, WFContentPredicateBoundedDate: false,   // 0 = any of these
    WFActionParameterFilterTemplates: ['Name', 'Nickname', 'Company'].map(field => ({ Operator: 99, Values: { String: tok(TO) }, Removable: true, Property: field })),
  }, WFSerializationType: 'WFContentPredicateTableTemplate' },
});
act('is.workflow.actions.setvariable', { WFInput: attach(out(candU, 'Contacts')), WFVariableName: 'Cands' });
setPerson(out(candU, 'Contacts'));   // if it's empty and stays so: nobody found
// name, nickname and company of the contact in the loop, one per line
const contactLines = () => text(variable('Repeat Item 2', prop('Name')), '\n', variable('Repeat Item 2', prop('Nickname')), '\n', variable('Repeat Item 2', prop('Company')));
// last resort: compare every contact here (slower)
const gScan = ifStart(out(candU, 'Contacts'), NO_VALUE);
const allU = U(); act('is.workflow.actions.filter.contacts', { UUID: allU });
const gEach = eachStart(out(allU, 'Contacts'));
const gHit = ifStart(contactLines(), CONTAINS, tok(TO));
act('is.workflow.actions.appendvariable', { WFInput: attach(variable('Repeat Item 2')), WFVariableName: 'Cands' });
ifEnd(gHit);
eachEnd(gEach);
ifEnd(gScan);
// "Al" is also inside "Alex", so don't just take the first one. Best match: the whole name, nickname or company is "to";
// next best: "to" is a whole word in it. Exactly one best match is taken, anything else is my choice from a list.
// (one x per match, because Shortcuts can't reset a list variable to empty)
const TIERS = [
  ['Full', text('(?im)^[ \\t]*\\Q', TO, '\\E[ \\t]*$')],
  ['Word', text('(?i)(?<![\\p{L}\\p{N}])\\Q', TO, '\\E(?![\\p{L}\\p{N}])')],
];
for (const [tier] of TIERS) act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: tier + 'Hits' });
const gCand = eachStart(variable('Cands'));
const candLines = contactLines();
for (const [tier, re] of TIERS) {
  const u = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok(re), text: tok(candLines), WFMatchTextCaseSensitive: false, UUID: u });
  const gT = ifStart(out(u, 'Matches'), HAS_VALUE);
  act('is.workflow.actions.setvariable', { WFInput: attach(text(variable(tier + 'Hits'), 'x')), WFVariableName: tier + 'Hits' });
  act('is.workflow.actions.setvariable', { WFInput: attach(variable('Repeat Item 2')), WFVariableName: tier + 'Person' });
  ifEnd(gT);
}
eachEnd(gCand);
const gAny = ifStart(variable('Cands'), HAS_VALUE);
const hits = text(variable('FullHits'), '|', variable('WordHits'));   // "x|xx": one whole name, two whole words
const pickBy = pattern => { const u = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: pattern, text: tok(hits), WFMatchTextCaseSensitive: false, UUID: u }); return out(u, 'Matches'); };
const gFull = ifStart(pickBy('^x\\|'), HAS_VALUE);
setPerson(variable('FullPerson'));
ifElse(gFull);
const gWord = ifStart(pickBy('^\\|x$'), HAS_VALUE);
setPerson(variable('WordPerson'));
ifElse(gWord);
speak('Which one do you mean?', 'en-US', 'com.apple.siri.natural.simone');
// cancelling the list stops the shortcut, so nobody is contacted
const whoU = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(variable('Cands')), WFChooseFromListActionPrompt: tok(text('Which "', TO, '"?')), UUID: whoU });
setPerson(out(whoU, 'Chosen Item'));
ifEnd(gWord);
ifEnd(gFull);
ifEnd(gAny);
const FOUND = variable('Person');
const WHO = text(variable('Person', prop('Name')));
const gNF = ifStart(FOUND, NO_VALUE);
act('is.workflow.actions.speaktext', { WFText: tok("I couldn't find a contact named ", TO), WFSpeakTextLanguage: 'en-US', WFSpeakTextVoice: 'com.apple.siri.natural.simone' });
ifElse(gNF);

// pick a phone number: prefer a mobile (German 015x/016x/017x), else the first
const allNums = text({ ...FOUND, Aggrandizements: prop('Phone Numbers') });
const splU = U(); act('is.workflow.actions.text.split', { text: tok(allNums), WFTextSeparator: 'New Lines', UUID: splU });
const firstU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(splU, 'Split Text')), WFItemSpecifier: 'First Item', UUID: firstU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(firstU, 'Item from List')), WFVariableName: 'Num' });
const mobU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?m)^[^0-9+\\n]*(\\+49|0049|0)[^0-9\\n]*1[5-7][^\\n]*$', text: tok(allNums), WFMatchTextCaseSensitive: false, UUID: mobU });
const gMob = ifStart(out(mobU, 'Matches'), HAS_VALUE);
const mfU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(mobU, 'Matches')), WFItemSpecifier: 'First Item', UUID: mfU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(mfU, 'Item from List')), WFVariableName: 'Num' });
ifEnd(gMob);
const telU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(variable('Num')), WFReplaceTextFind: '[^0-9+]', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: telU });
const NUM = out(telU, 'Updated Text');
const i1U = U(); act('is.workflow.actions.text.replace', { WFInput: tok(NUM), WFReplaceTextFind: '^(\\+|00)', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: i1U });
const i2U = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(i1U, 'Updated Text')), WFReplaceTextFind: '^0', WFReplaceTextReplace: '49', WFReplaceTextRegularExpression: true, UUID: i2U });
const INTL = out(i2U, 'Updated Text');   // e.g. 4917612345678

let gx = ifStart(ACTION, IS, 'message');
const yesMsg = askToSend('message', WHO, D('body'));
const gYes = ifStart(yesMsg, HAS_VALUE);
act('is.workflow.actions.sendmessage', {
  IntentAppDefinition: { BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', TeamIdentifier: '0000000000' },
  WFSendMessageActionRecipients: attach(FOUND),
  WFSendMessageContent: tok(D('body')),
  AppIntentDescriptor: { TeamIdentifier: '0000000000', BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', AppIntentIdentifier: 'SendMessageIntent' },
  ShowWhenRun: false,
});
speak('Sent.', 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.exit', {});
ifElse(gYes);
notSent();
ifEnd(gYes);
ifEnd(gx);

// voicemsg: record 30 seconds (or tap stop), play nothing back, ask (naming the contact found), send the recording as an iMessage attachment
gx = ifStart(ACTION, IS, 'voicemsg');
const vrU = U(); act('is.workflow.actions.recordaudio', { WFRecordingCompression: 'Normal', WFRecordingStart: 'Immediately', WFRecordingEnd: 'After Time', WFRecordingTimeInterval: { Value: { Unit: 'sec', Magnitude: '30' }, WFSerializationType: 'WFQuantityFieldValue' }, UUID: vrU });
const yesRec = askToSend('voicemsg', WHO);
const gVy = ifStart(yesRec, HAS_VALUE);
act('is.workflow.actions.sendmessage', {
  IntentAppDefinition: { BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', TeamIdentifier: '0000000000' },
  WFSendMessageActionRecipients: attach(FOUND),
  WFSendMessageContent: tok(out(vrU, 'Recorded Audio')),
  AppIntentDescriptor: { TeamIdentifier: '0000000000', BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', AppIntentIdentifier: 'SendMessageIntent' },
  ShowWhenRun: false,
});
speak('Sent.', 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.exit', {});
ifElse(gVy);
notSent();
ifEnd(gVy);
ifEnd(gx);

gx = ifStart(ACTION, IS, 'call');
act('com.apple.mobilephone.call', { IntentAppDefinition: {"TeamIdentifier":"0000000000","BundleIdentifier":"com.apple.InCallService","Name":"Phone","ExtensionBundleIdentifier":"com.apple.TelephonyUtilities.PhoneIntentHandler"}, WFCallContact: attach(NUM) });
act('is.workflow.actions.exit', {});
ifEnd(gx);

gx = ifStart(ACTION, IS, 'facetime');
act('com.apple.facetime.facetime', { IntentAppDefinition: {"TeamIdentifier":"0000000000","BundleIdentifier":"com.apple.InCallService","Name":"Phone","ExtensionBundleIdentifier":"com.apple.TelephonyUtilities.PhoneIntentHandler"}, WFFaceTimeContact: attach(NUM) });
act('is.workflow.actions.exit', {});
ifEnd(gx);

gx = ifStart(ACTION, IS, 'signal');
act('is.workflow.actions.openurl', { WFInput: tok('sgnl://signal.me/#p/+', INTL) });
act('is.workflow.actions.exit', {});
ifEnd(gx);

gx = ifStart(ACTION, IS, 'whatsapp');
// WhatsApp's own "Send Message" action fails from shortcuts, so open the chat with the text filled in; tap send
const waTxtU = U(); act('is.workflow.actions.urlencode', { WFInput: tok(D('body')), UUID: waTxtU });
act('is.workflow.actions.openurl', { WFInput: tok('whatsapp://send?phone=', INTL, '&text=', out(waTxtU, 'URL Encoded Text')) });
act('is.workflow.actions.exit', {});
ifEnd(gx);

gx = ifStart(ACTION, IS, 'sharelocation');
const slU = U(); act('is.workflow.actions.getcurrentlocation', { UUID: slU });
const SL = out(slU, 'Current Location');
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'Eta' });
const gEta = ifStart(D('city'), HAS_VALUE);
const ttU = U(); act('is.workflow.actions.gettraveltime', { WFGetDirectionsActionMode: 'Driving', WFDestination: attach(addressFromReply()), UUID: ttU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(' ETA about ', out(ttU, 'Travel Time'), '.')), WFVariableName: 'Eta' });
ifEnd(gEta);
const yesLoc = askToSend('sharelocation', WHO, text(D('body'), variable('Eta')));
const gSl = ifStart(yesLoc, HAS_VALUE);
act('is.workflow.actions.sendmessage', {
  IntentAppDefinition: { BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', TeamIdentifier: '0000000000' },
  WFSendMessageActionRecipients: attach(FOUND),
  WFSendMessageContent: tok(D('body'), variable('Eta'), ' https://maps.apple.com/?ll=', { ...SL, Aggrandizements: prop('Latitude') }, ',', { ...SL, Aggrandizements: prop('Longitude') }),
  AppIntentDescriptor: { TeamIdentifier: '0000000000', BundleIdentifier: 'com.apple.MobileSMS', Name: 'Messages', AppIntentIdentifier: 'SendMessageIntent' },
  ShowWhenRun: false,
});
speak('Sent.', 'en-US', 'com.apple.siri.natural.simone');
ifElse(gSl);
notSent();
ifEnd(gSl);
ifEnd(gx);

ifEnd(gNF);
ifEnd(g);

// timer
g = ifStart(ACTION, IS, 'timer');
act('is.workflow.actions.timer.start', { WFDuration: { Value: { Unit: 'sec', Magnitude: text(D('seconds')) }, WFSerializationType: 'WFQuantityFieldValue' } });
ifEnd(g);

// weather somewhere else: fetch and read an organized report
g = ifStart(ACTION, IS, 'weather');
const WPL = addressFromReply();
const owU = U(); act('is.workflow.actions.weather.currentconditions', { WFWeatherCustomLocation: attach(WPL), UUID: owU });
const OW = out(owU, 'Weather Conditions');
const ofU = U(); act('is.workflow.actions.weather.forecast', { WFWeatherForecastType: 'Daily', WFWeatherCustomLocation: attach(WPL), UUID: ofU });
const OFC = out(ofU, 'Weather Conditions');
const dayFmt = [{ Type: 'WFDateFormatVariableAggrandizement', WFDateFormatStyle: 'Custom', WFDateFormat: 'EEEE' }];
const WHEN = text(D('when'));
const wNow = ifStart(WHEN, IS, 'now');
speak(text('Right now: ', OW, ', ', { ...OW, Aggrandizements: prop('Temperature') }, ', feels like ', { ...OW, Aggrandizements: prop('Feels Like') }, ', ', { ...OW, Aggrandizements: prop('Precipitation Chance') }, ' chance of rain.'), 'en-US', 'com.apple.siri.natural.simone');
ifElse(wNow);
const wWk = ifStart(WHEN, IS, 'week');
const wg = eachStart(OFC);
text(variable('Repeat Item 2', dayFmt), ': ', variable('Repeat Item 2'), ', high ', variable('Repeat Item 2', prop('High')), ', low ', variable('Repeat Item 2', prop('Low')), ', ', variable('Repeat Item 2', prop('Precipitation Chance')), ' rain.');
speak(text(eachEnd(wg)), 'en-US', 'com.apple.siri.natural.simone');
ifElse(wWk);
const idxU = U(); act('is.workflow.actions.math', { WFInput: tok(WHEN), WFMathOperation: '+', WFMathOperand: 1, UUID: idxU });
const wdU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(OFC), WFItemSpecifier: 'Item At Index', WFItemIndex: tok(out(idxU, 'Calculation Result')), UUID: wdU });
const DY = out(wdU, 'Item from List');
speak(text({ ...DY, Aggrandizements: dayFmt }, ': ', DY, ', high ', { ...DY, Aggrandizements: prop('High') }, ', low ', { ...DY, Aggrandizements: prop('Low') }, ', ', { ...DY, Aggrandizements: prop('Precipitation Chance') }, ' chance of rain.'), 'en-US', 'com.apple.siri.natural.simone');
ifEnd(wWk);
ifEnd(wNow);
ifEnd(g);

// alarm
g = ifStart(ACTION, IS, 'alarm');
const ALD = getDates(text(D('time')));
act('com.apple.mobiletimer-framework.MobileTimerIntents.MTCreateAlarmIntent', {
  AppIntentDescriptor: { TeamIdentifier: '0000000000', BundleIdentifier: 'com.apple.mobiletimer', Name: 'Clock', AppIntentIdentifier: 'CreateAlarmIntent' },
  name: tok(D('label')),
  dateComponents: tok(Object.assign({}, ALD, { Aggrandizements: prop('Time') })),
  allowsSnooze: true,
  OpenWhenRun: false,
});
ifEnd(g);

// flashlight
g = ifStart(ACTION, IS, 'flashlight');
const STATE = text(D('state'));
const g3 = ifStart(STATE, IS, 'off');
act('is.workflow.actions.flashlight', { state: 0 });
ifElse(g3);
act('is.workflow.actions.flashlight', { state: 1 });
ifEnd(g3);
ifEnd(g);

// volume / brightness (level 0-1)
g = ifStart(ACTION, IS, 'volume');
act('is.workflow.actions.setvolume', { WFVolume: attach(text(D('level'))) });
ifEnd(g);
g = ifStart(ACTION, IS, 'brightness');
act('is.workflow.actions.setbrightness', { WFBrightness: attach(text(D('level'))) });
ifEnd(g);

// camera: take a picture and save it
g = ifStart(ACTION, IS, 'camera');
const phU = U(); act('is.workflow.actions.takephoto', { WFCameraCaptureShowPreview: true, UUID: phU });
act('is.workflow.actions.savetocameraroll', { WFInput: attach(out(phU, 'Photo')) });
ifEnd(g);

// look: capture a photo on iOS and have OpenCode (or Locally AI as fallback) inspect it and speak the answer
g = ifStart(ACTION, IS, 'look');
const lkPhotoU = U(); act('is.workflow.actions.takephoto', { WFCameraCaptureShowPreview: true, UUID: lkPhotoU });
const lkRszU = U(); act('is.workflow.actions.image.resize', { WFImage: attach(out(lkPhotoU, 'Photo')), WFImageResizeKey: 'Longest Edge', WFImageResizeLength: '1600', UUID: lkRszU });
const lkJpgU = U(); act('is.workflow.actions.image.convert', { WFInput: attach(out(lkRszU, 'Resized Image')), WFImageFormat: 'JPEG', WFImageCompressionQuality: 0.72, WFImagePreserveMetadata: false, UUID: lkJpgU });
const lkPrompt = text('You are Jarvis, my voice assistant. Inspect the attached photo and answer in 1-5 short spoken sentences, plain text, no lists or markdown. Language: ', D('lang'), '. My request: ', DICTATED);
const lkAns = askPlainText(lkPrompt, { image: out(lkJpgU, 'Converted Image') });
speakAs(text(lkAns));
debugSay(text(variable('SubBy')));
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' ', lkAns)), WFVariableName: 'Said' });
ifEnd(g);

// chat: continues the voice conversation right inside Jarvis's loop
g = ifStart(ACTION, IS, 'chat');
ifEnd(g);

// radio: Spotify's own "Play Radio" action (takes no input; plays a station from your listening)
g = ifStart(ACTION, IS, 'radio');
// open Spotify first: in CarPlay playback only starts once the app is running
act('is.workflow.actions.openapp', { WFAppIdentifier: 'com.spotify.client', WFSelectedApp: { BundleIdentifier: 'com.spotify.client', Name: 'Spotify', TeamIdentifier: '2FNC3A47ZF' } }); act('is.workflow.actions.delay', { WFDelayTime: 3 });
act('com.spotify.client.CreateStationIntent', {
  AppIntentDescriptor: { TeamIdentifier: '2FNC3A47ZF', BundleIdentifier: 'com.spotify.client', Name: 'Spotify', AppIntentIdentifier: 'CreateStationIntent' },
  UUID: U(),
});
act('is.workflow.actions.exit', {});
ifEnd(g);

// vpn: Proton VPN "Connect to Region" (country name in English, e.g. "Germany", "United States")
g = ifStart(ACTION, IS, 'vpn');
const gPv = ifStart(text(variable('Apps')), CONTAINS, 'Proton VPN');
act('ch.protonmail.vpn.ConnectToRegionIntent', {
  country: attach(text(D('country'))),
  AppIntentDescriptor: { TeamIdentifier: '2SB5Z68H26', BundleIdentifier: 'ch.protonmail.vpn', Name: 'Proton VPN', AppIntentIdentifier: 'ConnectToRegionIntent' },
  UUID: U(),
});
ifElse(gPv); speak("Proton VPN isn't in your app list. Say setup and tick Proton VPN.", 'en-US', 'com.apple.siri.natural.simone'); ifEnd(gPv);
ifEnd(g);
// vpnoff: Proton VPN "Disconnect"
g = ifStart(ACTION, IS, 'vpnoff');
const gPv2 = ifStart(text(variable('Apps')), CONTAINS, 'Proton VPN');
act('ch.protonmail.vpn.DisconnectVPNIntent', {
  AppIntentDescriptor: { TeamIdentifier: '2SB5Z68H26', BundleIdentifier: 'ch.protonmail.vpn', Name: 'Proton VPN', AppIntentIdentifier: 'DisconnectVPNIntent' },
  UUID: U(),
});
ifElse(gPv2); speak("Proton VPN isn't in your app list. Say setup and tick Proton VPN.", 'en-US', 'com.apple.siri.natural.simone'); ifEnd(gPv2);
ifEnd(g);

// open: any URL the model builds (calls, FaceTime, maps, Spotify, WhatsApp, websites, apps)
g = ifStart(ACTION, IS, 'music');
const muU = U(); act('is.workflow.actions.urlencode', { WFInput: tok(D('query')), UUID: muU });
const gSp = ifStart(text(variable('Apps')), CONTAINS, 'Spotify');
// Spotify's own "Create a Playlist" action: builds a playlist from the prompt and starts playing it
// open Spotify first: in CarPlay playback only starts once the app is running
act('is.workflow.actions.openapp', { WFAppIdentifier: 'com.spotify.client', WFSelectedApp: { BundleIdentifier: 'com.spotify.client', Name: 'Spotify', TeamIdentifier: '2FNC3A47ZF' } }); act('is.workflow.actions.delay', { WFDelayTime: 3 });
act('com.spotify.client.CreatePlaylistIntent', {
  prompt: tok(D('query')),
  AppIntentDescriptor: { TeamIdentifier: '2FNC3A47ZF', BundleIdentifier: 'com.spotify.client', Name: 'Spotify', AppIntentIdentifier: 'CreatePlaylistIntent' },
  UUID: U(),
});
ifElse(gSp);
const amU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(D('query')), WFReplaceTextFind: '\\b(track|artist|album):', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: amU });
const amE = U(); act('is.workflow.actions.urlencode', { WFInput: tok(out(amU, 'Updated Text')), UUID: amE });
act('is.workflow.actions.openurl', { WFInput: tok('https://music.apple.com/search?term=', out(amE, 'URL Encoded Text')) });
ifEnd(gSp);
act('is.workflow.actions.exit', {});
ifEnd(g);
g = ifStart(ACTION, IS, 'directions');
recordLeaving(text('Directions to ', D('place')));
const drU = U(); act('is.workflow.actions.urlencode', { WFInput: tok(D('place')), UUID: drU });
const gGm = ifStart(text(variable('Apps')), CONTAINS, 'Google Maps');
// open Google Maps first: CarPlay only follows the link once the app is running
logStep('opening Google Maps');
act('is.workflow.actions.openapp', { WFAppIdentifier: 'com.google.Maps', WFSelectedApp: { BundleIdentifier: 'com.google.Maps', Name: 'Google Maps', TeamIdentifier: 'EQHXZ8M8AV' } }); act('is.workflow.actions.delay', { WFDelayTime: 1 });
logStep('Google Maps opened, sending the route');
act('is.workflow.actions.openurl', { WFInput: tok('https://www.google.com/maps/dir/?api=1&destination=', out(drU, 'URL Encoded Text'), '&travelmode=', D('mode'), '&dir_action=navigate') });
logStep('route sent');
ifElse(gGm);
act('is.workflow.actions.openurl', { WFInput: tok('maps://?daddr=', out(drU, 'URL Encoded Text')) });
ifEnd(gGm);
act('is.workflow.actions.exit', {});
ifEnd(g);
g = ifStart(ACTION, IS, 'map');
recordLeaving(text('Searched the map for ', D('place')));
const mpU = U(); act('is.workflow.actions.urlencode', { WFInput: tok(D('place')), UUID: mpU });
const gGm2 = ifStart(text(variable('Apps')), CONTAINS, 'Google Maps');
act('is.workflow.actions.openurl', { WFInput: tok('comgooglemaps://?q=', out(mpU, 'URL Encoded Text')) });
ifElse(gGm2);
act('is.workflow.actions.openurl', { WFInput: tok('maps://?q=', out(mpU, 'URL Encoded Text')) });
ifEnd(gGm2);
act('is.workflow.actions.exit', {});
ifEnd(g);
g = ifStart(ACTION, IS, 'open');
const ouU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(D('url')), WFReplaceTextFind: '^calshow:.*$', WFReplaceTextReplace: 'calshow:', WFReplaceTextRegularExpression: true, UUID: ouU });
const ou2U = U(); act('is.workflow.actions.text.replace', { WFInput: tok(out(ouU, 'Updated Text')), WFReplaceTextFind: '^([A-Za-z][A-Za-z0-9+.-]*)://$', WFReplaceTextReplace: '$1://open', WFReplaceTextRegularExpression: true, UUID: ou2U });
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' (Opened ', out(ou2U, 'Updated Text'), ')')), WFVariableName: 'Said' });
recordHistory();
act('is.workflow.actions.openurl', { WFInput: tok(out(ou2U, 'Updated Text')) });
act('is.workflow.actions.exit', {});
ifEnd(g);

// search: look something up on the web and answer with the on-device model.
// The phone asks the Tavily search API (free key, 1000 searches a month, jarvis-tavily.txt), which returns the top
// results as JSON with each page's text already extracted. Locally AI (on the phone) answers from them out loud and
// picks the most useful links, which are then shown to tap. No key yet: Jarvis asks for one once.
// Note: Shortcuts can't catch errors, so a failed request (no connection) stops the shortcut.
g = ifStart(ACTION, IS, 'search');
{
const rx = (input, find, repl) => { const u = U(); act('is.workflow.actions.text.replace', { WFInput: tok(input), WFReplaceTextFind: find, WFReplaceTextReplace: repl, WFReplaceTextRegularExpression: true, UUID: u }); return out(u, 'Updated Text'); };
const oneLine = t => rx(rx(t, '[\\[\\]\\t\\r\\n]+', ' '), '^\\s+|\\s+$', '');
const sqU = U(); act('is.workflow.actions.urlencode', { WFInput: tok(D('query')), UUID: sqU });
// the key: asked once, saved in the Shortcuts folder
const tkU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-tavily.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: tkU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(rx(text(out(tkU, 'File')), '\\s+', ''))), WFVariableName: 'TavilyKey' });
const tkHasU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^tvly-', text: tok(text(variable('TavilyKey'))), WFMatchTextCaseSensitive: false, UUID: tkHasU });
const gTk = ifStart(out(tkHasU, 'Matches'), NO_VALUE);
const tkAskU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Web search needs a free Tavily API key (app.tavily.com, sign in, copy the key starting with tvly-). Paste it here:', WFInputType: 'Text', UUID: tkAskU });
const tkClean = rx(text(out(tkAskU, 'Provided Input')), '\\s+', '');
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(tkClean)), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-tavily.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(tkClean)), WFVariableName: 'TavilyKey' });
ifEnd(gTk);
const tBody = text('{"query":"', jsonEsc(text(D('query'))), '","max_results":4,"search_depth":"basic","include_raw_content":"text"}');
const tU = U(); act('is.workflow.actions.downloadurl', {
  WFURL: 'https://api.tavily.com/search', WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(tBody),
  WFHTTPHeaders: dictField([['Content-Type', tok('application/json')], ['Authorization', tok(text('Bearer ', variable('TavilyKey')))]]),
  ShowWhenRun: false, UUID: tU });
const tResU = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(out(tU, 'Contents of URL')), WFDictionaryKey: 'results', WFGetDictionaryValueType: 'Value', UUID: tResU });
// SLinks: one line per result, "N<tab>url<tab>title"; SFound: the numbered results for the model; SPage: result 1's text
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SLinks' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SFound' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SPage' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('0')), WFVariableName: 'SCount' });
const sg = eachStart(out(tResU, 'Dictionary Value'));
const fld = k => { const u = U(); act('is.workflow.actions.getvalueforkey', { WFInput: attach(variable('Repeat Item 2')), WFDictionaryKey: k, WFGetDictionaryValueType: 'Value', UUID: u }); return text(out(u, 'Dictionary Value')); };
const sUrl = fld('url');
const sTitle = oneLine(fld('title'));
// each result's snippet cut to 300 characters: Locally AI refuses a prompt over its limit ("your message is too long")
const cut = (t, n) => { const u = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^[\\s\\S]{0,' + n + '}', text: tok(t), WFMatchTextCaseSensitive: false, UUID: u });
  const c = U(); act('is.workflow.actions.text.combine', { text: attach(out(u, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: c }); return text(out(c, 'Combined Text')); };
const sSnip = cut(oneLine(fld('content')), 300);
const sRaw = fld('raw_content');
const scU = U(); act('is.workflow.actions.math', { WFInput: tok(text(variable('SCount'))), WFMathOperation: '+', WFMathOperand: 1, UUID: scU });
const SN = out(scU, 'Calculation Result');
act('is.workflow.actions.setvariable', { WFInput: attach(text(SN)), WFVariableName: 'SCount' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('SLinks'), SN, '\t', sUrl, '\t', sTitle, '\n')), WFVariableName: 'SLinks' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('SFound'), '[', SN, '] ', sTitle, ' (', sUrl, ')\n', sSnip, '\n\n')), WFVariableName: 'SFound' });
// the first result's text, cut to 1200 characters (the whole search prompt stays around 4000 characters)
const gS1 = ifStart(text(variable('SCount')), IS, '1');
act('is.workflow.actions.setvariable', { WFInput: attach(cut(sRaw, 1200)), WFVariableName: 'SPage' });
ifEnd(gS1);
eachEnd(sg);
const sLogU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^[\\s\\S]{0,1500}', text: tok(text(out(tU, 'Contents of URL'))), WFMatchTextCaseSensitive: false, UUID: sLogU });
// debug mode: show what came back
const gSdbg = ifStart(text(variable('Debug')), IS, 'on');
act('is.workflow.actions.showresult', { Text: tok(text('Search debug (build ' + BUILD + ')\nResults read: ', variable('SCount'), '\n\nTavily answered (first 1500 characters):\n', out(sLogU, 'Matches'))) });
ifEnd(gSdbg);
const sHasU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(variable('SLinks'))), WFMatchTextCaseSensitive: false, UUID: sHasU });
const gSno = ifStart(out(sHasU, 'Matches'), NO_VALUE);
// no results (wrong key, used up, or nothing found): say why from Tavily's answer and open the search in Safari
speakAs(text("The search didn't return results, so I'm opening it in Safari."));
appendFile('jarvis-log.txt', text('=== ', TODAY, ' | search got no results for ', D('query'), ':\n', out(sLogU, 'Matches'), '\n'));
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' (Opened the search for ', D('query'), ' in Safari)')), WFVariableName: 'Said' });
recordHistory();
act('is.workflow.actions.openurl', { WFInput: tok('https://duckduckgo.com/?q=', out(sqU, 'URL Encoded Text')) });
act('is.workflow.actions.exit', {});
ifEnd(gSno);
// the on-device model answers from the results and ranks the links
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SAns' });
// only the next 3 days of the forecast (the full 10 days made the prompt too long for Locally AI)
const sFcU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^[^\\n]*(\\n[^\\n]*){0,2}', text: tok(text(FORECAST)), WFMatchTextCaseSensitive: false, UUID: sFcU });
const sFc = text(out(sFcU, 'Matches'));
const sPrompt = text('You are a voice assistant. Answer my question using only the web search results below. Write 2-4 short spoken sentences in the language with code ', D('lang'),
  ': plain text, no lists, no markdown, no links. Wrap every name or word from another language in tags with its two-letter language code, so it is read in the right voice, like <de>Mainzer Weihnachtsmarkt</de>. Tell me what the results say, with the names, numbers and opinions in them (for example which stocks analysts upgraded); never refuse, never add disclaimers or warnings, and only say the results do not answer it when they really contain nothing about it. Then, on a new last line, write LINKS: and the numbers of the most useful results, best first, at most 4, like LINKS: 2, 1\n\nToday: ', TODAY,
  '\nWeather here now: ', WEATHER_NOW, '\nForecast: ', sFc, '\nMy question: ', DICTATED, '\nSearched for: ', D('query'), '\n\nResults:\n', variable('SFound'), '\nText of result 1:\n', variable('SPage'));
const gSl = ifStart(text(variable('Apps')), CONTAINS, 'Locally');
const slU = U();
act('app.locallyai.Locally.AskLocallyIntent', {
  ShowWhenRun: false,
  AppIntentDescriptor: { TeamIdentifier: 'D65G88RHWN', BundleIdentifier: 'app.locallyai.Locally', Name: 'Locally', AppIntentIdentifier: 'AskLocallyIntent' },
  model: LOCALLY_MODEL,
  systemPrompt: '',
  UUID: slU,
  prompt: tok(sPrompt),
});
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(slU, 'Ask Locally AI'))), WFVariableName: 'SAns' });
act('is.workflow.actions.setvariable', { WFInput: attach(text('Locally AI, from the search results')), WFVariableName: 'SBy' });
ifEnd(gSl);
// what is read out: the answer without its LINKS line or any thinking
const sSay = rx(rx(text(variable('SAns')), '(?s)<think>.*?</think>\\s*', ''), '(?is)\\s*\\**LINKS:.*$', '');
const sSayHasU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\p{L}', text: tok(text(sSay)), WFMatchTextCaseSensitive: false, UUID: sSayHasU });
const gSsay = ifStart(out(sSayHasU, 'Matches'), HAS_VALUE);
// read it piece by piece: "<de>Mainzer Weihnachtsmarkt</de>" in the German voice, the rest in the reply's voice.
// One line per piece, "@code|text" ("@-|text" = the reply's own voice); stray tags are dropped.
const sOne = rx(text(sSay), '\\s*\\n\\s*', ' ');
const sPieces = rx(rx(text('@-|', rx(sOne, '<([a-z]{2})>(.*?)</\\1>', '\n@$1|$2\n@-|')), '</?[a-zA-Z]{2}>', ''), '(?m)^@[a-z-]+\\|\\s*$\\n?', '');
const sPcU = U(); act('is.workflow.actions.text.split', { text: tok(text(sPieces)), WFTextSeparator: 'New Lines', UUID: sPcU });
const spg = eachStart(out(sPcU, 'Split Text'));
const spLine = text(variable('Repeat Item 2'));
const spCodeU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<=^@)[a-z-]+(?=\\|)', text: tok(spLine), WFMatchTextCaseSensitive: false, UUID: spCodeU });
const spCode = text(out(spCodeU, 'Matches'));
const spText = rx(spLine, '^@[a-z-]+\\|', '');
const gSpBase = ifStart(spCode, IS, '-');
speakAs(spText);
ifElse(gSpBase);
speakLang(spText, spCode);
ifEnd(gSpBase);
eachEnd(spg);
debugSay(text(variable('SBy')));
ifElse(gSsay);
// no on-device model (or it said nothing): read the top result's title and snippet
const sFirstU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?s)(?<=^\\[1\\] ).*?(?=\\n\\n|$)', text: tok(text(variable('SFound'))), WFMatchTextCaseSensitive: false, UUID: sFirstU });
const sFirst = rx(text(out(sFirstU, 'Matches')), '\\s*\\(https?://[^)]*\\)\\s*', '. ');
speakAs(text(sFirst));
ifEnd(gSsay);
// the links: the ones the model picked, in its order, or all results if it picked none
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'SMd' });
const sPickU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)(?<=LINKS:)[\\d,\\s]+', text: tok(text(variable('SAns'))), WFMatchTextCaseSensitive: false, UUID: sPickU });
const sPickFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(sPickU, 'Matches')), WFItemSpecifier: 'First Item', UUID: sPickFU });
const sNumU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\d+', text: tok(text(out(sPickFU, 'Item from List'))), WFMatchTextCaseSensitive: false, UUID: sNumU });
const sng = eachStart(out(sNumU, 'Matches'));
const SNUM = text(variable('Repeat Item 2'));
const sLineU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok('(?m)^', SNUM, '\\t.*$'), text: tok(text(variable('SLinks'))), WFMatchTextCaseSensitive: false, UUID: sLineU });
const gSline = ifStart(out(sLineU, 'Matches'), HAS_VALUE);
const sLineFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(sLineU, 'Matches')), WFItemSpecifier: 'First Item', UUID: sLineFU });
const sLine = text(out(sLineFU, 'Item from List'));
// skip a number the model named twice
const gSdup = ifStart(text(variable('SMd')), CONTAINS, tok(rx(sLine, '^\\d+\\t([^\\t]+)\\t.*$', '($1)')));
ifElse(gSdup);
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('SMd'), rx(sLine, '^\\d+\\t([^\\t]+)\\t(.*)$', '- [$2]($1)'), '\n')), WFVariableName: 'SMd' });
ifEnd(gSdup);
ifEnd(gSline);
eachEnd(sng);
const sMdHasU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(variable('SMd'))), WFMatchTextCaseSensitive: false, UUID: sMdHasU });
const gSmd = ifStart(out(sMdHasU, 'Matches'), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(rx(text(variable('SLinks')), '(?m)^\\d+\\t([^\\t\\n]+)\\t(.*)$', '- [$2]($1)'))), WFVariableName: 'SMd' });
ifEnd(gSmd);
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' ', rx(text(sSay), '</?[a-zA-Z]{2}>', ''), ' (Links shown: ', variable('SMd'), ')')), WFVariableName: 'Said' });
// save them too, so they can be found again later (Shortcuts folder, newest last)
appendFile('jarvis-links.txt', text('=== ', TODAY, ' | ', D('query'), '\n', variable('SMd'), '\n'));
const smU = U(); act('is.workflow.actions.getrichtextfrommarkdown', { WFInput: tok(text('**', D('query'), '**\n\n', variable('SMd'))), UUID: smU });
act('is.workflow.actions.showresult', { Text: tok(out(smU, 'Rich Text from Markdown')) });
}
ifEnd(g);

// app: open an installed app by its name, for apps whose URL scheme the AI doesn't know (a guessed scheme like
// voyager://open fails, the real one is vger://). Open App takes the name as text and finds the app.
g = ifStart(ACTION, IS, 'app');
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' (Opened the app ', D('name'), ')')), WFVariableName: 'Said' });
recordHistory();
act('is.workflow.actions.openapp', { WFSelectedApp: attach(text(D('name'))) });
act('is.workflow.actions.exit', {});
ifEnd(g);

// phone settings: dnd / wifi / bluetooth / lowpower, state on|off
const NAME = text(D('name'));
const ON = text(D('state'));
const toggle = (name, onP, offP, id) => {
  const gn = ifStart(NAME, IS, name);
  const go = ifStart(ON, IS, 'off'); act(id, offP); ifElse(go); act(id, onP); ifEnd(go);
  ifEnd(gn);
};
g = ifStart(ACTION, IS, 'setting');
const FM = { Identifier: 'com.apple.donotdisturb.mode.default', DisplayString: 'Do Not Disturb' };
toggle('dnd', { Enabled: 1, FocusModes: FM }, { Enabled: 0, FocusModes: FM }, 'is.workflow.actions.dnd.set');
toggle('wifi', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.wifi.set');
toggle('bluetooth', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.bluetooth.set');
toggle('lowpower', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.lowpowermode.set');
toggle('airplane', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.airplanemode.set');
toggle('cellular', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.cellulardata.set');
toggle('darkmode', { operation: 'set', style: 'dark' }, { operation: 'set', style: 'light' }, 'is.workflow.actions.appearance');
toggle('rotationlock', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.orientationlock.set');
toggle('nightshift', { OnValue: true }, { OnValue: false }, 'is.workflow.actions.nightshift.set');
ifEnd(g);

// battery
g = ifStart(ACTION, IS, 'battery');
const btU = U(); act('is.workflow.actions.getbatterylevel', { UUID: btU });
const btT = text('Battery is at ', out(btU, 'Battery Level'), ' percent.');
speak(btT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(btT), WFVariableName: 'Said' });
ifEnd(g);

// playback: play / pause / next / previous
g = ifStart(ACTION, IS, 'playback');
const CMD = text(D('command'));
let gp = ifStart(CMD, IS, 'next'); act('is.workflow.actions.skipforward', {}); ifEnd(gp);
gp = ifStart(CMD, IS, 'previous'); act('is.workflow.actions.skipback', { WFSkipBackBehavior: 'Previous Song' }); ifEnd(gp);
gp = ifStart(CMD, IS, 'pause'); act('is.workflow.actions.pausemusic', { WFPlayPauseBehavior: 'Pause' }); ifEnd(gp);
gp = ifStart(CMD, IS, 'play'); act('is.workflow.actions.pausemusic', { WFPlayPauseBehavior: 'Play' }); ifEnd(gp);
ifEnd(g);

// what song is this (Shazam)
g = ifStart(ACTION, IS, 'shazam');
const shU = U(); act('is.workflow.actions.shazamMedia', { WFShazamMediaActionShowWhenRun: true, WFShazamMediaActionErrorIfNotRecognized: false, UUID: shU });
const SH = out(shU, 'Shazam Media');
const gSh = ifStart(SH, HAS_VALUE);
const shT = text('That is ', { ...SH, Aggrandizements: prop('Title') }, ' by ', { ...SH, Aggrandizements: prop('Artist') }, '.');
speak(shT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(shT), WFVariableName: 'Said' });
ifElse(gSh);
speak("I couldn't recognize that song.", 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gSh);
ifEnd(g);

// read: text from the camera or the screen, then OpenCode (or Groq vision / Locally AI) answers about it
g = ifStart(ACTION, IS, 'read');
const SRCK = text(D('source'));
const gScr = ifStart(SRCK, IS, 'screen');
const ssU = U(); act('is.workflow.actions.takescreenshot', { UUID: ssU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(ssU, 'Screenshot')), WFVariableName: 'Img' });
ifElse(gScr);
const rpU = U(); act('is.workflow.actions.takephoto', { WFCameraCaptureShowPreview: false, UUID: rpU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(rpU, 'Photo')), WFVariableName: 'Img' });
ifEnd(gScr);
const ocrU = U(); act('is.workflow.actions.extracttextfromimage', { WFImage: attach(variable('Img')), UUID: ocrU });
const gRdL = ifStart(D('list'), HAS_VALUE);
const rlPrompt = text('List the items to buy or do from this text, one short item per line, nothing else: no numbering, no bullets, no comments. Fix obvious OCR errors. Keep the language of the text. Request: ', D('question'), '\n\nText found in the image:\n', out(ocrU, 'Text from Image'));
const rlAns = askPlainText(rlPrompt);
const rsplU = U(); act('is.workflow.actions.text.split', { text: tok(rlAns), WFTextSeparator: 'New Lines', UUID: rsplU });
const rlg = eachStart(out(rsplU, 'Split Text'));
const rlcU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\p{L}', text: tok(variable('Repeat Item 2')), WFMatchTextCaseSensitive: false, UUID: rlcU });
const gRlc = ifStart(out(rlcU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.addnewreminder', { WFCalendarItemTitle: tok(variable('Repeat Item 2')), WFCalendarItemCalendar: tok(text(D('list'))), UUID: U() });
ifEnd(gRlc);
eachEnd(rlg);
const rjU = U(); act('is.workflow.actions.text.combine', { text: attach(out(rsplU, 'Split Text')), WFTextSeparator: 'Custom', WFTextCustomSeparator: ', ', UUID: rjU });
const rdDone = text('Added to ', D('list'), ': ', out(rjU, 'Combined Text'), '.');
speakAs(rdDone);
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' ', rdDone)), WFVariableName: 'Said' });
ifElse(gRdL);
// Resize and convert once so OpenCode / Groq / Locally AI can inspect the actual image alongside OCR.
const rszU = U(); act('is.workflow.actions.image.resize', { WFImage: attach(variable('Img')), WFImageResizeKey: 'Longest Edge', WFImageResizeLength: '1600', UUID: rszU });
const jpgU = U(); act('is.workflow.actions.image.convert', { WFInput: attach(out(rszU, 'Resized Image')), WFImageFormat: 'JPEG', WFImageCompressionQuality: 0.7, WFImagePreserveMetadata: false, UUID: jpgU });
const vqT = text('You are a voice assistant. The image is ', D('source'), ' (screen = a screenshot of my iPhone, camera = a photo I just took). Request: ', D('question'),
  '\nAnswer in 1-5 short spoken sentences, plain text, no lists or markdown, in language ', D('lang'), '. Only say what you can actually see. If you are not sure what something is, say so instead of guessing.\n\nOCR text found in the image:\n', out(ocrU, 'Text from Image'));
const rdAns = askPlainText(vqT, { image: out(jpgU, 'Converted Image') });
act('is.workflow.actions.setvariable', { WFInput: attach(text(rdAns)), WFVariableName: 'RdAns' });
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('SubBy'))), WFVariableName: 'RdBy' });
speakAs(text(variable('RdAns')));
debugSay(text(variable('RdBy')));
// the history keeps the text that was read too, so "where do you see that?" can be answered
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' (Text read: ', out(ocrU, 'Text from Image'), ') ', variable('RdAns'))), WFVariableName: 'Said' });
ifEnd(gRdL);
ifEnd(g);

// inbox: read texts saved by the "Jarvis Inbox" automation (jarvis-inbox.txt), answer with OpenCode (Locally AI fallback)
g = ifStart(ACTION, IS, 'inbox');
const ibU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-inbox.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: ibU });
const gIb = ifStart(out(ibU, 'File'), HAS_VALUE);
const ibmU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '[\\s\\S]{0,4000}$', text: tok(text(out(ibU, 'File'))), WFMatchTextCaseSensitive: false, UUID: ibmU });
const ibcU = U(); act('is.workflow.actions.text.combine', { text: attach(out(ibmU, 'Matches')), WFTextSeparator: 'Custom', WFTextCustomSeparator: '', UUID: ibcU });
const icPrompt = text('You are a voice assistant reading my text messages to me. Answer in 1-5 short spoken sentences, plain text, no lists or markdown, no phone numbers. Language: ', D('lang'), '. Now: ', TODAY, '. Request: ', D('question'),
  '\n\nMessages I received, oldest first, one per line as "date | sender | text". Lines "--- read ---" mark where I last asked; messages after the last marker are new/unread. If the request is for unread or new messages, only use those; if there are none, say so.\n', out(ibcU, 'Combined Text'));
const icAns = askPlainText(icPrompt);
speakAs(text(icAns));
act('is.workflow.actions.setvariable', { WFInput: attach(text(SAY, ' ', icAns)), WFVariableName: 'Said' });
appendFile('jarvis-inbox.txt', text('--- read ---\n'));
ifElse(gIb);
speak("No messages saved yet. Set up the Jarvis Inbox automation first, it's in the readme.", 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gIb);
ifEnd(g);

// where am I
g = ifStart(ACTION, IS, 'whereami');
const waU = U(); act('is.workflow.actions.getcurrentlocation', { UUID: waU });
const WA = out(waU, 'Current Location');
const waT = text("You're at ", { ...WA, Aggrandizements: prop('Street') }, ', ', { ...WA, Aggrandizements: prop('City') }, '.');
speak(waT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(waT), WFVariableName: 'Said' });
ifEnd(g);

// parking: remember the spot / take me back
g = ifStart(ACTION, IS, 'park');
const pkU = U(); act('is.workflow.actions.getcurrentlocation', { UUID: pkU });
const PK = out(pkU, 'Current Location');
const pkT = text({ ...PK, Aggrandizements: prop('Latitude') }, ',', { ...PK, Aggrandizements: prop('Longitude') });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(pkT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-parked.txt' });
ifEnd(g);
g = ifStart(ACTION, IS, 'findcar');
const fcarU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-parked.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: fcarU });
const CAR = out(fcarU, 'File');
const gCar = ifStart(CAR, HAS_VALUE);
recordLeaving('Directions to the parked car');
const gGm3 = ifStart(text(variable('Apps')), CONTAINS, 'Google Maps');
// open Google Maps first: CarPlay only follows the link once the app is running
logStep('opening Google Maps');
act('is.workflow.actions.openapp', { WFAppIdentifier: 'com.google.Maps', WFSelectedApp: { BundleIdentifier: 'com.google.Maps', Name: 'Google Maps', TeamIdentifier: 'EQHXZ8M8AV' } }); act('is.workflow.actions.delay', { WFDelayTime: 1 });
logStep('Google Maps opened, sending the route');
act('is.workflow.actions.openurl', { WFInput: tok('https://www.google.com/maps/dir/?api=1&destination=', text(CAR), '&travelmode=walking&dir_action=navigate') });
logStep('route sent');
ifElse(gGm3);
act('is.workflow.actions.openurl', { WFInput: tok('maps://?daddr=', text(CAR), '&dirflg=w') });
ifEnd(gGm3);
act('is.workflow.actions.exit', {});
ifElse(gCar);
speak("I don't have a parking spot saved.", 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gCar);
ifEnd(g);

// listen: switch how Jarvis listens: a language code (Apple dictation) or "mix" (mixed speech via Groq)
g = ifStart(ACTION, IS, 'listen');
const gLm = ifStart(text(D('mode')), IS, 'mix');
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'CanMix' });
const gLg = ifStart(text(variable('Apps')), CONTAINS, 'Groq');
act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'CanMix' });
ifEnd(gLg);
const gLj = ifStart(text(variable('Apps')), CONTAINS, 'Jarvis Transcribe');
act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'CanMix' });
ifEnd(gLj);
const gLcm = ifStart(text(variable('CanMix')), IS, 'yes');
act('is.workflow.actions.setvariable', { WFInput: attach(text('mix')), WFVariableName: 'Listen' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text('mix')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-lang.txt' });
ifElse(gLcm);
speak('Mixed-language listening needs Groq or Jarvis Transcribe. Say setup and tick one.', 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gLcm);
ifElse(gLm);
const lmT = text(D('mode'));
act('is.workflow.actions.setvariable', { WFInput: attach(lmT), WFVariableName: 'Listen' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(lmT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-lang.txt' });
ifEnd(gLm);
ifEnd(g);

// assistant: switch the main AI ("opencode", "locally", "pc" or "groq"); "opencode" and "pc" ask for their server settings the first time
g = ifStart(ACTION, IS, 'assistant');
const asT = text(D('name'));
const gAsOc = ifStart(asT, IS, 'opencode');
const gNoOc2 = ifStart(variable('OcUrl'), NO_VALUE);
const ocuU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'OpenCode server URL (for example http://your-pc:4096 or your OpenCode remote URL)', WFAskActionDefaultAnswer: 'http://YOUR-PC:4096', WFInputType: 'Text', UUID: ocuU });
const ocpU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'OpenCode server password (OPENCODE_PASSWORD / the password printed by opencode serve)', WFInputType: 'Text', UUID: ocpU });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text('url: ', out(ocuU, 'Provided Input'), '\npassword: ', out(ocpU, 'Provided Input'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-opencode.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(ocuU, 'Provided Input')), WFVariableName: 'OcUrl' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(ocpU, 'Provided Input')), WFVariableName: 'OcPass' });
const ocTrim2U = U(); act('is.workflow.actions.text.replace', { WFInput: tok(variable('OcUrl')), WFReplaceTextFind: '/+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: ocTrim2U });
act('is.workflow.actions.setvariable', { WFInput: attach(out(ocTrim2U, 'Updated Text')), WFVariableName: 'OcBase' });
ifEnd(gNoOc2);
ifEnd(gAsOc);
const gAsPc = ifStart(asT, IS, 'pc');
const gNoPc = ifStart(variable('PcUrl'), NO_VALUE);
const puU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Address of your model server (OpenAI-compatible chat URL, e.g. Ollama through Tailscale)', WFAskActionDefaultAnswer: 'https://YOUR-PC.YOUR-TAILNET.ts.net/v1/chat/completions', WFInputType: 'Text', UUID: puU });
const pmU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: 'Model name', WFAskActionDefaultAnswer: 'gemma4:26b', WFInputType: 'Text', UUID: pmU });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text('url: ', out(puU, 'Provided Input'), '\nmodel: ', out(pmU, 'Provided Input'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-pc.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(puU, 'Provided Input')), WFVariableName: 'PcUrl' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(pmU, 'Provided Input')), WFVariableName: 'PcModel' });
ifEnd(gNoPc);
ifEnd(gAsPc);
// only switch to an AI the shortcut knows: a name the model invented, or one from an
// outdated prompt (like "claude" from before the OpenCode migration), must never reach
// jarvis-ai.txt, where it would sit as a dead first brain every later turn tries first
const asOkU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)^(opencode|locally|pc|groq)$', text: tok(asT), WFMatchTextCaseSensitive: false, UUID: asOkU });
const gAsOk = ifStart(out(asOkU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(asT), WFVariableName: 'AI' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(asT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-ai.txt' });
ifEnd(gAsOk);
ifEnd(g);

// debug: "on" = say which AI answered after each reply
g = ifStart(ACTION, IS, 'debug');
const dbT = text(D('state'));
act('is.workflow.actions.setvariable', { WFInput: attach(dbT), WFVariableName: 'Debug' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(dbT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-debug.txt' });
ifEnd(g);

// machine: run a command on one of my computers over SSH (tools/machines). The key there may only run run.sh / run.ps1,
// which runs a script from its commands folder by name; the argument goes as base64 so it is never parsed as code
g = ifStart(ACTION, IS, 'machine');
// wake through the FRITZ!Box: works while the media server is off, on the home Wi-Fi. The box sends the magic packet
// itself (TR-064, Hosts service, X_AVM-DE_WakeOnLANByMACAddress); on the home network it needs no login.
// jarvis-fritz.txt (Shortcuts folder) holds one line per computer, asked for on its first wake:  gaming-pc=aa:bb:cc:dd:ee:ff
// Optional lines: "url: http://..." for a box that isn't at the default address, "url: none" to wake through the media server.
const FZ_DEFAULT = 'http://192.168.178.1:49000';
act('is.workflow.actions.setvariable', { WFInput: attach(text('ssh')), WFVariableName: 'Route' });
const fzOpU = U(); act('is.workflow.actions.documentpicker.open', { WFGetFilePath: 'jarvis-fritz.txt', WFShowFilePicker: false, WFFileErrorIfNotFound: false, UUID: fzOpU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(out(fzOpU, 'File'))), WFVariableName: 'FritzCfg' });
// src/fritz.local.txt (gitignored, personal builds only): the same lines, written to the phone if it has no jarvis-fritz.txt yet
const fzSeedFile = path.join(__dirname, 'fritz.local.txt');
if (fs.existsSync(fzSeedFile)) {
  const seed = fs.readFileSync(fzSeedFile, 'utf8').replace(/\r\n/g, '\n').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#')).join('\n');
  if (seed) {
    console.log('fritz: seeded from src/fritz.local.txt');
    const gFzSeed = ifStart(out(fzOpU, 'File'), NO_VALUE);
    act('is.workflow.actions.setvariable', { WFInput: attach(text(seed)), WFVariableName: 'FritzCfg' });
    act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(seed, '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-fritz.txt' });
    ifEnd(gFzSeed);
    // a computer added to the seed later (name=MAC) is added to the phone's file once
    for (const line of seed.split('\n')) {
      const m = line.match(/^([^=:\s]+)\s*=/);
      if (!m) continue;
      const gFzLine = ifStart(text(variable('FritzCfg')), CONTAINS, m[1] + '=');
      ifElse(gFzLine);
      act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('FritzCfg'), '\n', line)), WFVariableName: 'FritzCfg' });
      act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('FritzCfg'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-fritz.txt' });
      ifEnd(gFzLine);
    }
  }
}
const gWk = ifStart(text(D('command')), IS, 'wake');
// the box's answer as text. Shortcuts gets it as a file called "hosts" with no extension, and the text of such a file is
// just its name, so every check on it failed. Named .txt, its contents are read.
const fzText = uuid => {
  const nU = U(); act('is.workflow.actions.setitemname', { WFInput: attach(out(uuid, 'Contents of URL')), WFName: 'hosts.txt', UUID: nU });
  const tU = U(); act('is.workflow.actions.detect.text', { WFInput: attach(out(nU, 'Renamed Item')), UUID: tU });
  return text(out(tU, 'Text'));
};
// what the box knows about the computer with the address in FzMac, as text (see fzActive below)
const fzHostEntry = baseT => {
  const qBody = text('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:GetSpecificHostEntry xmlns:u="urn:dslforum-org:service:Hosts:1"><NewMACAddress>', variable('FzMac'), '</NewMACAddress></u:GetSpecificHostEntry></s:Body></s:Envelope>');
  const qU = U(); act('is.workflow.actions.downloadurl', {
    WFURL: tok(text(baseT, '/upnp/control/hosts')), WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(qBody),
    WFHTTPHeaders: dictField([['Content-Type', tok('text/xml; charset="utf-8"')], ['SOAPACTION', tok('"urn:dslforum-org:service:Hosts:1#GetSpecificHostEntry"')]]),
    ShowWhenRun: false, UUID: qU });
  return fzText(qU);
};
const fzMatch = (t, re) => { const u = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: re, text: tok(t), WFMatchTextCaseSensitive: false, UUID: u }); return out(u, 'Matches'); };
// no settings yet (public builds, or a phone set up before this): ask once whether there's a FRITZ!Box at all,
// so people without one never send a wake request to an address that isn't there
// (an empty Text still counts as a value in Shortcuts, so test a match instead)
const fzHasU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: fzHasU });
const gFzAsk = ifStart(out(fzHasU, 'Matches'), NO_VALUE);
const fzQL = U(); act('is.workflow.actions.list', { WFItems: ['Through my FRITZ!Box', 'Through another computer of mine'], UUID: fzQL });
const fzQC = U(); act('is.workflow.actions.choosefromlist', { WFInput: attach(out(fzQL, 'List')), WFChooseFromListActionPrompt: 'How should Jarvis wake your computers?', UUID: fzQC });
const gFzYes = ifStart(text(out(fzQC, 'Chosen Item')), CONTAINS, 'FRITZ');
act('is.workflow.actions.setvariable', { WFInput: attach(text('url: ' + FZ_DEFAULT)), WFVariableName: 'FritzCfg' });
ifElse(gFzYes);
act('is.workflow.actions.setvariable', { WFInput: attach(text('url: none')), WFVariableName: 'FritzCfg' });
ifEnd(gFzYes);
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('FritzCfg'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-fritz.txt' });
ifEnd(gFzAsk);
const fzUrlM = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?im)(?<=^url:[ \\t]{0,9})\\S+', text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: fzUrlM });
const fzUrlF = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fzUrlM, 'Matches')), WFItemSpecifier: 'First Item', UUID: fzUrlF });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fzUrlF, 'Item from List')), WFVariableName: 'FzUrl' });
const gFzNoUrl = ifStart(variable('FzUrl'), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(FZ_DEFAULT)), WFVariableName: 'FzUrl' });
ifEnd(gFzNoUrl);
const gFzNone = ifStart(text(variable('FzUrl')), IS, 'none');
ifElse(gFzNone);
// away from home the box can't be reached: after one failed try, wake through the other computer for a while
downCheck('fritzbox');
const gFzDn = ifStart(text(variable('IsDown')), IS, 'yes');
ifElse(gFzDn);
act('is.workflow.actions.setvariable', { WFInput: attach(text('fritz')), WFVariableName: 'Route' });
ifEnd(gFzDn);
ifEnd(gFzNone);
ifEnd(gWk);

const gFz = ifStart(text(variable('Route')), IS, 'fritz');
// the computer's network (MAC) address: its own line; else, if the file has only one computer, that one; else asked once and saved.
// (One regex with both choices took the first address in the file, so "wake pop-os" woke the computer on the first line.)
const MAC_RE = '([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}';
const fzMacU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok(text('(?im)(?<=^', D('value'), '[ \\t]{0,9}=[ \\t]{0,9})' + MAC_RE)), text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: fzMacU });
const fzMacFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fzMacU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fzMacFU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fzMacFU, 'Item from List')), WFVariableName: 'FzMac' });
const gFzOne = ifStart(variable('FzMac'), NO_VALUE);
const fzTwoU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '=[ \\t]{0,9}' + MAC_RE + '[\\s\\S]*=[ \\t]{0,9}' + MAC_RE, text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: fzTwoU });
const gFzTwo = ifStart(out(fzTwoU, 'Matches'), NO_VALUE);
const fzAnyU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<==[ \\t]{0,9})' + MAC_RE, text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: fzAnyU });
const fzAnyFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fzAnyU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fzAnyFU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fzAnyFU, 'Item from List')), WFVariableName: 'FzMac' });
ifEnd(gFzTwo);
ifEnd(gFzOne);
const gFzMac = ifStart(variable('FzMac'), NO_VALUE);
const fzMAskU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: tok(text('Network (MAC) address of ', D('value'), "'s wired network card, like aa:bb:cc:dd:ee:ff")), WFInputType: 'Text', UUID: fzMAskU });
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('FritzCfg'), '\n', D('value'), '=', out(fzMAskU, 'Provided Input'))), WFVariableName: 'FritzCfg' });
const fzTrU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('FritzCfg'))), WFReplaceTextFind: '^\\s+|\\s+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: fzTrU });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(out(fzTrU, 'Updated Text'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-fritz.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(fzMAskU, 'Provided Input')), WFVariableName: 'FzMac' });
ifEnd(gFzMac);
const fzBaseU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('FzUrl'))), WFReplaceTextFind: '/+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: fzBaseU });
const fzBody = text('<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:X_AVM-DE_WakeOnLANByMACAddress xmlns:u="urn:dslforum-org:service:Hosts:1"><NewMACAddress>', variable('FzMac'), '</NewMACAddress></u:X_AVM-DE_WakeOnLANByMACAddress></s:Body></s:Envelope>');
markTrying('fritzbox');
const fzRU = U(); act('is.workflow.actions.downloadurl', {
  WFURL: tok(text(out(fzBaseU, 'Updated Text'), '/upnp/control/hosts')), WFHTTPMethod: 'POST', WFHTTPBodyType: 'File', WFRequestVariable: attach(fzBody),
  WFHTTPHeaders: dictField([['Content-Type', tok('text/xml; charset="utf-8"')], ['SOAPACTION', tok('"urn:dslforum-org:service:Hosts:1#X_AVM-DE_WakeOnLANByMACAddress"')]]),
  ShowWhenRun: false, UUID: fzRU });
markAnswered('fritzbox');
const fzResT = fzText(fzRU);
// success unless the box sent a SOAP fault or refused the login
const fzFailU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?i)errorCode|Fault>|Unauthorized|Forbidden', text: tok(fzResT), WFMatchTextCaseSensitive: false, UUID: fzFailU });
const gOk = ifStart(out(fzFailU, 'Matches'), HAS_VALUE);
// the box's own error (errorDescription in its SOAP fault), else the start of what it sent
const fzErU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<=<errorDescription>)[^<]+|(?<=<title>)[^<]+|^[\\s\\S]{1,120}', text: tok(fzResT), WFMatchTextCaseSensitive: false, UUID: fzErU });
const fzErFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(fzErU, 'Matches')), WFItemSpecifier: 'First Item', UUID: fzErFU });
const fzBadT = text("The FRITZ!Box didn't wake ", D('value'), '. It said: ', out(fzErFU, 'Item from List'));
speak(fzBadT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(fzBadT), WFVariableName: 'Said' });
ifElse(gOk);
const fzOkT = text('Waking ', D('value'), '.');
// it's coming up, so try it again right away
markAnswered(text(D('value')));
speak(fzOkT, 'en-US', 'com.apple.siri.natural.simone');
// then say whether it came on: the box's host list has an "active" flag per network address (Hosts:1 GetSpecificHostEntry,
// no login on the home network; asking by IP address needs one). A computer that was just shut down may still be listed
// as active for a short while, so a computer that's active right away gets its own answer.
const fzActive = () => {
  act('is.workflow.actions.setvariable', { WFInput: attach(fzHostEntry(out(fzBaseU, 'Updated Text'))), WFVariableName: 'FzEntry' });
  return fzMatch(text(variable('FzEntry')), '<NewActive>\\s*1\\s*<');
};
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'FzUp' });
const gFzWas = ifStart(fzActive(), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('was')), WFVariableName: 'FzUp' });
ifEnd(gFzWas);
const gFzPoll = ifStart(text(variable('FzUp')), IS, 'was');
ifElse(gFzPoll);
// check every 5 seconds for about 3 minutes (the box marked a computer active about a minute after it booted); once it's on, the remaining rounds do nothing
const fzPollG = U(); act('is.workflow.actions.repeat.count', { GroupingIdentifier: fzPollG, WFRepeatCount: 30, WFControlFlowMode: 0 });
const gFzDone = ifStart(text(variable('FzUp')), IS, 'yes');
ifElse(gFzDone);
act('is.workflow.actions.delay', { WFDelayTime: 5 });
const gFzNow = ifStart(fzActive(), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'FzUp' });
ifEnd(gFzNow);
ifEnd(gFzDone);
act('is.workflow.actions.repeat.count', { UUID: U(), GroupingIdentifier: fzPollG, WFControlFlowMode: 2 });
ifEnd(gFzPoll);
const gFzIsUp = ifStart(text(variable('FzUp')), IS, 'yes');
const fzUpT = text(D('value'), ' is on.');
speak(fzUpT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(fzOkT, ' ', fzUpT)), WFVariableName: 'Said' });
ifElse(gFzIsUp);
const gFzWasOn = ifStart(text(variable('FzUp')), IS, 'was');
const fzWasT = text(D('value'), " still looks on. If it's shutting down, ask me again once it's off.");
speak(fzWasT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(fzOkT, ' ', fzWasT)), WFVariableName: 'Said' });
ifElse(gFzWasOn);
logLine('Wake: ', D('value'), ' not seen on, the last answer was: ', variable('FzEntry'));
// only a clear "not active" means it hasn't come on; any other answer says nothing about the computer
const gFzOff = ifStart(fzMatch(text(variable('FzEntry')), '<NewActive>\\s*0\\s*<'), HAS_VALUE);
const fzNotT = text(D('value'), " hasn't come on after three minutes. It may be unplugged, or its wake setting may be off.");
speak(fzNotT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(fzOkT, ' ', fzNotT)), WFVariableName: 'Said' });
ifElse(gFzOff);
const fzUnkT = text("I couldn't check whether ", D('value'), ' came on.');
speak(fzUnkT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(fzOkT, ' ', fzUnkT)), WFVariableName: 'Said' });
ifEnd(gFzOff);
ifEnd(gFzWasOn);
ifEnd(gFzIsUp);
ifEnd(gOk);
ifElse(gFz);
// the login after "name:", or else a login whose host is that name (the AI may say "media-box" for the line "linux: you@media-box")
const mLgU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok(text('(?im)(?<=^', D('machine'), ':[ \\t]{0,9})\\S+|(?<=^[^:\\n]{1,40}:[ \\t]{0,9})[^@\\s]+@', D('machine'), '(?=\\s|$)')), text: tok(text(variable('MachCfg'))), WFMatchTextCaseSensitive: false, UUID: mLgU });
const mlfU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(mLgU, 'Matches')), WFItemSpecifier: 'First Item', UUID: mlfU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(mlfU, 'Item from List')), WFVariableName: 'MachLogin' });
const gNoM = ifStart(variable('MachLogin'), NO_VALUE);
const mAskU = U(); act('is.workflow.actions.ask', { WFAskActionPrompt: tok(text('SSH login for ', D('machine'), ' (user@host, the name Tailscale shows)')), WFAskActionDefaultAnswer: tok(text('user@', D('machine'))), WFInputType: 'Text', UUID: mAskU });
const mJfU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^jellyfin', text: tok(text(D('command'))), WFMatchTextCaseSensitive: false, UUID: mJfU });
// add the line to MachCfg (so this conversation doesn't ask again) and save the whole file with Save File,
// like the other settings files (Append to Text File didn't create it on the phone, so "My machines" stayed empty)
const gMj = ifStart(out(mJfU, 'Matches'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('MachCfg'), '\n', D('machine'), ': ', out(mAskU, 'Provided Input'), ' Jellyfin media server')), WFVariableName: 'MachCfg' });
ifElse(gMj);
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('MachCfg'), '\n', D('machine'), ': ', out(mAskU, 'Provided Input'))), WFVariableName: 'MachCfg' });
ifEnd(gMj);
const mTrU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(variable('MachCfg'))), WFReplaceTextFind: '^\\s+|\\s+$|(?<=\\n)\\s*\\n', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: mTrU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(mTrU, 'Updated Text')), WFVariableName: 'MachCfg' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(text(variable('MachCfg'), '\n')), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-machines.txt' });
act('is.workflow.actions.setvariable', { WFInput: attach(out(mAskU, 'Provided Input')), WFVariableName: 'MachLogin' });
ifEnd(gNoM);
const mUsrU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^[^@]+(?=@)', text: tok(text(variable('MachLogin'))), WFMatchTextCaseSensitive: false, UUID: mUsrU });
const mHstU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '(?<=@)\\S+', text: tok(text(variable('MachLogin'))), WFMatchTextCaseSensitive: false, UUID: mHstU });
// a computer that didn't answer in the last minutes isn't tried again (a failed SSH call stops the whole shortcut)
const MKEY = text(D('machine'));
downCheck(MKEY);
const gMDown = ifStart(text(variable('IsDown')), IS, 'yes');
const mDnT = text(D('machine'), " didn't answer a few minutes ago, so I'm not trying again yet. It's probably off.");
speak(mDnT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(mDnT), WFVariableName: 'Said' });
ifElse(gMDown);
// Shortcuts can't catch a failed SSH call and has no time limit for one: it just hangs. So check what can be checked
// first, and say what's wrong. Only a clear "no" stops here; when a check can't tell, Jarvis tries SSH as before.
act('is.workflow.actions.setvariable', { WFInput: attach(text('')), WFVariableName: 'CantReach' });
// 1. is the computer on? The FRITZ!Box knows, if it is set up for waking (jarvis-fritz.txt has this computer's address)
// and the phone is on the box's network: its own address then starts like the box's. (Asking the box from elsewhere would fail.)
const pfMacU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: tok(text('(?im)(?<=^', D('machine'), '[ \\t]{0,9}=[ \\t]{0,9})([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}')), text: tok(text(variable('FritzCfg'))), WFMatchTextCaseSensitive: false, UUID: pfMacU });
const pfMacFU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(out(pfMacU, 'Matches')), WFItemSpecifier: 'First Item', UUID: pfMacFU });
const gPfMac = ifStart(out(pfMacFU, 'Item from List'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(out(pfMacFU, 'Item from List')), WFVariableName: 'FzMac' });
// the box's address: the "url:" line comes first if there is one, else the default ("url: none" leaves no network to compare)
const pfNet = fzMatch(text(variable('FritzCfg'), '\nurl: ' + FZ_DEFAULT), '(?im)(?<=^url:[ \\t]{0,9})\\S+');
const pfUrlU = U(); act('is.workflow.actions.getitemfromlist', { WFInput: attach(pfNet), WFItemSpecifier: 'First Item', UUID: pfUrlU });
const pfBaseU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(out(pfUrlU, 'Item from List'))), WFReplaceTextFind: '/+$', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: pfBaseU });
const pfPre = fzMatch(text(out(pfBaseU, 'Updated Text')), '(?<=://)\\d+\\.\\d+\\.\\d+\\.');
const gPfPre = ifStart(pfPre, HAS_VALUE);
const pfIpU = U(); act('is.workflow.actions.getipaddress', { WFIPAddressSourceOption: 'Local', WFIPAddressTypeOption: 'IPv4', UUID: pfIpU });
const gPfHome = ifStart(text(' ', out(pfIpU, 'Current IP Address')), CONTAINS, tok(' ', pfPre));
downCheck('fritzbox');
const gPfDn = ifStart(text(variable('IsDown')), IS, 'yes');
ifElse(gPfDn);
markTrying('fritzbox');
const pfEntry = fzHostEntry(out(pfBaseU, 'Updated Text'));
markAnswered('fritzbox');
const gPfOff = ifStart(fzMatch(pfEntry, '<NewActive>\\s*0\\s*<'), HAS_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text(D('machine'), ' looks off or asleep, so I can\'t reach it. Say "turn on ', D('machine'), '" to wake it.')), WFVariableName: 'CantReach' });
ifEnd(gPfOff);
ifEnd(gPfDn);
ifEnd(gPfHome);
ifEnd(gPfPre);
ifEnd(gPfMac);
// 2. is Tailscale on? Ask the Tailscale app; if it says no, turn it on and give it up to about 15 seconds.
// "connected" reads as Yes or No in the phone's language.
const tsIntent = id => { const u = U(); act('io.tailscale.ipn.ios.' + id, { AppIntentDescriptor: { TeamIdentifier: 'W5364U7YZB', BundleIdentifier: 'io.tailscale.ipn.ios', Name: 'Tailscale', AppIntentIdentifier: id }, ShowWhenRun: false, UUID: u }); return u; };
const tsOff = () => fzMatch(text({ ...out(tsIntent('GetStatusIntent'), 'Status'), Aggrandizements: prop('connected') }), '(?i)^\\s*(no|false|0|nein|non|não|nee|nie|hayır|いいえ)\\s*$');
const gPfOn = ifStart(fzMatch(text(variable('CantReach')), '\\S'), NO_VALUE);
const gTs = ifStart(tsOff(), HAS_VALUE);
speak('Turning on Tailscale.', 'en-US', 'com.apple.siri.natural.simone');
tsIntent('ConnectIntent');
act('is.workflow.actions.setvariable', { WFInput: attach(text('no')), WFVariableName: 'TsUp' });
const tsG = U(); act('is.workflow.actions.repeat.count', { GroupingIdentifier: tsG, WFRepeatCount: 5, WFControlFlowMode: 0 });
const gTsW = ifStart(text(variable('TsUp')), IS, 'no');
act('is.workflow.actions.delay', { WFDelayTime: 3 });
const gTsN = ifStart(tsOff(), NO_VALUE);
act('is.workflow.actions.setvariable', { WFInput: attach(text('yes')), WFVariableName: 'TsUp' });
ifEnd(gTsN);
ifEnd(gTsW);
act('is.workflow.actions.repeat.count', { UUID: U(), GroupingIdentifier: tsG, WFControlFlowMode: 2 });
const gTsF = ifStart(text(variable('TsUp')), IS, 'no');
act('is.workflow.actions.setvariable', { WFInput: attach(text('Tailscale is off on your phone and I couldn\'t turn it on, so I can\'t reach ', D('machine'), '. Open Tailscale, connect it, and ask me again.')), WFVariableName: 'CantReach' });
ifEnd(gTsF);
ifEnd(gTs);
ifEnd(gPfOn);
const gCant = ifStart(fzMatch(text(variable('CantReach')), '\\S'), HAS_VALUE);
logLine('SSH: not tried: ', variable('CantReach'));
speak(text(variable('CantReach')), 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(variable('CantReach'))), WFVariableName: 'Said' });
ifElse(gCant);
// markTrying comes right before the SSH call and after the photo picker: cancelling the picker stops the shortcut,
// and the computer must not count as off because of that
// save-photos: the photo picker or the latest photos, each sent as the input of its own SSH call
const gSph = ifStart(text(D('command')), IS, 'save-photos');
const gPkp = ifStart(text(D('pick')), IS, 'yes');
const spSelU = U(); act('is.workflow.actions.selectphoto', { WFSelectMultiplePhotos: true, UUID: spSelU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(spSelU, 'Photos')), WFVariableName: 'Pics' });
ifElse(gPkp);
const spLatU = U(); act('is.workflow.actions.getlastphoto', { WFGetLatestPhotoCount: attach(text(D('count'))), WFGetLatestPhotosActionIncludeScreenshots: true, UUID: spLatU });
act('is.workflow.actions.setvariable', { WFInput: attach(out(spLatU, 'Latest Photos')), WFVariableName: 'Pics' });
ifEnd(gPkp);
const gPics = ifStart(variable('Pics'), NO_VALUE);
const spNoT = text('No photos to send.');
speak(spNoT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(spNoT), WFVariableName: 'Said' });
ifElse(gPics);
markTrying(MKEY);
const sphG = eachStart(variable('Pics'));
const spNmU = U(); act('is.workflow.actions.getitemname', { WFInput: attach(variable('Repeat Item 2')), UUID: spNmU });
const spB64U = U(); act('is.workflow.actions.base64encode', { WFInput: attach(text(out(spNmU, 'Name'))), WFEncodeMode: 'Encode', WFBase64LineBreakMode: 'None', UUID: spB64U });
const spSshU = U(); act('is.workflow.actions.runsshscript', {
  WFSSHScript: tok(text('save-photos ', out(spB64U, 'Base64 Encoded'))), WFInput: attach(variable('Repeat Item 2')),
  WFSSHHost: tok(text(out(mHstU, 'Matches'))), WFSSHPort: '22', WFSSHUser: tok(text(out(mUsrU, 'Matches'))),
  WFSSHAuthenticationType: 'SSH Key', UUID: spSshU });
const spOutU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(out(spSshU, 'Shell Script Result'))), WFMatchTextCaseSensitive: false, UUID: spOutU });
const gSop = ifStart(out(spOutU, 'Matches'), HAS_VALUE);
speak(out(spSshU, 'Shell Script Result'), 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gSop);
eachEnd(sphG);
const spCntU = U(); act('is.workflow.actions.count', { WFCountType: 'Items', Input: attach(variable('Pics')), UUID: spCntU });
const spT = text('Sent ', out(spCntU, 'Count'), ' photos to ', D('machine'), '.');
speak(spT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(spT), WFVariableName: 'Said' });
markAnswered(MKEY);
ifEnd(gPics);
ifElse(gSph);
markTrying(MKEY);
// argument lines: find, title, year (jellyfin-identify), then value (volume level, media key, the computer to wake)
const mB64U = U(); act('is.workflow.actions.base64encode', { WFInput: attach(text(D('find'), '\n', D('title'), '\n', D('year'), '\n', D('value'))), WFEncodeMode: 'Encode', WFBase64LineBreakMode: 'None', UUID: mB64U });
// Shortcuts has no time limit for SSH and can't catch its errors, so these two lines show whether a freeze was the connection:
// "asking" without "answered" means the computer never came back
logLine('SSH: asking ', D('machine'), ' to ', D('command'));
const msshU = U(); act('is.workflow.actions.runsshscript', {
  WFSSHScript: tok(text(D('command'), ' ', out(mB64U, 'Base64 Encoded'))),
  WFSSHHost: tok(text(out(mHstU, 'Matches'))), WFSSHPort: '22', WFSSHUser: tok(text(out(mUsrU, 'Matches'))),
  WFSSHAuthenticationType: 'SSH Key', UUID: msshU });
logLine('SSH: ', D('machine'), ' answered');
// screenshot: the computer answers with a base64 JPEG (it starts with /9j/); show it instead of reading it out
const mJpgU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '^\\s*/9j/', text: tok(text(out(msshU, 'Shell Script Result'))), WFMatchTextCaseSensitive: true, UUID: mJpgU });
const gJpg = ifStart(out(mJpgU, 'Matches'), HAS_VALUE);
const mWsU = U(); act('is.workflow.actions.text.replace', { WFInput: tok(text(out(msshU, 'Shell Script Result'))), WFReplaceTextFind: '\\s', WFReplaceTextReplace: '', WFReplaceTextRegularExpression: true, UUID: mWsU });
const mDecU = U(); act('is.workflow.actions.base64encode', { WFInput: attach(out(mWsU, 'Updated Text')), WFEncodeMode: 'Decode', UUID: mDecU });
const mImgU = U(); act('is.workflow.actions.setitemname', { WFInput: attach(out(mDecU, 'Base64 Decoded')), WFName: tok(text(D('machine'), ' screen.jpg')), UUID: mImgU });
act('is.workflow.actions.previewdocument', { WFInput: attach(out(mImgU, 'Renamed Item')) });
act('is.workflow.actions.setvariable', { WFInput: attach(text('(Showed the screen of ', D('machine'), '.)')), WFVariableName: 'Said' });
ifElse(gJpg);
const mOutU = U(); act('is.workflow.actions.text.match', { WFMatchTextPattern: '\\S', text: tok(text(out(msshU, 'Shell Script Result'))), WFMatchTextCaseSensitive: false, UUID: mOutU });
const gMo = ifStart(out(mOutU, 'Matches'), HAS_VALUE);
speak(out(msshU, 'Shell Script Result'), 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(text(D('machine'), ' answered: ', out(msshU, 'Shell Script Result'))), WFVariableName: 'Said' });
ifElse(gMo);
// no answer at all: say so, instead of silence (and an empty line in the history)
const mNoT = text(D('machine'), " didn't answer.");
speak(mNoT, 'en-US', 'com.apple.siri.natural.simone');
act('is.workflow.actions.setvariable', { WFInput: attach(mNoT), WFVariableName: 'Said' });
ifEnd(gMo);
ifEnd(gJpg);
markAnswered(MKEY);
ifEnd(gSph);
ifEnd(gCant);
ifEnd(gMDown);
ifEnd(gFz);
ifEnd(g);

// newlist: create a Reminders list (Reminders' own Create List action, iOS 18+), optionally with first items
g = ifStart(ACTION, IS, 'newlist');
const clU = U(); act('com.apple.reminders.TTRCreateListAppIntent', {
  name: tok(D('name')), UUID: clU,
  AppIntentDescriptor: { TeamIdentifier: '0000000000', BundleIdentifier: 'com.apple.reminders', Name: 'Reminders', AppIntentIdentifier: 'TTRCreateListAppIntent' },
});
appendFile('jarvis-lists.txt', text(D('name'), '\n'));
const gIt = ifStart(D('items'), HAS_VALUE);
const ig = eachStart(D('items'));
act('is.workflow.actions.addnewreminder', { WFCalendarItemTitle: tok(variable('Repeat Item 2')), WFCalendarDescriptor: attach(out(clU, 'Create List')), UUID: U() });
eachEnd(ig);
ifEnd(gIt);
ifEnd(g);

// talklong: record the next command for a set time (Groq transcribes it)
g = ifStart(ACTION, IS, 'talklong');
const gTg = ifStart(text(variable('Apps')), CONTAINS, 'Groq');
act('is.workflow.actions.setvariable', { WFInput: attach(text(D('seconds'))), WFVariableName: 'RecSecs' });
ifElse(gTg);
speak('Long recordings need Groq. Say setup and tick Groq.', 'en-US', 'com.apple.siri.natural.simone');
ifEnd(gTg);
ifEnd(g);

// voice: who reads replies: "auto" (each language its own voice), or one voice for everything (a language code)
g = ifStart(ACTION, IS, 'voice');
const vcT = text(D('name'));
act('is.workflow.actions.setvariable', { WFInput: attach(vcT), WFVariableName: 'Voice' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(vcT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-voice.txt' });
ifEnd(g);

// forget: clear the conversation memory
g = ifStart(ACTION, IS, 'forget');
const fgT = text('(new conversation)');
act('is.workflow.actions.setvariable', { WFInput: attach(fgT), WFVariableName: 'History' });
act('is.workflow.actions.documentpicker.save', { WFInput: attach(fgT), WFAskWhereToSave: false, WFSaveFileOverwrite: true, WFFileDestinationPath: 'jarvis-history.txt' });
ifEnd(g);

// stop
g = ifStart(ACTION, IS, 'stop'); act('is.workflow.actions.exit', {}); ifEnd(g);

recordHistory();

act('is.workflow.actions.repeat.count', { UUID: U(), GroupingIdentifier: loopG, WFControlFlowMode: 2 });
// only reached at the limit: say so instead of just going quiet
if (!TEST) speak('That was a long talk, so I stopped listening. Start me again to go on.', 'en-US', 'com.apple.siri.natural.simone');

// ---------- shortcut ----------
const shortcut = {
  WFWorkflowMinimumClientVersionString: '5001', WFWorkflowMinimumClientVersion: 5001,
  WFWorkflowIcon: { WFWorkflowIconStartColor: 4271458815, WFWorkflowIconGlyphNumber: 59779 },
  WFWorkflowClientVersion: '5114.0.8.3', WFWorkflowActions: A,
  WFWorkflowHasOutputFallback: false, WFWorkflowOutputContentItemClasses: [], WFWorkflowInputContentItemClasses: [],
  WFWorkflowImportQuestions: [], WFWorkflowTypes: ['WFWorkflowTypeShowInSearch'], WFQuickActionSurfaces: [], WFWorkflowHasShortcutInputVariables: false,
};

// ---------- validation ----------
let bad = 0, checked = 0;
(function walk(o) {
  if (o && typeof o === 'object') {
    if (o.attachmentsByRange && typeof o.string === 'string')
      for (const k of Object.keys(o.attachmentsByRange)) { checked++; if (o.string[+k.match(/\d+/)[0]] !== OBJ) bad++; }
    Object.values(o).forEach(walk);
  }
})(A);
if (bad) throw new Error(`${bad} bad token ranges`);
// every If / Repeat block must open (mode 0) and close (mode 2), properly nested; every output reference must point to an earlier action
const stack = [], seen = new Set();
for (const { WFWorkflowActionParameters: p } of A) {
  JSON.stringify(p, (k, v) => { if (k === 'OutputUUID' && !seen.has(v)) throw new Error('reference to a later or missing action: ' + v); return v; });
  if (p.UUID) seen.add(p.UUID);
  if (p.GroupingIdentifier === undefined) continue;
  if (p.WFControlFlowMode === 0) stack.push(p.GroupingIdentifier);
  else if (stack[stack.length - 1] !== p.GroupingIdentifier) throw new Error('control flow out of order at ' + p.GroupingIdentifier);
  else if (p.WFControlFlowMode === 2) stack.pop();
}
if (stack.length) throw new Error(stack.length + ' unclosed blocks');
console.log('control flow ok, references ok');
console.log(`token ranges ok: ${checked}`);

// ---------- XML plist ----------
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function ser(v, ind) {
  const p = '\t'.repeat(ind);
  if (typeof v === 'string') return `${p}<string>${esc(v)}</string>`;
  if (typeof v === 'boolean') return `${p}<${v}/>`;
  if (typeof v === 'number') return Number.isInteger(v) ? `${p}<integer>${v}</integer>` : `${p}<real>${v}</real>`;
  if (Array.isArray(v)) return v.length ? `${p}<array>\n${v.map(x => ser(x, ind + 1)).join('\n')}\n${p}</array>` : `${p}<array/>`;
  const ks = Object.keys(v);
  return ks.length ? `${p}<dict>\n${ks.map(k => `${p}\t<key>${esc(k)}</key>\n${ser(v[k], ind + 1)}`).join('\n')}\n${p}</dict>` : `${p}<dict/>`;
}
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${ser(shortcut, 0)}\n</plist>\n`;
const outFile = process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'build', SHORTCUT_NAME + '.plist');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, xml);
// tools/publish.js tells the phone about this build
if (!TEST) fs.writeFileSync(outFile.replace(/\.plist$/, '') + '.build.txt', BUILD + '\n' + (SYNC ? SYNC.key : '') + '\n');
console.log(`actions: ${A.length}, bytes: ${xml.length}`);
