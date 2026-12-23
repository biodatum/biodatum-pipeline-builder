import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { fuzzy } from './fuzzy.ts'

export interface Workflow { id: string; name: string; description: string; tools: string }

/** Floating list of the workflows: type to search, choose with the arrow keys, Enter loads, Escape closes. */
export function Loader({ workflows, onLoad, onClose }: { workflows: Workflow[]; onLoad: (id: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const matches = fuzzy(workflows, query, (w) => [w.name, `${w.description} ${w.tools}`])
  const active = Math.min(index, matches.length - 1)

  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }) }, [active, query])

  const close = () => {
    dialog.current?.close()
    onClose()
  }
  const choose = (id: string) => {
    close()
    onLoad(id)
  }

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (matches.length) setIndex((active + (e.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Enter' && matches[active]) {
      e.preventDefault()
      choose(matches[active].id)
    }
  }

  return (
    <dialog ref={dialog} className="finder" aria-label="Start from a workflow" onCancel={close} onClick={(e) => e.target === dialog.current && close()}>
      <div>
        <input
          autoFocus
          placeholder="Search the workflows…"
          aria-label="Search the workflows"
          role="combobox"
          aria-expanded="true"
          aria-controls="loader-list"
          aria-activedescendant={matches[active] ? `loader-${active}` : undefined}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
          onKeyDown={keys}
        />
        <ul id="loader-list" role="listbox" ref={list}>
          {matches.map((w, i) => (
            <li key={w.id} id={`loader-${i}`} data-workflow={w.id} role="option" aria-selected={i === active} onMouseMove={() => setIndex(i)} onClick={() => choose(w.id)}>
              <strong>{w.name}</strong>
              <span>{w.description}</span>
              <span className="tools">{w.tools}</span>
            </li>
          ))}
        </ul>
        {!matches.length && <p>Nothing matches “{query}”.</p>}
        <footer>↑↓ choose · Enter load · Esc close</footer>
      </div>
    </dialog>
  )
}
