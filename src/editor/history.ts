import { useCallback, useState } from 'react'

const LIMIT = 100
interface History<T> { past: T[]; present: T; future: T[] }

/** State with undo and redo. Changes that leave the value as it was are not recorded. */
export function useHistory<T>(initial: () => T) {
  const [state, setState] = useState<History<T>>(() => ({ past: [], present: initial(), future: [] }))
  const set = useCallback((update: T | ((value: T) => T)) => {
    setState((h) => {
      const next = typeof update === 'function' ? (update as (value: T) => T)(h.present) : update
      if (JSON.stringify(next) === JSON.stringify(h.present)) return h
      return { past: [...h.past, h.present].slice(-LIMIT), present: next, future: [] }
    })
  }, [])
  const undo = useCallback(() => {
    setState((h) => (h.past.length ? { past: h.past.slice(0, -1), present: h.past.at(-1)!, future: [h.present, ...h.future] } : h))
  }, [])
  const redo = useCallback(() => {
    setState((h) => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h))
  }, [])
  return { value: state.present, set, undo, redo, canUndo: state.past.length > 0, canRedo: state.future.length > 0 }
}
