# Shortcut file format notes

A shortcut is a property list. `src/build.js` writes it as XML. iOS needs it **signed**
(Apple Encrypted Archive; the file starts with `AEA1`) before it will import it.

## Structure

- `WFWorkflowActions` is a flat array of actions:
  `{ WFWorkflowActionIdentifier, WFWorkflowActionParameters }`.
- `If`, `Repeat` and `Repeat with Each` are three separate actions (start, else, end) that share
  a `GroupingIdentifier`, with `WFControlFlowMode` 0, 1 and 2.
- Conditions (`WFCondition`): 4 = is, 100 = has any value, 101 = does not have any value.

## Variables

- The output of an earlier action:
  `{ OutputUUID, Type: 'ActionOutput', OutputName }`. The action needs a matching `UUID` parameter.
- A named variable: `{ VariableName, Type: 'Variable' }`.
- A property or dictionary value is selected with `Aggrandizements`, e.g.
  `{ Type: 'WFPropertyVariableAggrandizement', PropertyName: 'Temperature' }` or
  `{ Type: 'WFDictionaryValueVariableAggrandizement', DictionaryKey: 'action' }`.
- Text with variables in it is a `WFTextTokenString`. Each variable is written as the
  character U+FFFC, and `attachmentsByRange` maps `"{position, 1}"` to the variable.
  `build.js` checks every position before writing the file.
- A single variable as a parameter is a `WFTextTokenAttachment`.

## App actions

Third-party and newer Apple actions need the app's identifiers, for example:

```js
AppIntentDescriptor: { TeamIdentifier, BundleIdentifier, Name, AppIntentIdentifier }
```

The safest way to get these right is to copy them from a shortcut that already uses the
action (see "Learning from other shortcuts" in the README).

## Encodings confirmed from working shortcuts

- OpenCode server: HTTP `is.workflow.actions.downloadurl` against `/api/session`, `/api/session/:id/prompt`, `/api/experimental/session/:id/wait`, and `/api/session/:id/message` with HTTP Basic auth (`opencode:<password>`).
- Locally AI: `app.locallyai.Locally.AskLocallyIntent`, parameters `prompt`, `model`, optional `attachment`.
- Alarm: `com.apple.mobiletimer-framework.MobileTimerIntents.MTCreateAlarmIntent`, bundle `com.apple.mobiletimer`.
- Call: `com.apple.mobilephone.call` with `WFCallContact`. FaceTime: `com.apple.facetime.facetime` with `WFFaceTimeContact`.
- Weather for a place: `WFWeatherCustomLocation` only converts text that is a street address.
- Flashlight: `is.workflow.actions.flashlight` with `state` 0 (off) or 1 (on).
