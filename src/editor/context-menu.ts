import type { MenuEntry } from '../platform/menus'

/** Rechtsklick im Text des Editors; `id` ist der Befehl. Ohne weitere Importe: läuft im Hintergrund. */
export const EDITOR_MENU: readonly MenuEntry[] = [
  { id: 'paste.source', title: 'Einfügen mit Originalformatierung' },
  { id: 'paste.table', title: 'Einfügen als Tabelle' },
  { id: 'format.dialog', title: 'Formatieren …' },
  { id: 'insert.signature', title: 'Signatur einfügen' },
  { id: 'insert.findTime', title: 'Zeit finden: Termine vorschlagen …' },
  { id: 'table.insert', title: 'Tabelle einfügen …' },
  { id: 'table.rowAbove', title: 'Zeile darüber einfügen' },
  { id: 'table.rowBelow', title: 'Zeile darunter einfügen' },
  { id: 'table.columnLeft', title: 'Spalte links einfügen' },
  { id: 'table.columnRight', title: 'Spalte rechts einfügen' },
  { id: 'table.deleteRow', title: 'Zeile löschen' },
  { id: 'table.deleteColumn', title: 'Spalte löschen' },
  { id: 'table.delete', title: 'Tabelle löschen' },
  { id: 'table.merge', title: 'Zellen verbinden' },
  { id: 'table.split', title: 'Zelle teilen' },
  { id: 'insert.link', title: 'Link …' },
  { id: 'insert.unlink', title: 'Link entfernen' },
  { id: 'image.crop', title: 'Bild zuschneiden' },
  { id: 'image.rotateLeft', title: 'Bild nach links drehen' },
  { id: 'image.rotateRight', title: 'Bild nach rechts drehen' },
  { id: 'image.flipHorizontal', title: 'Bild waagrecht spiegeln' },
  { id: 'image.flipVertical', title: 'Bild senkrecht spiegeln' },
  { id: 'image.adjust', title: 'Helligkeit, Kontrast, Sättigung …' },
  { id: 'image.restore', title: 'Original wiederherstellen' },
]
