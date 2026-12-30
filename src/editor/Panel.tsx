import { useEffect, useState } from 'react'
import { inOrder } from '../generator/commands.ts'
import { DATASETS, MAX_REGION, fractionError, regionError } from '../generator/public.ts'
import { withDrafts } from '../generator/catalogue.ts'
import type { Column, Graph, GraphNode } from '../generator/types.ts'
import { ITEM } from '../generator/flow.ts'
import { CommandLine } from './CommandLine.tsx'
import { catalogue } from './data.ts'
import { Methods } from './Methods.tsx'
import * as model from './model.ts'
import { Settings } from './Settings.tsx'

/** Text field that commits on Enter or when it loses focus. */
export function Field({ label, value, onCommit, hint }: { label: string; value: string; onCommit: (v: string) => string | null | void; hint?: string }) {
  const [draft, setDraft] = useState(value)
  const [error, setError] = useState('')
  useEffect(() => { setDraft(value); setError('') }, [value])
  const commit = () => { if (draft !== value) setError(onCommit(draft) || '') }
  return (
    <label className="field">
      <span>{label}</span>
      <input value={draft} aria-label={label} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      {error ? <small className="error">{error}</small> : hint && <small>{hint}</small>}
    </label>
  )
}

const HEADINGS: Record<string, string> = { samples: 'Samplesheet', public: 'Public reads (region)', reference: 'Reference file', files: 'Set of files', for: 'FOR each', if: 'IF / ELSE', product: '× Product' }

interface Props {
  graph: Graph
  node: GraphNode | undefined
  onChange: (graph: Graph) => void
  onSelect: (id: string | null) => void
}

