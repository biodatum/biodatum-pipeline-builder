// Identifies the code of a pipeline, so that "Tested" is only shown for code that has actually run.
import { generate } from './generate.ts'
import type { Catalogue, Graph, Sources, TestData } from './types.ts'

/** A successful end-to-end run of exactly this code on the test data. */
export interface TestRecord { template: string; date: string; nextflow: string; installer: string; profile: string; tasks: number }

/** Everything that affects execution. Name, description, canvas positions and the README do not. */
export function fingerprint(graph: Graph, catalogue: Catalogue, sources: Sources, testData: TestData): string {
  const { files } = generate({ ...graph, name: 'pipeline', description: '' }, catalogue, sources, testData)
  const text = Object.keys(files)
    .filter((path) => path !== 'README.md' && path !== 'pipeline.graph.json')
    .sort()
    .map((path) => `${path}\0${files[path]}\0`)
    .join('')
  let hash = 0xcbf29ce484222325n // FNV-1a, 64 bit
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0')
}
