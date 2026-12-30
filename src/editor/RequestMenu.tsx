import { useEffect, useRef, useState } from 'react'

/** One "Request Workflow" button that opens the two ways to send a request. */
export function RequestMenu({ onGitHub, onEmail }: { onGitHub: () => void; onEmail: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  // a click elsewhere or Escape closes it
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape)
    }
  }, [open])

  const choose = (action: () => void) => () => { setOpen(false); action() }
  return (
    <div className="requesting" ref={box}>
      <button type="button" className="request" aria-expanded={open} onClick={() => setOpen(!open)}>
        Request Workflow <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="choices">
          <button type="button" className="request" onClick={choose(onGitHub)} title="A public GitHub issue; you need a GitHub account">
            via GitHub
          </button>
          <button type="button" onClick={choose(onEmail)} title="Opens your email program with a message to info@biodatum.io">
            via Email
          </button>
        </div>
      )}
    </div>
  )
}
