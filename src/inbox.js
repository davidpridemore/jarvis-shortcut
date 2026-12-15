// Builds "Jarvis Inbox": run by a Messages automation ("When I get a message" -> Run Shortcut),
// it appends "date | sender | text" to jarvis-inbox.txt in the Shortcuts folder, where Jarvis reads it.
//   node src/inbox.js out.plist
const fs = require('fs');
const path = require('path');
const outFile = process.argv[2] || path.join(__dirname, '..', 'build', 'Jarvis-Inbox.plist');

const OBJ = '￼';
const INPUT = { Type: 'ExtensionInput' };
const tokens = parts => {
  let s = '', a = {};
  for (const p of parts) {
    if (typeof p === 'string') s += p;
    else { a[`{${s.length}, 1}`] = p; s += OBJ; }
  }
  return { Value: { string: s, attachmentsByRange: a }, WFSerializationType: 'WFTextTokenString' };
};
const lineUUID = 'B1C2D3E4-0000-4000-8000-000000000001';
const sender = { ...INPUT, Aggrandizements: [{ Type: 'WFPropertyVariableAggrandizement', PropertyName: 'Sender' }] };

const shortcut = {
  WFWorkflowMinimumClientVersionString: '900', WFWorkflowMinimumClientVersion: 900,
  WFWorkflowIcon: { WFWorkflowIconStartColor: 4282601983, WFWorkflowIconGlyphNumber: 59511 },
  WFWorkflowClientVersion: '5114.0.8.3',
  WFWorkflowActions: [
    { WFWorkflowActionIdentifier: 'is.workflow.actions.gettext', WFWorkflowActionParameters: {
      UUID: lineUUID, WFTextActionText: tokens([{ Type: 'CurrentDate' }, ' | ', sender, ' | ', INPUT, '\n']) } },
    { WFWorkflowActionIdentifier: 'is.workflow.actions.file.append', WFWorkflowActionParameters: {
      WFFilePath: 'jarvis-inbox.txt', WFAppendFileWriteMode: 'Append',
      WFInput: { Value: { OutputUUID: lineUUID, Type: 'ActionOutput', OutputName: 'Text' }, WFSerializationType: 'WFTextTokenAttachment' } } },
  ],
  WFWorkflowHasOutputFallback: false, WFWorkflowOutputContentItemClasses: [],
  WFWorkflowInputContentItemClasses: ['WFStringContentItem', 'WFRichTextContentItem', 'WFContactContentItem', 'WFGenericFileContentItem'],
  WFWorkflowImportQuestions: [], WFWorkflowTypes: [], WFQuickActionSurfaces: [], WFWorkflowHasShortcutInputVariables: true,
};

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function ser(v, ind) {
  const p = '\t'.repeat(ind);
  if (typeof v === 'string') return `${p}<string>${esc(v)}</string>`;
  if (typeof v === 'boolean') return `${p}<${v}/>`;
  if (typeof v === 'number') return `${p}<integer>${v}</integer>`;
  if (Array.isArray(v)) return v.length ? `${p}<array>\n${v.map(x => ser(x, ind + 1)).join('\n')}\n${p}</array>` : `${p}<array/>`;
  const ks = Object.keys(v);
  return ks.length ? `${p}<dict>\n${ks.map(k => `${p}\t<key>${esc(k)}</key>\n${ser(v[k], ind + 1)}`).join('\n')}\n${p}</dict>` : `${p}<dict/>`;
}
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${ser(shortcut, 0)}\n</plist>\n`;
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, xml);
console.log('wrote ' + outFile);
