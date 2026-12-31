// Das Einstellungs-Gespräch zwischen den Linus-Add-ins liegt im gemeinsamen Baustein
// (`src/linus-common`): wer dazugehört, die Frage, die Antwort und ihre Prüfung. Hier stehen nur
// die Namen, unter denen Linus-Mail sie braucht.
//
// Frage:   { type: 'settings' } oder { type: 'setSetting', key, value }
// Antwort: { name, sections, changed?, subgroup?, quickActions? }; `changed` nur nach «setSetting»

/** So heisst die Gruppe von Linus-Mail im Dialog «Einstellungen», hier und in jedem Linus-Add-in */
export const SETTINGS_GROUP = {
  name: 'Linus-Mail',
  /** Darunter stehen die Einstellungen; «Quick Actions» steht daneben */
  subgroup: 'Linus-Editor',
} as const

export { LINUS_ADDONS, LINUS_MAIL_ID, siblingsOf } from '../../linus-common/addons'
export {
  parseSiblingSettings,
  type SettingField as SiblingField,
  type SettingSection as SiblingSection,
  type SiblingSettings,
} from '../../linus-common/settings'
