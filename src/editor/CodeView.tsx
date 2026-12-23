import { useEffect, useMemo, useRef, useState } from 'react'
import type { GraphNode } from '../generator/types.ts'
import { highlight, section } from './code.ts'

const STORE = 'biodatum-pipeline-builder:code-size'
const DEFAULT = 13
const [SMALLEST, LARGEST] = [9, 24]

// The text size is a convenience of this browser; the view works without storage.
function restore(): number {
  try {
    const saved = Number(localStorage.getItem(STORE))
    return saved >= SMALLEST && saved <= LARGEST ? saved : DEFAULT
  } catch {
    return DEFAULT
  }
}

interface Props {
  code: string
  /** Name of the file shown. */
  file: string
  /** The selected node, whose part of the code is marked. */
  node: GraphNode | undefined
  /** Changes with every click on a node, so that clicking it again scrolls back. */
  jump: number
  open: boolean
  /** Draws attention to the collapsed view until it has been opened once. */
  hint: boolean
  onToggle: () => void
}

export function CodeView({ code, file, node, jump, open, hint, onToggle }: Props) {
  const [size, setSize] = useState(restore)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => { try { localStorage.setItem(STORE, String(size)) } catch { /* not saved */ } }, [size])

  const lines = useMemo(() => (code ? code.replace(/\n$/, '').split('\n').map(highlight) : []), [code])
  const range = code && node ? section(code, node) : null
  const first = range?.[0]

  useEffect(() => {
    const box = body.current
    const row = first === undefined ? null : box?.querySelector<HTMLElement>(`[data-line="${first + 1}"]`)
    // scroll only the code box, never the page
    if (box && row) box.scrollTo({ top: row.offsetTop - 8, behavior: 'smooth' })
  }, [first, jump, node?.id, open])

  const resize = (by: number) => setSize((s) => Math.min(LARGEST, Math.max(SMALLEST, s + by)))

  return (
    <section className={`code${open ? '' : ' collapsed'}${!open && hint ? ' hint' : ''}`} aria-label="Code">
      {/* the whole collapsed bar opens the view; the button in it does the same for keyboard users */}
      <div className="code-bar" role="toolbar" aria-label="Code view" onClick={open ? undefined : onToggle}>
        <button type="button" className="code-toggle" aria-expanded={open} aria-label={open ? 'Collapse code' : 'Expand code'} onClick={(e) => { e.stopPropagation(); onToggle() }}>{open ? '▾' : '▴'}</button>
        <strong>{file}</strong>
        <span className="code-where">{!open ? 'Show the code' : node && code ? (range ? `${node.id}: lines ${range[0] + 1}–${range[1] + 1}` : `${node.id} is not used in the code`) : 'Click a step to jump to its code'}</span>
        {open && (
          <>
            <button type="button" onClick={() => resize(-1)} disabled={size <= SMALLEST} aria-label="Smaller text">A−</button>
            <button type="button" onClick={() => setSize(DEFAULT)} aria-label="Reset text size">{size} px</button>
            <button type="button" onClick={() => resize(1)} disabled={size >= LARGEST} aria-label="Larger text">A+</button>
          </>
        )}
      </div>
      {open && (
        <div className="code-body" ref={body} style={{ fontSize: size }} tabIndex={0}>
          {lines.length ? (
            <ol style={{ ['--digits' as string]: String(lines.length).length }}>
              {lines.map((tokens, i) => (
                <li key={i} data-line={i + 1} className={range && i >= range[0] && i <= range[1] ? 'marked' : undefined}>
                  <span className="number" aria-hidden="true">{i + 1}</span>
                  <code>{tokens.map((t, j) => (t.kind ? <span key={j} className={`tok-${t.kind}`}>{t.text}</span> : t.text))}{'\n'}</code>
                </li>
              ))}
            </ol>
          ) : (
            <p>The code appears when the pipeline is complete: see the list on the right.</p>
          )}
        </div>
      )}
    </section>
  )
}
