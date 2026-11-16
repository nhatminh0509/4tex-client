import { setAutoColor, useAutoColor } from '../lib/address-book'
import { SETTINGS_PAGES } from '../tools'
import { useDismissable } from './ui'

/** The app's settings, in a menu next to the account: the pages that configure the app, and viewer preferences kept in this browser. */
export function SettingsMenu({ chainId }: { chainId: number }) {
  const menu = useDismissable<HTMLDivElement>()
  const autoColor = useAutoColor()
  return (
    <div className="popover-anchor" ref={menu.ref}>
      <button className="btn btn-ghost" aria-haspopup="menu" aria-expanded={menu.open} onClick={() => menu.setOpen(!menu.open)}>Settings</button>
      {menu.open && (
        <div className="popover settings-menu" role="menu" aria-label="Settings">
          <div className="settings-head">Settings</div>
          <div className="settings-section">
            <div className="settings-section-title">Pages</div>
            {SETTINGS_PAGES.map((page) => (
              <a key={page.view} className="settings-link" role="menuitem" href={page.href(chainId)} onClick={() => menu.setOpen(false)}>
                <span>{page.label}</span>
                <span aria-hidden>›</span>
              </a>
            ))}
          </div>
          <div className="settings-section">
            <div className="settings-section-title">Display</div>
            <label className="settings-switch" htmlFor="setting-auto-color">
              <span className="settings-switch-text">
                <span>Color every address</span>
                <span className="subtle">The same address gets the same color everywhere</span>
              </span>
              <input id="setting-auto-color" className="switch" type="checkbox" role="switch" checked={autoColor} onChange={(e) => setAutoColor(e.target.checked)} />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
