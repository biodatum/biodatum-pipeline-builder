// Fuzzy matching for the workflow search: parts of words, letters left out of a name, and one typo.

/** Are the letters of the word found in this order in the text? */
function inOrder(word: string, text: string): boolean {
  let at = 0
  for (const letter of text) if (letter === word[at]) at++
  return at === word.length
}

/** One letter added, missing, wrong or swapped with its neighbour. */
function oneTypo(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const rest = (x: number, y: number) => a.slice(i + x) === b.slice(i + y)
  return rest(1, 1) || rest(1, 0) || rest(0, 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && rest(2, 2))
}

/** How well one word of a query fits: 0 is best, undefined not at all. */
function cost(word: string, name: string, other: string): number | undefined {
  if (name.includes(word)) return 0
  if (other.includes(word)) return 1
  // letters left out: only in the name, a long text would contain almost anything
  if (word.length > 1 && inOrder(word, name)) return 2
  // a typo, against whole words or their beginnings
  if (word.length > 3 && `${name} ${other}`.split(/[^a-z0-9]+/).some((w) => oneTypo(word, w) || oneTypo(word, w.slice(0, word.length)))) return 3
  return undefined
}

/** The entries that fit every word of the query, best first; all of them for an empty query. */
export function fuzzy<T>(entries: T[], query: string, texts: (entry: T) => [name: string, other: string]): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return entries
    .flatMap((entry, at) => {
      const [name, other] = texts(entry).map((t) => t.toLowerCase())
      const costs = words.map((w) => cost(w, name, other))
      return costs.includes(undefined) ? [] : [{ entry, at, total: (costs as number[]).reduce((a, b) => a + b, 0) }]
    })
    .sort((a, b) => a.total - b.total || a.at - b.at)
    .map((found) => found.entry)
}
