// What can be added to a pipeline: the two kinds of input and the tools of the catalogue.
import { catalogue } from './data.ts'

export interface Item { what: string; label: string; summary: string; category: string; keywords: string }

export const CATEGORIES = ['Inputs', 'Flow control', 'Reads', 'Alignment', 'Variants', 'Assembly', 'Quality control', 'Reference']

export const ITEMS: Item[] = [
  { what: 'samples', label: 'Samplesheet', summary: 'One row per sample', category: 'Inputs', keywords: 'input csv' },
  { what: 'public', label: 'Public reads (region)', summary: 'A slice of a public human genome', category: 'Inputs', keywords: 'input test data giab hg002 download' },
  { what: 'reference', label: 'Reference file', summary: 'One file used for all samples', category: 'Inputs', keywords: 'input genome fasta' },
  { what: 'files', label: 'Set of files', summary: 'One run per file, e.g. region lists', category: 'Inputs', keywords: 'input pattern panel' },
  { what: 'for', label: 'FOR each', summary: 'Repeat the steps in the box', category: 'Flow control', keywords: 'loop scatter chromosome interval' },
  { what: 'if', label: 'IF / ELSE', summary: 'Branch on whether a file is given', category: 'Flow control', keywords: 'condition optional' },
  { what: 'product', label: '× Product', summary: 'Every item with every item', category: 'Flow control', keywords: 'cartesian combine cross all' },
  ...Object.values(catalogue)
    // the public data tools are added by the "Public reads" input, not one by one
    .filter((m) => m.category !== 'Public data')
    .sort((a, b) => a.label.localeCompare(b.label))
    .map((m) => ({ what: m.id, label: m.label, summary: m.summary, category: m.category, keywords: m.id })),
]

/** Items containing every word of the query; those whose name matches come first. */
export function search(query: string): Item[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const found = ITEMS.filter((i) => {
    const text = `${i.label} ${i.summary} ${i.category} ${i.keywords}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
  const rank = (i: Item) => (words.every((w) => i.label.toLowerCase().includes(w)) ? 0 : 1)
  return words.length ? found.sort((a, b) => rank(a) - rank(b)) : found
}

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
