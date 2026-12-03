import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { search } from './items.ts'

/** Floating search: type, choose with the arrow keys, Enter adds the step, Escape closes. */
export function Finder({ hasSamples, onAdd, onClose }: { hasSamples: boolean; onAdd: (what: string) => void; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const matches = search(query).filter((i) => !(i.what === 'samples' && hasSamples))
  const active = Math.min(index, matches.length - 1)

  // a modal <dialog> keeps the focus inside and gives it back when it closes
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal() }, [])
  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }) }, [active, query])

  // Every way of closing tells the editor at once: the dialog's own close event comes later,
  // and a shortcut pressed before it arrived would be lost.
  const close = () => {
    dialog.current?.close()
    onClose()
  }

  const choose = (what: string) => {
    close()
    onAdd(what)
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
      choose(matches[active].what)
    }
  }

  return (
    <dialog ref={dialog} className="finder" aria-label="Find a step" onCancel={close} onClick={(e) => e.target === dialog.current && close()}>
      <div>
        <input
          autoFocus
          placeholder="Find a step to add…"
          aria-label="Find a step to add"
          role="combobox"
          aria-expanded="true"
          aria-controls="finder-list"
          aria-activedescendant={matches[active] ? `finder-${active}` : undefined}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setIndex(0) }}
          onKeyDown={keys}
        />
        <ul id="finder-list" role="listbox" ref={list}>
          {matches.map((item, i) => (
            <li key={item.what} id={`finder-${i}`} role="option" aria-selected={i === active} onMouseMove={() => setIndex(i)} onClick={() => choose(item.what)}>
              <strong>{item.label}</strong>
              <span>{item.summary}</span>
              <small>{item.category}</small>
            </li>
          ))}
        </ul>
        {!matches.length && <p>Nothing matches “{query}”.</p>}
        <footer>↑↓ choose · Enter add · Esc close</footer>
      </div>
    </dialog>
  )
}
