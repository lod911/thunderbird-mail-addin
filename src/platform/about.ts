// Was Linus-Mail unter «Über» von sich sagt: im eigenen Dialog «Einstellungen» und, über das
// Über-Gespräch, in denen der anderen Linus-Add-ins. Die eine Stelle, die Change-Log, Pakete,
// Vermerk und Lizenz zusammenträgt.
import libraries from 'virtual:libraries'
import license from '../../LICENSE?raw'
import notice from '../../NOTICE?raw'
import installed from '../changelog.json'
import { answerAbout, buildAbout, type LinusAbout, publishedWithin } from '../linus-common/about'
import { LINUS_MAIL_ID } from '../linus-common/addons'
import { loadPublishedChangelog } from './published-changelog'
import { getAddonVersion } from './runtime'

export const REPOSITORY = 'https://github.com/lod911/thunderbird-mail-addin'

const NAME = 'Linus-Mail mit Linus-Editor'
const LICENSE_NOTE =
  'Linus-Mail ist freie Software unter der GNU General Public License, Version 3 oder später. Du darfst es nutzen, weitergeben und ändern, solange dieser Vermerk erhalten bleibt und alles, was darauf aufbaut, unter derselben Lizenz steht. Es gibt keine Gewährleistung.'
const LIBRARY_NOTE =
  'pdfjs-dist bringt selbst noch mit: die Symbolschriften von Foxit und den JBIG2-Entpacker aus PDFium sowie OpenJPEG. Diese Teile haben keine eigene npm-Seite.'

export interface AboutSource {
  /** Die installierte Version laut Manifest */
  version: string
  /** Die veröffentlichten Versionen, aus dem Netz */
  loadPublished(): Promise<unknown>
}

const fromAddon = (): AboutSource => ({
  version: getAddonVersion(),
  loadPublished: loadPublishedChangelog,
})

export async function describeAbout(source: AboutSource = fromAddon()): Promise<LinusAbout> {
  return buildAbout({
    name: NAME,
    version: source.version,
    repository: REPOSITORY,
    licenseNote: LICENSE_NOTE,
    notice,
    license,
    installed,
    published: await publishedWithin(source.loadPublished),
    libraries,
    libraryNote: LIBRARY_NOTE,
  })
}

/** Hintergrund: beantwortet die Frage «about» der anderen Linus-Add-ins */
export function hostAbout(): void {
  messenger.runtime.onMessageExternal.addListener((message: unknown, sender) =>
    answerAbout(LINUS_MAIL_ID, describeAbout, message, sender.id),
  )
}