export function Panel({ graph, node, onChange, onSelect }: Props) {
  if (!node) {
    return (
      <section>
        <h2>Pipeline</h2>
        {graph.drafts?.length ? <p className="draft-note">Uses draft tools that are not released yet: {graph.drafts.map((d) => d.label).join(', ')}. You can view, change and share it, but not download it.</p> : null}
        <Field label="Name" value={graph.name} onCommit={(name) => onChange({ ...graph, name })} hint="Letters, digits, - and _" />
        <Field label="Description" value={graph.description ?? ''} onCommit={(description) => onChange({ ...graph, description })} />
        <p className="muted">Select a step to change it. Click a dot, then another, to connect them, or drag between them. Press Delete to remove a selected step or connection.</p>
        <Methods graph={graph} nodes={inOrder(graph).filter((n) => n.type === 'module')} />
        <CommandLine graph={graph} />
      </section>
    )
  }
  const known = withDrafts(catalogue, graph)
  const update = (next: GraphNode) => onChange(model.updateNode(graph, known, next))
  const spec = node.type === 'module' ? known[node.module] : undefined
  return (
    <section>
      <h2>{spec?.label ?? HEADINGS[node.type]}</h2>
      <Field
        label="Step name"
        value={node.id}
        hint="Used for output folder names"
        onCommit={(to) => {
          const result = model.renameNode(graph, node.id, to)
          if (typeof result === 'string') return result
          onChange(result)
          onSelect(to)
        }}
      />
      {spec && <p className="muted">{spec.summary}. <code>{spec.id}</code></p>}
      {spec && node.type === 'module' && (
        <>
          {graph.nodes.some((n) => n.type === 'for') && (
            <label className="field">
              <span>Repeat inside</span>
              <select aria-label="Repeat inside" value={node.parent ?? ''} onChange={(e) => onChange(model.setParent(graph, node.id, e.target.value || undefined))}>
                <option value="">no box</option>
                {graph.nodes.filter((n) => n.type === 'for').map((n) => <option key={n.id} value={n.id}>FOR each {n.id}</option>)}
              </select>
              <small>Or drop the step onto a box.</small>
            </label>
          )}
          {spec.draft
            ? <p className="draft-note">Draft tool: not released yet. It can be drawn and connected, but no code can be made from a pipeline that uses it.</p>
            : <Settings key={node.id} spec={spec} node={node} onChange={update} />}
          <Methods graph={graph} nodes={[node]} />
          {!spec.draft && <CommandLine graph={graph} node={node.id} />}
        </>
      )}
      {node.type === 'samples' && (
        <fieldset>
          <legend>Columns in the samplesheet</legend>
          {model.COLUMNS.map((column) => (
            <label key={column} className="check">
              <input
                type="checkbox"
                checked={node.columns.includes(column)}
                onChange={(e) => {
                  const columns = model.COLUMNS.filter((c: Column) => (c === column ? e.target.checked : node.columns.includes(c)))
                  if (columns.length) update({ ...node, columns })
                }}
              />
              {column}
            </label>
          ))}
        </fieldset>
      )}
      {node.type === 'public' && (
        <>
          <p className="muted">{DATASETS[node.dataset].label}. The pipeline downloads only this region, with the chromosome’s reference sequence and the variants known to be true there.</p>
          <Field
            label="Region"
            value={node.region}
            hint={`For example chr20:10000000-10200000, at most ${MAX_REGION / 1e6} Mb`}
            onCommit={(text) => {
              const region = text.replaceAll(',', '').trim()
              const error = regionError(region)
              if (error) return error
              update({ ...node, region })
            }}
          />
          <Field
            label="Fraction of read pairs to keep"
            value={String(node.fraction)}
            hint="1 keeps all (about 60x); 0.5 is about 30x"
            onCommit={(text) => {
              const fraction = Number(text)
              const error = fractionError(fraction)
              if (error) return error
              update({ ...node, fraction })
            }}
          />
          <p className="muted">
            Public data from <a href="https://registry.opendata.aws/giab/" target="_blank" rel="noopener noreferrer">Genome in a Bottle</a>: cite them if you publish.
            These reads were already aligned to the region once, so they map better than real data would.
          </p>
          <CommandLine graph={graph} node={node.id} />
        </>
      )}
      {node.type === 'for' && (
        <>
          <p className="muted">The steps in the box run once for each item. A result leaving the box goes to a step that takes many files, which joins the parts.</p>
          <Field
            label="Items"
            value={node.items.join(', ')}
            hint="For example chromosome names; can be changed when the pipeline starts"
            onCommit={(text) => {
              const items = text.split(',').map((i) => i.trim()).filter(Boolean)
              if (!items.length || items.some((i) => !ITEM.test(i))) return 'Use names of letters, digits and "_", separated by commas.'
              update({ ...node, items })
            }}
          />
        </>
      )}
      {node.type === 'if' && <p className="muted">Data goes to <code>yes</code> if the file connected to <code>given</code> is provided when the pipeline starts, otherwise to <code>no</code>. Both may lead into the same input.</p>}
      {node.type === 'product' && <p className="muted">Every item of <code>a</code> is paired with every item of <code>b</code>, for example each sample with each file of a set.</p>}
      {node.type === 'files' && (
        <>
          <label className="field">
            <span>File type</span>
            <select value={node.dataType} aria-label="File type" onChange={(e) => update({ ...node, dataType: e.target.value })}>
              {model.referenceTypes(catalogue).map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <Field label="Parameter name" value={node.param} hint="Given on the command line as --name '<pattern>'" onCommit={(param) => update({ ...node, param })} />
        </>
      )}
      {node.type === 'reference' && (
        <>
          <label className="field">
            <span>File type</span>
            <select value={node.dataType} aria-label="File type" onChange={(e) => update({ ...node, dataType: e.target.value })}>
              {model.referenceTypes(catalogue).map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <Field label="Parameter name" value={node.param} hint="Given on the command line as --name <file>" onCommit={(param) => update({ ...node, param })} />
        </>
      )}
      <button type="button" className="danger" onClick={() => { onChange(model.removeNode(graph, catalogue, node.id)); onSelect(null) }}>Remove step</button>
    </section>
  )
}
