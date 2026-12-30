// What can be added to a pipeline: the two kinds of input and the tools of the catalogue.
import { catalogue } from './data.ts'

export interface Item { what: string; label: string; summary: string; category: string; keywords: string }

export const CATEGORIES = ['Inputs', 'Reads', 'Alignment', 'Variants', 'Assembly', 'Quality control', 'Reference']

export const ITEMS: Item[] = [
  { what: 'samples', label: 'Samplesheet', summary: 'One row per sample', category: 'Inputs', keywords: 'input csv' },
  { what: 'public', label: 'Public reads (region)', summary: 'A slice of a public human genome', category: 'Inputs', keywords: 'input test data giab hg002 download' },
  { what: 'reference', label: 'Reference file', summary: 'One file used for all samples', category: 'Inputs', keywords: 'input genome fasta' },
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
