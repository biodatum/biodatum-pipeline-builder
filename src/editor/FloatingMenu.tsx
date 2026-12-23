// A toolbar floating over the canvas; it can be moved by its handle so that it never has to cover a step.
import { useRef, useState, type PointerEvent, type ReactNode } from 'react'

export function FloatingMenu({ children }: { children: ReactNode }) {
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const start = useRef<{ x: number; y: number } | null>(null)
  const box = useRef<HTMLDivElement>(null)

  const move = (e: PointerEvent) => {
    if (!start.current) return
    const menu = box.current!
    const area = menu.parentElement!
    // kept inside the canvas
    const limit = (value: number, lowest: number, highest: number) => Math.max(lowest, Math.min(highest, value))
    const spare = (area.clientWidth - menu.offsetWidth) / 2
    setOffset({ x: limit(e.clientX - start.current.x, -spare, spare), y: limit(e.clientY - start.current.y, 0, area.clientHeight - menu.offsetHeight - 16) })
  }

  return (
    <div className="floating" ref={box} role="toolbar" aria-label="Pipeline menu" style={{ transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)` }}>
      <span
        className="grip"
        title="Drag to move; double-click to put back"
        aria-hidden="true"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = { x: e.clientX - offset.x, y: e.clientY - offset.y } }}
        onPointerMove={move}
        onPointerUp={() => { start.current = null }}
        onDoubleClick={() => setOffset({ x: 0, y: 0 })}
      >⠿</span>
      {children}
    </div>
  )
}
