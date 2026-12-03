import { useEffect, useState } from 'react'

const STORE = 'biodatum-pipeline-builder:panel-width'
export const PANEL_DEFAULT = 288
const MIN = 240
const largest = () => Math.max(MIN, Math.min(720, Math.round(window.innerWidth * 0.6)))
const clamp = (width: number) => Math.min(largest(), Math.max(MIN, Math.round(width)))

// The width is a convenience of this browser; resizing works without storage.
function restore(): number {
  try {
    const saved = Number(localStorage.getItem(STORE))
    return saved ? clamp(saved) : PANEL_DEFAULT
  } catch {
    return PANEL_DEFAULT
  }
}

export function usePanelWidth() {
  const [width, setWidth] = useState(restore)
  useEffect(() => { try { localStorage.setItem(STORE, String(width)) } catch { /* not saved */ } }, [width])
  return [width, (next: number) => setWidth(clamp(next))] as const
}

/** The left edge of the right panel: drag it, use the arrow keys, or double-click to reset. */
export function Resizer({ width, onResize }: { width: number; onResize: (width: number) => void }) {
  return (
    <div
      className="resizer"
      role="separator"
      aria-label="Panel width"
      aria-orientation="vertical"
      aria-valuenow={width}
      aria-valuemin={MIN}
      aria-valuemax={largest()}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId) }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onResize(window.innerWidth - e.clientX) }}
      onDoubleClick={() => onResize(PANEL_DEFAULT)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        onResize(width + (e.key === 'ArrowLeft' ? 20 : -20))
      }}
    />
  )
}
