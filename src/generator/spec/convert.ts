// Graphs saved before spec/tools became the only definition name tools as "nf-core/..." and "biodatum/..."; they stay openable.
import { asCatalogue, withDrafts } from '../catalogue.ts'
import type { Graph } from '../types.ts'
import type { Tools } from './plan.ts'

/** Former name -> tool in spec/tools, and the inputs of the former tool that no longer exist. */
export const FORMER: Record<string, { tool: string; unused: string[] }> = {
  'nf-core/fastp': { tool: 'fastp', unused: [] },
  'nf-core/bwa/mem': { tool: 'bwa_mem', unused: ['fasta'] }, // used by the nf-core module for CRAM output only
  'nf-core/multiqc': { tool: 'multiqc', unused: [] },
  'nf-core/fastqc': { tool: 'fastqc', unused: [] },
  'nf-core/bwa/index': { tool: 'bwa_index', unused: [] },
  'nf-core/samtools/faidx': { tool: 'samtools_faidx', unused: ['fai'] },
  'nf-core/samtools/index': { tool: 'samtools_index', unused: [] },
  'nf-core/samtools/flagstat': { tool: 'samtools_flagstat', unused: [] },
  'nf-core/gatk4/createsequencedictionary': { tool: 'gatk4_dict', unused: [] },
  'nf-core/gatk4/haplotypecaller': { tool: 'gatk4_haplotypecaller', unused: [] },
  'nf-core/picard/markduplicates': { tool: 'picard_markduplicates', unused: ['fasta', 'fai'] }, // CRAM input only
  'nf-core/mosdepth': { tool: 'mosdepth', unused: ['fasta'] }, // CRAM input only
  'nf-core/chopper': { tool: 'chopper', unused: [] },
  'nf-core/nanoplot': { tool: 'nanoplot', unused: [] },
  'nf-core/yak/count': { tool: 'yak_count', unused: [] },
  'biodatum/yak/qv': { tool: 'yak_qv', unused: [] },
  'biodatum/inspector': { tool: 'inspector', unused: [] },
  'biodatum/craq': { tool: 'craq', unused: [] },
}

/** The graph with today's tool names. */
export function upgrade(graph: Graph): Graph {
  const former = (module: string) => (Object.hasOwn(FORMER, module) ? FORMER[module] : undefined)
  const modules = graph.nodes.filter((n) => n.type === 'module')
  if (!modules.some((n) => former(n.module))) return graph
  const unused = new Set(modules.flatMap((n) => (former(n.module)?.unused ?? []).map((port) => `${n.id}.${port}`)))
  const edges = graph.edges.filter((e) => !unused.has(e.to))
  // an input file that only fed an unused port is not asked for
  const dropped = new Set(graph.edges.filter((e) => unused.has(e.to)).map((e) => e.from.split('.')[0]))
  const still = new Set(edges.map((e) => e.from.split('.')[0]))
  const nodes = graph.nodes
    .filter((n) => !(n.type === 'reference' && dropped.has(n.id) && !still.has(n.id)))
    .map((n) => (n.type === 'module' && former(n.module) ? { ...n, module: former(n.module)!.tool } : n))
  return { ...graph, nodes, edges }
}

/** The graph as the generators take it, or why no code can be made from it. */
export function toSpecGraph(graph: Graph, tools: Tools): { graph: Graph } | { reason: string } {
  const next = upgrade(graph)
  const known = withDrafts(asCatalogue(tools), next)
  const used = [...new Set(next.nodes.flatMap((n) => (n.type === 'module' ? [n.module] : [])))]
  const drafts = used.filter((m) => known[m]?.draft)
  if (drafts.length) return { reason: `draft tools, not released yet: ${drafts.join(', ')}` }
  const unknown = used.filter((m) => !Object.hasOwn(known, m))
  if (unknown.length) return { reason: `unknown tools: ${unknown.join(', ')}` }
  return { graph: next }
}
