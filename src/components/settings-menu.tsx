import { setAutoColor, useAutoColor } from '../lib/address-book'
import { setLang, useLang, useT, type Lang } from '../lib/i18n'
import { setThemePreference, useThemePreference, type ThemePreference } from '../lib/theme'
import { SETTINGS_PAGES } from '../tools'
import { useDismissable } from './ui'

const THEMES: { value: ThemePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

const LANGS: { value: Lang; label: string }[] = [
  { value: 'en', label: 'EN' },
  { value: 'vi', label: 'VI' },
]

/** The app's settings, in a menu next to the account: the pages that configure the app, and viewer preferences kept in this browser. */
export function SettingsMenu({ chainId }: { chainId: number }) {
  const tr = useT()
  const menu = useDismissable<HTMLDivElement>()
  const autoColor = useAutoColor()
  const theme = useThemePreference()
  const lang = useLang()

  return (
    <div className="popover-anchor" ref={menu.ref}>
      <button className="btn btn-ghost" aria-haspopup="menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>{tr('Settings')}</button>
      {menu.open && (
        <div className="popover settings-menu" role="menu" aria-label={tr('Settings')}>
          <div className="settings-head">{tr('Settings')}</div>
          <div className="settings-section">
            <div className="settings-section-title">{tr('Pages')}</div>
            {SETTINGS_PAGES.map((page) => (
              <a key={page.view} className="settings-link" role="menuitem" href={page.href(chainId)} onClick={() => menu.setOpen(false)}>
                <span>{tr(page.label)}</span>
                <span aria-hidden>›</span>
              </a>
            ))}
          </div>
          <div className="settings-section">
            <div className="settings-section-title">{tr('Display')}</div>
            <div className="settings-switch">
              <span>{tr('Theme')}</span>
              <div className="segmented" role="group" aria-label={tr('Theme')}>
                {THEMES.map((item) => (
                  <button key={item.value} type="button" aria-pressed={theme === item.value} onClick={() => setThemePreference(item.value)}>{tr(item.label)}</button>
                ))}
              </div>
            </div>
            <div className="settings-switch">
              <span>{tr('Language')}</span>
              <div className="segmented" role="group" aria-label={tr('Language')}>
                {LANGS.map((item) => (
                  <button key={item.value} type="button" aria-pressed={lang === item.value} onClick={() => setLang(item.value)}>{item.label}</button>
                ))}
              </div>
            </div>
            <label className="settings-switch" htmlFor="setting-auto-color">
              <span className="settings-switch-text">
                <span>{tr('Color every address')}</span>
                <span className="subtle">{tr('The same address gets the same color everywhere')}</span>
              </span>
              <input id="setting-auto-color" className="switch" type="checkbox" role="switch" checked={autoColor} onChange={(e) => setAutoColor(e.target.checked)} />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
