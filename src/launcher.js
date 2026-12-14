// Builds "Hey Jarvis": a one-step shortcut that runs the shortcut named "Jarvis".
// Point Vocal Shortcuts / Action Button / Back Tap at this one. It never needs updating,
// so replacing Jarvis with a new version doesn't break your voice trigger.
// Usage: node src/launcher.js [out.plist]   (default: build/Hey-Jarvis.plist)
const fs = require('fs');
const path = require('path');

const shortcut = {
  WFWorkflowMinimumClientVersionString: '900', WFWorkflowMinimumClientVersion: 900,
  WFWorkflowIcon: { WFWorkflowIconStartColor: 4271458815, WFWorkflowIconGlyphNumber: 59779 },
  WFWorkflowClientVersion: '5114.0.8.3',
  WFWorkflowActions: [{
    WFWorkflowActionIdentifier: 'is.workflow.actions.runworkflow',
    WFWorkflowActionParameters: { WFWorkflow: { isSelf: false, workflowName: 'Jarvis' }, WFWorkflowName: 'Jarvis', WFShowWorkflow: false },
  }],
  WFWorkflowHasOutputFallback: false, WFWorkflowOutputContentItemClasses: [], WFWorkflowInputContentItemClasses: [],
  WFWorkflowImportQuestions: [], WFWorkflowTypes: ['WFWorkflowTypeShowInSearch'], WFQuickActionSurfaces: [], WFWorkflowHasShortcutInputVariables: false,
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
const outFile = process.argv[2] || path.join(__dirname, '..', 'build', 'Hey-Jarvis.plist');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, xml);
console.log('wrote ' + outFile);
