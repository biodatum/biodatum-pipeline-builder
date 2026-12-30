import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { Port } from './model.ts'

export type ViewData = { title: string; subtitle: string; kind: string; draft?: boolean; inputs: Port[]; outputs: Port[]; problems: string[]; learn?: string }
export type ViewNode = Node<ViewData, 'step'>

export const typeColor = (type: string): string =>
  ({ reads: '#0f766e', long_reads: '#7c3aed', assembly: '#b45309', gvcf: '#15803d', long_bam: '#7c3aed', fasta: '#b45309', bam: '#2563eb', bai: '#60a5fa', report: '#be123c', vcf: '#15803d' })[type] ?? '#64748b'

/** Graduation hat linking to the tool's page on learn.biodatum.io. */
function Learn({ url, tool }: { url: string; tool: string }) {
  const label = `Learn this tool: ${tool}`
  return (
    <a className="learn nodrag nopan" href={url} target="_blank" rel="noopener noreferrer" title={label} aria-label={label} onClick={(e) => e.stopPropagation()}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M2 9l10-5 10 5-10 5z" />
        <path d="M6 11v5c3.5 3 8.5 3 12 0v-5" />
        <path d="M22 9v6" />
      </svg>
    </a>
  )
}

function Row({ port, side, node }: { port: Port; side: 'in' | 'out'; node: string }) {
  const input = side === 'in'
  const label = `${node}.${port.name}`
  // IF and × take any type, which is shown by the neutral colour
  const type = port.types[0] === '*' ? undefined : port.types[0]
  return (
    <div className={`port port-${side}`} title={port.types[0] === '*' ? 'any type' : port.types.join(' or ')}>
      <Handle
        id={port.name}
        type={input ? 'target' : 'source'}
        position={input ? Position.Left : Position.Right}
        style={{ background: typeColor(type ?? '') }}
        data-port={`${side}:${label}`}
        aria-label={`${input ? 'Input' : 'Output'} ${label}`}
      />
      <span>{port.name}</span>
      {input && port.optional && <em>optional</em>}
      {input && port.collect && <em>many</em>}
    </div>
  )
}

export function NodeView({ id, data, selected }: NodeProps<ViewNode>) {
  const state = `${selected ? ' selected' : ''}${data.problems.length ? ' has-problem' : ''}`
  if (data.kind === 'for') {
    return (
      <div className={`loop${state}`} data-node={id}>
        <header><strong>FOR each {id}</strong><span>{data.subtitle}</span></header>
      </div>
    )
  }
  if (data.kind === 'product') {
    return (
      <div className={`product${state}`} data-node={id} title="Cartesian product: every item of a with every item of b">
        <b aria-hidden="true">×</b>
        <div>
          {data.inputs.map((p) => <Row key={`i-${p.name}`} port={p} side="in" node={id} />)}
          {data.outputs.map((p) => <Row key={`o-${p.name}`} port={p} side="out" node={id} />)}
        </div>
      </div>
    )
  }
  return (
    <div className={`step step-${data.kind}${selected ? ' selected' : ''}${data.problems.length ? ' has-problem' : ''}${data.draft ? ' step-draft' : ''}`} data-node={id}>
      <header>
        <strong>{id}</strong>
        {data.draft && <b className="draft-badge" title="Not released yet">draft</b>}
        <span className="tool">
          <span>{data.title}</span>
          {data.learn && <Learn url={data.learn} tool={data.title} />}
        </span>
      </header>
      {data.subtitle && <p>{data.subtitle}</p>}
      {data.inputs.map((p) => <Row key={`i-${p.name}`} port={p} side="in" node={id} />)}
      {data.outputs.map((p) => <Row key={`o-${p.name}`} port={p} side="out" node={id} />)}
    </div>
  )
}
