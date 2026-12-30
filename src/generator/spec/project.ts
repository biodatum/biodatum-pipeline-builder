// The downloadable project of the generators reading spec/tools; used by the editor and the tests.
import { generatedBy, type Revision } from '../about.ts'
import { addDisclaimer } from '../disclaimer.ts'
import { embedGraph } from '../marker.ts'
import type { Graph, TestData } from '../types.ts'
import { testSet } from './test.ts'
import { toSpecGraph } from './convert.ts'
import { nextflow } from './nextflow.ts'
import { plan, type Tools } from './plan.ts'
import { snakemake } from './snakemake.ts'

export type Manager = 'nextflow' | 'snakemake'
export const MANAGERS: Record<Manager, string> = { nextflow: 'Nextflow', snakemake: 'Snakemake' }
/** The file shown in the code view. */
export const MAIN_FILE: Record<Manager, string> = { nextflow: 'main.nf', snakemake: 'Snakefile' }

/** Files of the project for an editor graph; throws if the graph cannot be built (see toSpecGraph). */
export interface Resources {
  tools: Tools
  testData: TestData
  /** environment.yml of the downloader (spec/fetch). */
  fetchEnvironment: string
}

export function specProject(manager: Manager, graph: Graph, { tools, testData, fetchEnvironment }: Resources, revision: Revision): Record<string, string> {
  const converted = toSpecGraph(graph, tools)
  if ('reason' in converted) throw new Error(converted.reason)
  const planned = plan(converted.graph, tools)
  const test = testSet(planned, testData)
  const files = manager === 'nextflow' ? nextflow(planned, test) : snakemake(planned, test, fetchEnvironment)
  files['README.md'] += generatedBy(revision)
  const marked = addDisclaimer(files)
  // the editor's own graph, so that the pipeline can be opened again
  marked['pipeline.graph.json'] = JSON.stringify({ ...graph, layout: undefined }, null, 2) + '\n'
  return embedGraph(marked, marked['pipeline.graph.json'])
}
