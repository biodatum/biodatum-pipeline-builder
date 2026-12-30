// A new GitHub issue that asks for a pipeline, filled in with the one on the canvas. Nothing is sent until the user opens it,
// and nothing is public until the user submits it on GitHub.
import { REPO, SITE } from '../generator/about.ts'
import { withDrafts } from '../generator/catalogue.ts'
import type { Catalogue, Graph } from '../generator/types.ts'
import { shareLink } from './share.ts'

/** GitHub refuses longer addresses; with room to spare. */
const LONGEST = 7000

const QUESTIONS = `### What should the pipeline do?


### Input data
(for example: paired-end short reads, long reads, an assembly; organism; approximate size)

### Expected results


### Workflow manager
(Nextflow, Snakemake or either)
`

const NOTE = '**This issue is public. Do not include sample names, patient information, file paths or any private data.**'

// What people typed goes into a code block, where GitHub neither notifies anyone nor renders links.
const block = (lines: string[]) => ['```', ...lines.map((line) => line.replaceAll('`', "'").replace(/[\r\n\u2028\u2029]+/g, ' ')), '```'].join('\n')

/** The pipeline in words: its inputs, steps and connections, and what the draft tools would have to do. */
export function summary(graph: Graph, catalogue: Catalogue): string[] {
  const known = withDrafts(catalogue, graph)
  const drafts = (graph.drafts ?? []).filter((d) => known[d.id]?.draft)
  return [
    `name: ${graph.name}`,
    ...(graph.description ? [`description: ${graph.description}`] : []),
    'steps:',
    ...graph.nodes.map((n) => {
      if (n.type === 'samples') return `  ${n.id}: samplesheet (${n.columns.join(', ')})`
      if (n.type === 'reference') return `  ${n.id}: reference file (${n.dataType})`
      if (n.type === 'public') return `  ${n.id}: public reads (${n.dataset} ${n.region})`
      if (n.type === 'for') return `  ${n.id}: FOR each of ${n.items.join(', ')}`
      if (n.type === 'if') return `  ${n.id}: IF a file is given`
      if (n.type === 'product') return `  ${n.id}: × (every combination)`
      if (n.type === 'files') return `  ${n.id}: set of files (${n.dataType})`
      return `  ${n.id}${n.parent ? ` (inside ${n.parent})` : ''}: ${n.module}${known[n.module]?.draft ? ' (missing tool)' : ''}${n.args ? `, extra arguments: ${n.args}` : ''}`
    }),
    'connections:',
    ...graph.edges.map((e) => `  ${e.from} -> ${e.to}`),
    ...(drafts.length ? ['missing tools:', ...drafts.map((d) =>
      `  ${d.id} (${d.label}): ${d.summary} [in: ${d.inputs.map((i) => `${i.id} ${i.accepts.join('|')}`).join(', ')}; out: ${d.outputs.map((o) => `${o.id} ${o.type}`).join(', ')}]`)] : []),
  ]
}

export interface Request {
  url: string
  /** What the issue starts with, to show before GitHub is opened. */
  body: string
  /** False if the pipeline is too large for the address and has to be attached by hand. */
  linked: boolean
}

export function pipelineRequest(graph: Graph, catalogue: Catalogue): Request {
  const empty = !graph.nodes.length
  const title = empty ? 'Pipeline request: ' : `Pipeline request: ${graph.name}`
  const address = (body: string) => `${REPO}/issues/new?${new URLSearchParams({ title, body })}`
  const withPipeline = (pipeline: string) => `${NOTE}\n\n${QUESTIONS}\n${pipeline}`
  if (empty) {
    const body = withPipeline('### Steps and tools\n(the tools you use now or would like to see, in order)\n')
    return { url: address(body), body, linked: false }
  }
  // positions on the canvas are not needed and only make the link longer
  const link = shareLink({ ...graph, layout: undefined }, `${SITE}/`)
  const text = `### Pipeline\n${block(summary(graph, catalogue))}\n`
  const linked = withPipeline(`${text}\n[Open it in the builder](${link})\n`)
  if (address(linked).length <= LONGEST) return { url: address(linked), body: linked, linked: true }
  const attach = withPipeline('### Pipeline\nToo large for this link: save it in the builder and drag the .graph.json file into this text.\n')
  return { url: address(attach), body: attach, linked: false }
}

export const EMAIL = 'info@biodatum.io'
/** Many email programs cut off or refuse longer links. */
const LONGEST_MAIL = 1900

export interface Mail {
  url: string
  body: string
  /** True if the saved pipeline file has to be attached, because it did not fit. */
  attach: boolean
}

/** The same request as an email: private, plain text, and short enough for an email program. */
export function emailRequest(graph: Graph, catalogue: Catalogue): Mail {
  const empty = !graph.nodes.length
  const subject = empty ? 'Pipeline request' : `Pipeline request: ${graph.name}`
  const address = (body: string) => `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replaceAll('\n', '\r\n'))}`
  const start = 'Please do not include sample names, patient information, file paths or other private data.\n\n' +
    'What should the pipeline do?\n\n\nInput data:\n\n\nExpected results:\n\n\nWorkflow manager (Nextflow, Snakemake or either):\n\n'
  const mail = (rest: string, attach = false): Mail => ({ url: address(start + rest), body: start + rest, attach })
  if (empty) return mail('Steps and tools:\n')
  const link = `Open it in the builder:\n${shareLink({ ...graph, layout: undefined }, `${SITE}/`)}\n`
  // the link holds the whole pipeline, so the description in words is the first thing to leave out
  for (const rest of [`Pipeline:\n${summary(graph, catalogue).join('\n')}\n\n${link}`, link])
    if (address(start + rest).length <= LONGEST_MAIL) return mail(rest)
  return mail('This pipeline is too large for the link: please save it in the builder (disk button) and attach the .graph.json file.\n', true)
}
