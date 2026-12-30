// The order the user gave the tools in the left panel.
import type { Item } from './items.ts'

/** `list` in the order the user chose; what they never moved keeps its usual place after that. */
export function inOwnOrder(list: Item[], order: string[] = []): Item[] {
  const at = (i: Item) => (order.includes(i.what) ? order.indexOf(i.what) : order.length)
  return [...list].sort((a, b) => at(a) - at(b))
}

/** The names of a category after `what` was moved to where `target` is. */
export function movedTo(names: string[], what: string, target: string): string[] {
  const from = names.indexOf(what)
  const to = names.indexOf(target)
  if (from < 0 || to < 0 || from === to) return names
  const next = names.filter((n) => n !== what)
  next.splice(to, 0, what)
  return next
}
