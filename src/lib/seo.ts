// The search and link-preview metadata of the page on screen. The page is one document that changes with the
// hash route, so the tags are rewritten on every route change; index.html carries the same tags for the first load.

const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`)
  if (!el) {
    el = document.createElement('meta')
    el.setAttribute(attr, key)
    document.head.appendChild(el)
  }
  el.content = content
}

/** Sets the tab title and the description, robots and social-preview tags of the current page. */
export function applySeo({ title, description, noindex }: { title: string; description: string; noindex: boolean }) {
  document.title = title
  upsertMeta('name', 'description', description)
  upsertMeta('name', 'robots', noindex ? 'noindex, nofollow' : 'index, follow')
  upsertMeta('property', 'og:title', title)
  upsertMeta('property', 'og:description', description)
  upsertMeta('name', 'twitter:title', title)
  upsertMeta('name', 'twitter:description', description)
}
