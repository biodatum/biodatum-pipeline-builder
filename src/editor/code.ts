// Highlighting and section lookup for the generated main.nf or Snakefile; no UI.
import type { GraphNode } from '../generator/types.ts'

export type Kind = 'comment' | 'string' | 'keyword' | 'process' | 'channel' | 'method' | 'number' | ''
export interface Token { text: string; kind: Kind }

// Enough for the Groovy and Python the generators write: one line at a time, no multi-line strings or block comments.
const KINDS: Kind[] = ['comment', 'string', 'keyword', 'process', 'channel', 'method', 'number']
const PATTERN = /(\/\/.*$|^\s*#.*$)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(include|workflow|from|if|def|as|new|true|false|null|error|rule|import|for|in|raise|not|lambda)\b|\b([A-Z][A-Z0-9_]{2,})\b|(\bparams\.\w+|\bch_\w+|\bchannel\b)|((?<=\.)[a-zA-Z]\w*(?=\s*[({]))|\b(\d+)\b/g

export function highlight(line: string): Token[] {
  const tokens: Token[] = []
  let done = 0
  for (const match of line.matchAll(PATTERN)) {
    if (match.index > done) tokens.push({ text: line.slice(done, match.index), kind: '' })
    tokens.push({ text: match[0], kind: KINDS[match.slice(1).findIndex((g) => g !== undefined)] })
    done = match.index + match[0].length
  }
  if (done < line.length) tokens.push({ text: line.slice(done), kind: '' })
  return tokens
}

/** First and last line (counted from 0) of the part of main.nf that belongs to a node, or null. */
export function section(code: string, node: GraphNode): [number, number] | null {
  const lines = code.split('\n')
  const find = (test: (line: string) => boolean, from = 0) => lines.findIndex((l, i) => i >= from && test(l.trim()))
  const blockEnd = (start: number) => {
    const blank = find((l) => l === '', start)
    return (blank < 0 ? lines.length : blank) - 1
  }
  // public data is fetched by several steps named after the node: from the first of them to the end of the last
  const fetching = (first: string, last: string): [number, number] | null => {
    const start = find((l) => l.startsWith(first))
    const end = lines.findLastIndex((l) => l.trim().startsWith(last))
    return start < 0 ? null : [start, blockEnd(end)]
  }
  if (lines.some((l) => l === 'rule all:')) {
    if (node.type === 'public') return fetching(`rule ${node.id}_`, `rule versions_${node.id}_`)
    const begins = node.type === 'module' ? `rule ${node.id}:` : node.type === 'reference' ? 'for key in [' : 'SAMPLES = {}'
    const start = find((l) => l.startsWith(begins))
    return start < 0 ? null : [start, blockEnd(start)]
  }
  if (node.type === 'module') {
    const start = find((l) => l.startsWith(`// ${node.id}: `))
    return start < 0 ? null : [start, blockEnd(start)]
  }
  if (node.type === 'public') return fetching(`// ${node.id}_`, `// ${node.id}_`)
  if (node.type === 'reference') {
    // a file that may be left out has no check, only the line that opens it
    const start = find((l) => l.startsWith(`if( !params.${node.param} )`) || l.startsWith(`ch_${node.param} = params.${node.param} ?`))
    return start < 0 ? null : [start, blockEnd(start)]
  }
  // the samplesheet: from its check to the last column channel, before the first step
  const start = find((l) => l.startsWith('if( !params.input )'))
  if (start < 0) return null
  let end = find((l) => l.startsWith('// '), start) - 1
  while (end > start && lines[end].trim() === '') end--
  return [start, end]
}
