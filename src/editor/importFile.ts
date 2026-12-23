// Reads what "Open" accepts: a saved graph or a downloaded project (.zip). Single workflow files are not accepted:
// they cannot be checked against the rest of their project.
import { strFromU8, unzipSync } from 'fflate'
import type { Manager } from '../generator/spec/project.ts'

const LARGEST_TEXT = 1_000_000
const LARGEST_ZIP = 20_000_000

export interface Imported {
  /** The graph, still unchecked. */
  data: unknown
  /** The workflow file that came with it, to see whether it was changed by hand. */
  code?: { manager: Manager; text: string }
}

export function readPipeline(name: string, bytes: Uint8Array): Imported {
  if (name.toLowerCase().endsWith('.zip')) {
    if (bytes.length > LARGEST_ZIP) throw new Error('file too large')
    // only the three files that are needed are unpacked, and only if they are small
    const files = unzipSync(bytes, { filter: (f) => /^([^/]+\/)?(pipeline\.graph\.json|main\.nf|Snakefile)$/.test(f.name) && f.originalSize <= LARGEST_TEXT })
    const find = (end: string) => Object.entries(files).find(([path]) => path === end || path.endsWith(`/${end}`))?.[1]
    const graph = find('pipeline.graph.json')
    if (!graph) throw new Error('this zip is not a project of the builder: it has no pipeline.graph.json')
    const snakefile = find('Snakefile')
    const main = snakefile ?? find('main.nf')
    const manager: Manager = snakefile ? 'snakemake' : 'nextflow'
    return { data: JSON.parse(strFromU8(graph)), ...(main ? { code: { manager, text: strFromU8(main) } } : {}) }
  }
  if (bytes.length > LARGEST_TEXT) throw new Error('file too large')
  const text = strFromU8(bytes)
  if (!text.trimStart().startsWith('{'))
    throw new Error('open a project (.zip) downloaded from the builder, or a saved .graph.json. For other pipelines, use "Request Workflow"')
  return { data: JSON.parse(text) }
}
