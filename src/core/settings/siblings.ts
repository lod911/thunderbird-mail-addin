// Das Einstellungs-Gespräch zwischen den Linus-Add-ins liegt im gemeinsamen Baustein
// (`src/linus-common`): wer dazugehört, die Frage, die Antwort und ihre Prüfung. Hier stehen nur
// die Namen, unter denen Linus-Mail sie braucht.
//
// Frage:   { type: 'settings' } oder { type: 'setSetting', key, value }
// Antwort: { name, sections, changed? }; `changed` nur nach «setSetting»
export { LINUS_ADDONS, LINUS_MAIL_ID, siblingsOf } from '../../linus-common/addons'
export {
  parseSiblingSettings,
  type SettingField as SiblingField,
  type SettingSection as SiblingSection,
  type SiblingSettings,
} from '../../linus-common/settings'
