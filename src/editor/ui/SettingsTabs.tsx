import type { ComponentType, TargetedKeyboardEvent } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import type { SiblingSettings } from '../../core/settings/siblings'
import type { App } from '../app'
import { SettingsView } from './SettingsView'
import { SiblingSettingsView } from './SiblingSettingsView'

type TabView = ComponentType<{ app: App }>

interface Tab {
  id: string
  label: string
  /** Erst beim Öffnen geladen: Der Editor startet ohne diese Laschen */
  load?: () => Promise<{ default: TabView }>
  /** Lasche eines anderen Linus-Add-ins mit dessen Einstellungen */
  group?: SiblingSettings
}

const ABOUT_TABS: readonly Tab[] = [
  { id: 'changelog', label: 'Change-Log', load: () => import('../about/ChangelogTab') },
  { id: 'libraries', label: '3rd-Party Libraries', load: () => import('../about/LibrariesTab') },
  { id: 'about', label: 'Über', load: () => import('../about/AboutTab') },
]

/**
 * Inhalt des Dialogs «Einstellungen» mit seinen Laschen. Jedes andere Linus-Add-in, das antwortet,
 * bekommt eine eigene Lasche gleich nach den eigenen Einstellungen.
 */
export function SettingsTabs({ app }: { app: App }) {
  const [selectedId, setSelectedId] = useState('general')
  const [groups, setGroups] = useState<SiblingSettings[]>([])
  const service = app.services.siblingSettings
  const reload = useCallback(() => {
    service?.load().then(setGroups, () => setGroups([]))
  }, [service])
  useEffect(reload, [reload])

  const TABS: Tab[] = [
    { id: 'general', label: groups.length > 0 ? 'Linus-Editor' : 'Allgemein' },
    ...groups.map((group) => ({ id: group.id, label: group.name, group })),
    ...ABOUT_TABS,
  ]
  // Ein Add-in, das nicht mehr antwortet, verliert seine Lasche: zurück zu den eigenen
  const selected = Math.max(
    0,
    TABS.findIndex(({ id }) => id === selectedId),
  )
  const setSelected = (index: number) => setSelectedId(TABS[index]?.id ?? 'general')
  const change = (group: SiblingSettings, key: string, value: string | boolean) => {
    service?.set(group.id, key, value).then(
      (answer) => {
        if (!answer) return reload()
        setGroups((before) => before.map((entry) => (entry.id === answer.id ? answer : entry)))
      },
      () => reload(),
    )
  }
  const onKeyDown = (event: TargetedKeyboardEvent<HTMLDivElement>) => {
    const target = {
      ArrowRight: (selected + 1) % TABS.length,
      ArrowLeft: (selected + TABS.length - 1) % TABS.length,
      Home: 0,
      End: TABS.length - 1,
    }[event.key]
    if (target === undefined) return
    event.preventDefault()
    setSelected(target)
    event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')[target]?.focus()
  }
  const tab = TABS[selected] as Tab

  return (
    <>
      <div class="tabs" role="tablist" aria-label="Einstellungen" onKeyDown={onKeyDown}>
        {TABS.map(({ id, label }, index) => (
          <button
            key={id}
            id={`tab-${id}`}
            type="button"
            role="tab"
            aria-selected={index === selected}
            aria-controls="settings-panel"
            tabIndex={index === selected ? 0 : -1}
            onClick={() => setSelected(index)}
          >
            {label}
          </button>
        ))}
      </div>
      <div id="settings-panel" class="tab-panel" role="tabpanel" aria-labelledby={`tab-${tab.id}`}>
        {tab.load ? (
          <LazyTab key={tab.id} app={app} load={tab.load} />
        ) : tab.group ? (
          <SiblingSettingsView
            key={tab.id}
            group={tab.group}
            onChange={(key, value) => change(tab.group as SiblingSettings, key, value)}
          />
        ) : (
          <SettingsView app={app} />
        )}
      </div>
    </>
  )
}

function LazyTab({ app, load }: { app: App; load: NonNullable<Tab['load']> }) {
  const [loaded, setLoaded] = useState<{ View: TabView } | 'loading' | 'failed'>('loading')
  useEffect(() => {
    let isCurrent = true
    load().then(
      (module) => isCurrent && setLoaded({ View: module.default }),
      (error: unknown) => {
        console.error('[Mail-Editor] Lasche nicht geladen', error)
        if (isCurrent) setLoaded('failed')
      },
    )
    return () => {
      isCurrent = false
    }
  }, [load])
  if (loaded === 'loading') return <p class="hint">Wird geladen …</p>
  if (loaded === 'failed') {
    return <p class="hint">Das liess sich nicht laden. Öffne die Einstellungen nochmals.</p>
  }
  return (
    <div class="about">
      <loaded.View app={app} />
    </div>
  )
}
