// Identifies the code of a pipeline, so that "Tested" is only shown for code that has actually run.
import { generate } from './generate.ts'
import { stripMarker } from './marker.ts'
import type { Catalogue, Graph, Sources, TestData } from './types.ts'

/** A successful end-to-end run of exactly this code on the test data. */
export interface TestRecord { template: string; date: string; manager: 'nextflow' | 'snakemake'; version: string; installer: string; profile: string; tasks: number }

/** Everything that affects execution. Name, description, canvas positions and the README do not. */
export function fingerprint(graph: Graph, catalogue: Catalogue, sources: Sources, testData: TestData): string {
  const { files } = generate({ ...graph, name: 'pipeline', description: '' }, catalogue, sources, testData)
  return hashOf(files)
}

/** The same for a project of the generators reading spec/tools; build it with an empty name and description. */
export const projectFingerprint = (files: Record<string, string>) => hashOf(files)

/** Not part of what runs: texts about the project, and the stored graph (also as the last line of the main file). */
function hashOf(files: Record<string, string>): string {
  const text = Object.keys(files)
    .filter((path) => !['README.md', 'DISCLAIMER.md', 'pipeline.graph.json'].includes(path))
    .sort()
    .map((path) => `${path}\0${stripMarker(files[path])}\0`)
    .join('')
  let hash = 0xcbf29ce484222325n // FNV-1a, 64 bit
  for (const byte of new TextEncoder().encode(text)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0')
}
