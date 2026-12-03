import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import type { Port } from './model.ts'

export type ViewData = { title: string; subtitle: string; kind: string; inputs: Port[]; outputs: Port[]; problems: string[] }
export type ViewNode = Node<ViewData, 'step'>

export const typeColor = (type: string): string =>
  ({ reads: '#0f766e', long_reads: '#7c3aed', assembly: '#b45309', fasta: '#b45309', bam: '#2563eb', bai: '#60a5fa', report: '#be123c', vcf: '#15803d' })[type] ?? '#64748b'

function Row({ port, side, node }: { port: Port; side: 'in' | 'out'; node: string }) {
  const input = side === 'in'
  const label = `${node}.${port.name}`
  return (
    <div className={`port port-${side}`} title={port.types.join(' or ')}>
      <Handle
        id={port.name}
        type={input ? 'target' : 'source'}
        position={input ? Position.Left : Position.Right}
        style={{ background: typeColor(port.types[0]) }}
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
  return (
    <div className={`step step-${data.kind}${selected ? ' selected' : ''}${data.problems.length ? ' has-problem' : ''}`} data-node={id}>
      <header>
        <strong>{id}</strong>
        <span>{data.title}</span>
      </header>
      {data.subtitle && <p>{data.subtitle}</p>}
      {data.inputs.map((p) => <Row key={`i-${p.name}`} port={p} side="in" node={id} />)}
      {data.outputs.map((p) => <Row key={`o-${p.name}`} port={p} side="out" node={id} />)}
    </div>
  )
}
