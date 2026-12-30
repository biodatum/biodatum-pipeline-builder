import { useEffect, useState } from 'react'
import { CogIcon } from './Icons.tsx'
import { CATEGORIES, ITEMS, search, type Item } from './items.ts'
import { inOwnOrder, movedTo } from './order.ts'

export const DRAG = 'application/x-pipeline-node'
const STORE = 'biodatum-pipeline-builder:collapsed'
const HIDDEN = 'biodatum-pipeline-builder:hidden'
const ORDER = 'biodatum-pipeline-builder:order'

// under this key the order of the menus themselves is kept
const MENUS = 'menus'

function restoreOrder(): Record<string, string[]> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(ORDER) ?? '{}')
    if (typeof saved !== 'object' || saved === null) return {}
    return Object.fromEntries(Object.entries(saved).filter(([c, v]) => (c === MENUS || CATEGORIES.includes(c)) && Array.isArray(v) && v.every((x) => typeof x === 'string'))) as Record<string, string[]>
  } catch {
    return {}
  }
}
// without the inputs no pipeline can be started
const OPTIONAL = CATEGORIES.filter((c) => c !== 'Inputs')

// Which headings are closed or hidden is a convenience of this browser; the list works without storage.
function restore(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.filter((c) => CATEGORIES.includes(c)) : []
  } catch {
    return []
  }
}

export function Palette({ present, onAdd, onGetSkill }: { present: string[]; onAdd: (what: string) => void; onGetSkill: () => void }) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<string[]>(() => restore(STORE))
  const [hidden, setHidden] = useState<string[]>(() => restore(HIDDEN).filter((c) => OPTIONAL.includes(c)))
  const [settings, setSettings] = useState(false)
  const [order, setOrder] = useState(restoreOrder)
  const [dragged, setDragged] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  useEffect(() => { try { localStorage.setItem(ORDER, JSON.stringify(order)) } catch { /* not saved */ } }, [order])
  /** Moves a tool to the place of another one of the same category. */
  const place = (category: string, what: string, target: string) => setOrder((o) => {
    const names = inOwnOrder(ITEMS.filter((i) => i.category === category), o[category]).map((i) => i.what)
    return { ...o, [category]: movedTo(names, what, target) }
  })
  const menus = inOwnOrder(CATEGORIES.map((c) => ({ what: c }) as Item), order[MENUS]).map((i) => i.what!)
  const placeMenu = (menu: string, target: string) => setOrder((o) => ({ ...o, [MENUS]: movedTo(menus, menu, target) }))
  const [menu, setMenu] = useState<string | null>(null)
  useEffect(() => { try { localStorage.setItem(HIDDEN, JSON.stringify(hidden)) } catch { /* not saved */ } }, [hidden])
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify(collapsed)) } catch { /* not saved */ } }, [collapsed])

  const matches = search(query)
  const toggle = (category: string) => setCollapsed((c) => (c.includes(category) ? c.filter((x) => x !== category) : [...c, category]))
  const allClosed = collapsed.length === CATEGORIES.length

  return (
    <nav aria-label="Steps">
      <div className="tools-bar">
        <input type="search" placeholder="Filter tools" aria-label="Filter tools" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button type="button" className="cog" aria-label="Choose the menus" aria-expanded={settings} title="Choose which menus are shown" onClick={() => setSettings(!settings)}><CogIcon /></button>
      </div>
      {settings && (
        <fieldset className="menus">
          <legend>Menus shown</legend>
          {OPTIONAL.map((category) => (
            <label key={category}>
              <input type="checkbox" checked={!hidden.includes(category)}
                onChange={(e) => setHidden((h) => (e.target.checked ? h.filter((x) => x !== category) : [...h, category]))} />
              {category}
            </label>
          ))}
          <p>Hidden tools are still found by the filter and by Find.</p>
          <p>Drag a tool or a menu heading up or down, or press Alt and an arrow key, to change the order.</p>
          {Object.keys(order).length > 0 && <button type="button" className="link" onClick={() => setOrder({})}>Usual order</button>}
        </fieldset>
      )}
      <div>
        <button type="button" className="link" onClick={() => setCollapsed(allClosed ? [] : CATEGORIES)}>
          {allClosed ? 'Expand all' : 'Collapse all'}
        </button>
        {hidden.length > 0 && query === '' && <button type="button" className="link" onClick={() => setSettings(true)}>{hidden.length} hidden</button>}
      </div>
      {menus.map((category) => {
        const found = matches.filter((i) => i.category === category)
        // while filtering, the best matches come first
        const list = query === '' ? inOwnOrder(found, order[category]) : found
        const movable = (what: string | null) => query === '' && !!what && list.some((i) => i.what === what)
        // a filter looks everywhere, so that a hidden tool is not taken for a missing one
        if (!list.length || (query === '' && hidden.includes(category))) return null
        // while filtering, every section with a match is shown
        const open = query !== '' || !collapsed.includes(category)
        const shown = menus.filter((c) => matches.some((i) => i.category === c) && !hidden.includes(c))
        return (
          <div
            key={category}
            data-menu={category}
            className={over === `${MENUS}:${category}` && menu !== category ? 'drop-here' : undefined}
            onDragOver={(e) => { if (menu) { e.preventDefault(); setOver(`${MENUS}:${category}`) } }}
            onDrop={(e) => { if (menu) { e.preventDefault(); placeMenu(menu, category) } setOver(null) }}
          >
            <h2>
              <button type="button" className="section" aria-expanded={open} disabled={query !== ''} onClick={() => toggle(category)}
                draggable={query === ''}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', category); setMenu(category) }}
                onDragEnd={() => { setMenu(null); setOver(null) }}
                onKeyDown={(e) => {
                  const at = shown.indexOf(category)
                  const next = e.altKey && e.key === 'ArrowUp' ? shown[at - 1] : e.altKey && e.key === 'ArrowDown' ? shown[at + 1] : undefined
                  if (next && query === '') { e.preventDefault(); placeMenu(category, next) }
                }}>
                <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                {category}
                <small>{list.length}</small>
              </button>
            </h2>
            {open && (
              <ul>
                {list.map((item, at) => {
                  const disabled = present.includes(item.what)
                  return (
                    <li
                      key={item.what}
                      className={over === item.what && dragged !== item.what ? 'drop-here' : undefined}
                      onDragOver={(e) => { if (movable(dragged)) { e.preventDefault(); setOver(item.what) } }}
                      onDrop={(e) => { if (movable(dragged)) { e.preventDefault(); place(category, dragged!, item.what) } setOver(null) }}
                    >
                      <button
                        type="button"
                        className="item"
                        disabled={disabled}
                        draggable={!disabled}
                        data-add={item.what}
                        onDragStart={(e) => { e.dataTransfer.setData(DRAG, item.what); setDragged(item.what) }}
                        onDragEnd={() => { setDragged(null); setOver(null) }}
                        onKeyDown={(e) => {
                          const next = e.altKey && e.key === 'ArrowUp' ? list[at - 1] : e.altKey && e.key === 'ArrowDown' ? list[at + 1] : undefined
                          if (next && query === '') { e.preventDefault(); place(category, item.what, next.what) }
                        }}
                        onClick={() => onAdd(item.what)}
                      >
                        <strong>{item.label}</strong>
                        <span>{item.summary}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        )
      })}
      <div className="get-skill">
        <button type="button" className="request" onClick={onGetSkill} title="Let an AI assistant build pipelines with this builder">Get Skill</button>
      </div>
    </nav>
  )
}
