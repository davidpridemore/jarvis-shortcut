// The [Name] placeholders a prompt may use, in the order the phone fills them in.
// Dictated and History come last, so words you said can't be mistaken for a placeholder.
const PROMPT_VARS = ['Languages', 'MainLang', 'Apps', 'Machines', 'Today', 'Days', 'Events', 'Reminders', 'Lists', 'WeatherNow', 'Forecast', 'History', 'Dictated'];
const checkPromptVars = (t, file) => {
  for (const [, v] of t.matchAll(/\[(\w+)\]/g)) if (!PROMPT_VARS.includes(v)) throw new Error(`unknown placeholder [${v}] in src/${file}`);
};
// src/prompt.local.txt (personal, gitignored) wins over src/prompt.txt
const promptFileName = dir => require('fs').existsSync(require('path').join(dir, 'prompt.local.txt')) ? 'prompt.local.txt' : 'prompt.txt';
module.exports = { PROMPT_VARS, checkPromptVars, promptFileName };
