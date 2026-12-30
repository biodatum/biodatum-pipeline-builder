import { withDrafts } from '../generator/catalogue.ts'
import { methodsOf, type Part } from '../generator/options.ts'
import { SEED } from '../generator/public.ts'
import type { Graph, GraphNode, ModuleSpec } from '../generator/types.ts'
import { Copy } from './Copy.tsx'
import { catalogue } from './data.ts'

/** What the draft is built from, so the author knows what still needs checking. */
function covered(spec: ModuleSpec): string {
  const items = [
    'the tool and its version',
    ...(spec.options?.length ? [`these settings: ${spec.options.map((o) => o.label).join(', ')}`] : []),
    ...(spec.inputSays ? [`these optional inputs: ${Object.keys(spec.inputSays).join(', ')}`] : []),
  ]
  return items.join('; ')
}

/** Draft methods text for one step or for all of them. */
export function Methods({ graph, nodes }: { graph: Graph; nodes: GraphNode[] }) {
  const steps = nodes.flatMap((n) => (n.type === 'module' ? [n] : []))
  if (!steps.length) return null
  const known = withDrafts(catalogue, graph)
  const connected = (id: string) => new Set(graph.edges.filter((e) => e.to.startsWith(`${id}.`)).map((e) => e.to.slice(id.length + 1)))
  const paragraphs: Part[][] = steps.map((n) => methodsOf(known[n.module], n, connected(n.id)))
  // the input data, if one of these steps reads public data
  const source = graph.nodes.find((n) => n.type === 'public')
  if (source?.type === 'public' && graph.edges.some((e) => e.from.startsWith(`${source.id}.`) && steps.some((n) => e.to.startsWith(`${n.id}.`)))) {
    const part = (kind: Part['kind'], text: string): Part => ({ kind, text })
    paragraphs.unshift([
      part('text', 'Illumina reads of '), part('value', source.dataset), part('text', ' (Genome in a Bottle [citation]) aligned to GRCh38 region '), part('value', source.region),
      ...(source.fraction < 1 ? [part('text', ' were subsampled to a fraction of '), part('value', String(source.fraction)), part('text', ` (samtools, seed ${SEED}) and converted to FASTQ.`)] : [part('text', ' were converted to FASTQ.')]),
    ])
  }
  const text = paragraphs.map((p) => p.map((part) => part.text).join('')).join(' ')
  const what = steps.length === 1 ? covered(known[steps[0].module]) : 'the tool versions, the settings that have form fields and some optional inputs'
  return (
    <details className="methods">
      <summary>Methods</summary>
      <p className="scope">
        <strong>This text ONLY covers {what}. Nothing else is checked, including what extra arguments change. Modify it to match what you actually did.</strong>
      </p>
      {paragraphs.map((paragraph, i) => (
        <p key={i}>
          {paragraph.map((part, j) => (part.kind === 'text' ? part.text : <mark key={j} className={part.kind}>{part.text}</mark>))}
        </p>
      ))}
      <small>Draft text. <mark className="value">Green</mark> comes from your settings; fill in the <mark className="blank">[brackets]</mark>. Citations are not included.</small>
      <Copy text={text} label="Copy text" />
    </details>
  )
}
