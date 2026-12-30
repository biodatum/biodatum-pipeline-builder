import { useEffect, useState } from 'react'
import { CogIcon } from './Icons.tsx'
import { CATEGORIES, search } from './items.ts'

export const DRAG = 'application/x-pipeline-node'
const STORE = 'biodatum-pipeline-builder:collapsed'
const HIDDEN = 'biodatum-pipeline-builder:hidden'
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
        </fieldset>
      )}
      <div>
        <button type="button" className="link" onClick={() => setCollapsed(allClosed ? [] : CATEGORIES)}>
          {allClosed ? 'Expand all' : 'Collapse all'}
        </button>
        {hidden.length > 0 && query === '' && <button type="button" className="link" onClick={() => setSettings(true)}>{hidden.length} hidden</button>}
      </div>
      {CATEGORIES.map((category) => {
        const list = matches.filter((i) => i.category === category)
        // a filter looks everywhere, so that a hidden tool is not taken for a missing one
        if (!list.length || (query === '' && hidden.includes(category))) return null
        // while filtering, every section with a match is shown
        const open = query !== '' || !collapsed.includes(category)
        return (
          <div key={category}>
            <h2>
              <button type="button" className="section" aria-expanded={open} disabled={query !== ''} onClick={() => toggle(category)}>
                <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                {category}
                <small>{list.length}</small>
              </button>
            </h2>
            {open && (
              <ul>
                {list.map((item) => {
                  const disabled = present.includes(item.what)
                  return (
                    <li key={item.what}>
                      <button
                        type="button"
                        className="item"
                        disabled={disabled}
                        draggable={!disabled}
                        data-add={item.what}
                        onDragStart={(e) => e.dataTransfer.setData(DRAG, item.what)}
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
