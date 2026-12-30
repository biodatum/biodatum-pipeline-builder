// What the editor and the validator know about each tool: built from spec/tools, plus the draft tools a graph brings along.
import type { Catalogue, DraftTool, Graph, ToolInput, ToolOutput } from './types.ts'
import type { Tools } from './spec/plan.ts'

const entry = (spec: { id: string; label: string; category: string; summary: string; inputs: ToolInput[]; outputs: ToolOutput[] }) => ({
  id: spec.id, label: spec.label, category: spec.category, summary: spec.summary,
  args: [{ tuple: spec.inputs.map((i) => ({ port: i.id, accepts: i.accepts, optional: i.optional, collect: i.files === 'many', gather: i.gather })) }],
  outputs: Object.fromEntries(spec.outputs.map((o) => [o.id, o.type])),
})

/** The released tools. */
export function asCatalogue(tools: Tools): Catalogue {
  return Object.fromEntries(Object.values(tools).map(({ spec, versions }) => [spec.id, {
    ...entry(spec),
    userArgs: true,
    options: spec.options,
    perItem: !!spec.per_item,
    inputSays: Object.fromEntries(spec.inputs.filter((i) => i.says).map((i) => [i.id, i.says!])),
    version: versions[Object.keys(spec.report_versions)[0]] ?? '',
    methods: spec.methods.replace(/\{([a-z][a-z0-9_-]*)\}/g, (all, tool) => versions[tool] ?? all),
  }]))
}

const ID = /^[a-z][a-z0-9_]{0,40}$/
const TEXT = /^[^\p{Cc}\p{Cf}]*$/u
const FILES = ['one', 'reads', 'many', 'directory']

/** Checks the draft tools of a graph. They come from a file or a link, and hold names and connections only, never code. */
export function readDrafts(data: unknown): { drafts: DraftTool[]; errors: string[] } {
  const errors: string[] = []
  const drafts: DraftTool[] = []
  if (data === undefined) return { drafts, errors }
  if (!Array.isArray(data) || data.length > 30) return { drafts, errors: ['draft tools: a list of at most 30'] }
  const record = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
  const id = (v: unknown): v is string => typeof v === 'string' && ID.test(v)
  const text = (v: unknown, longest: number): v is string => typeof v === 'string' && v.length <= longest && TEXT.test(v)
  const only = (o: Record<string, unknown>, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))
  const distinct = (list: { id: unknown }[]) => new Set(list.map((x) => x.id)).size === list.length
  for (const item of data) {
    const d = record(item)
    const inputs = Array.isArray(d.inputs) ? d.inputs.map(record) : []
    const outputs = Array.isArray(d.outputs) ? d.outputs.map(record) : []
    const fine =
      id(d.id) && text(d.label, 60) && text(d.summary, 200) && (d.category === undefined || text(d.category, 40)) &&
      only(d, ['id', 'label', 'category', 'summary', 'inputs', 'outputs']) &&
      Array.isArray(d.inputs) && Array.isArray(d.outputs) && inputs.length <= 20 && outputs.length >= 1 && outputs.length <= 20 &&
      inputs.every((i) => only(i, ['id', 'accepts', 'files', 'optional']) && id(i.id) && Array.isArray(i.accepts) && i.accepts.length > 0 && i.accepts.every(id) &&
        FILES.includes(i.files as string) && (i.optional === undefined || typeof i.optional === 'boolean')) &&
      outputs.every((o) => only(o, ['id', 'type']) && id(o.id) && id(o.type)) &&
      distinct(inputs as { id: unknown }[]) && distinct(outputs as { id: unknown }[])
    if (!fine) errors.push(`draft tool ${id(d.id) ? `"${d.id}"` : ''}: not a valid description (see schema/graph.schema.json)`)
    else if (drafts.some((x) => x.id === d.id)) errors.push(`draft tool "${d.id}" is described twice`)
    else drafts.push(item as DraftTool)
  }
  return { drafts, errors }
}

/** The catalogue with the graph's draft tools added. A released tool of the same name wins over a draft. */
export function withDrafts(catalogue: Catalogue, graph: Pick<Graph, 'drafts'>): Catalogue {
  const extra = readDrafts(graph.drafts).drafts.filter((d) => !Object.hasOwn(catalogue, d.id))
  if (!extra.length) return catalogue
  return {
    ...catalogue,
    ...Object.fromEntries(extra.map((d) => [d.id, {
      ...entry({ ...d, category: d.category ?? 'Other' }),
      version: '',
      methods: `[Methods of the draft tool ${d.label.replace(/[[\]{}]/g, '')}]`,
      draft: true,
    }])),
  }
}
