// What counts as "yes" before Jarvis sends something. The WHOLE answer must be made of these words: checking only how
// it starts took "OK don't send it" and "Send it to Max instead" for a yes. Anything else means nothing is sent.
// One pattern for Shortcuts (ICU) and JavaScript (with the u flag, tools/test/safety.test.js); it's lowercase and used ignoring case.
const YES = [
  // English
  'yes', 'yeah', 'yep', 'yup', 'ya', 'sure', 'sure thing', 'of course', 'ok', 'okay', 'alright', 'all right', 'absolutely', 'definitely',
  'correct', "that's right", 'perfect', 'sounds good', 'looks good', 'go', 'go ahead', 'go for it', 'do it', 'do that',
  'send', 'send it', 'send that', 'send this', 'send the message', 'send the recording', 'send my location',
  // German
  'ja', 'jo', 'jep', 'jawohl', 'klar', 'na klar', 'passt', 'genau', 'gerne', 'mach das', 'mach es', "mach's", 'sende', 'senden', 'sende es',
  'schick', 'schicken', 'abschicken', 'schick es', "schick's", 'schick sie', 'schick ihn', 'schick es ab', 'schick sie ab', 'schick ab',
  // Spanish
  'sí', 'si', 'vale', 'dale', 'claro', 'claro que sí', 'claro que si', 'de acuerdo', 'hazlo',
  'envía', 'envia', 'envíalo', 'envialo', 'envíala', 'enviala', 'manda', 'mándalo', 'mandalo', 'mándala', 'mandala',
];
// fine around a yes, but not a yes on their own
const FILLER = ['please', 'thanks', 'thank you', 'now', 'just', 'jarvis', 'uh', 'um', 'oh', 'and', 'then', 'bitte', 'danke', 'jetzt', 'und', 'dann', 'por favor', 'gracias', 'ahora', 'y'];

const SEP = '[^\\p{L}\\p{N}]';
const alt = words => [...words].sort((a, b) => b.length - a.length).map(w => w.replace(/'/g, "['’]").replace(/ /g, SEP + '+')).join('|');
const YES_PATTERN = `(?i)^${SEP}*(?:(?:${alt(FILLER)})${SEP}+)*(?:${alt(YES)})(?:${SEP}+(?:${alt([...YES, ...FILLER])}))*${SEP}*$`;

module.exports = { YES_PATTERN };
