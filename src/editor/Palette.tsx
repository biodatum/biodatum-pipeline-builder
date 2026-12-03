import { useEffect, useState } from 'react'
import { CATEGORIES, search } from './items.ts'

export const DRAG = 'application/x-pipeline-node'
const STORE = 'biodatum-pipeline-builder:collapsed'

// Which headings are closed is a convenience of this browser; the list works without storage.
function restore(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORE) ?? '[]')
    return Array.isArray(saved) ? saved.filter((c) => CATEGORIES.includes(c)) : []
  } catch {
    return []
  }
}

export function Palette({ hasSamples, onAdd }: { hasSamples: boolean; onAdd: (what: string) => void }) {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<string[]>(restore)
  useEffect(() => { try { localStorage.setItem(STORE, JSON.stringify(collapsed)) } catch { /* not saved */ } }, [collapsed])

  const matches = search(query)
  const toggle = (category: string) => setCollapsed((c) => (c.includes(category) ? c.filter((x) => x !== category) : [...c, category]))
  const allClosed = collapsed.length === CATEGORIES.length

  return (
    <nav aria-label="Steps">
      <input type="search" placeholder="Filter tools" aria-label="Filter tools" value={query} onChange={(e) => setQuery(e.target.value)} />
      <button type="button" className="link" onClick={() => setCollapsed(allClosed ? [] : CATEGORIES)}>
        {allClosed ? 'Expand all' : 'Collapse all'}
      </button>
      {CATEGORIES.map((category) => {
        const list = matches.filter((i) => i.category === category)
        if (!list.length) return null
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
                  const disabled = item.what === 'samples' && hasSamples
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
    </nav>
  )
}
