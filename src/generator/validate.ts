import { readDrafts, withDrafts } from './catalogue.ts'
import { settingErrors } from './options.ts'
import { DATASETS, fractionError, regionError } from './public.ts'
import type { Catalogue, Graph, GraphNode, Slot } from './types.ts'

// Everything a user can type ends up in generated Groovy and shell code, so it is restricted to safe characters.
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,60}$/
const NODE_ID = /^[a-z][a-z0-9_]{0,30}$/
const PARAM = /^[a-z][a-z0-9_]{0,30}$/
export const SAFE_ARGS = /^[A-Za-z0-9 _.,:=+/%-]*$/
const COLUMNS = ['reads', 'long_reads', 'assembly']
const RESERVED_PARAMS = ['input', 'outdir', 'max_cpus', 'max_memory', 'help', 'region', 'keep_fraction']

export interface Connection {
  from: { node: GraphNode; output: string; type: string }
  to: { node: GraphNode; port: string }
}

export interface Checked {
  errors: string[]
  /** Module nodes in dependency order. */
  order: Extract<GraphNode, { type: 'module' }>[]
  connections: Connection[]
}

export function slotsOf(catalogue: Catalogue, moduleId: string): Slot[] {
  return catalogue[moduleId].args.flatMap((a) => ('tuple' in a ? a.tuple : []))
}

export function outputType(catalogue: Catalogue, node: GraphNode, output: string): string | undefined {
  if (node.type === 'public') return output === 'reads' ? 'reads' : output === 'reference' ? 'fasta' : undefined
  if (node.type === 'samples') return node.columns.includes(output as never) ? output : undefined
  if (node.type === 'reference') return output === 'file' ? node.dataType : undefined
  const outputs = catalogue[node.module]?.outputs
  return outputs && Object.hasOwn(outputs, output) ? outputs[output] : undefined
}

export function validate(graph: Graph, released: Catalogue): Checked {
  const errors: string[] = readDrafts(graph.drafts).errors
  const catalogue = withDrafts(released, graph)
  const nodes = new Map<string, GraphNode>()
  const params = new Set<string>()

  if (graph.version !== 1) errors.push('unsupported graph version')
  if (!NAME.test(graph.name ?? '')) errors.push('pipeline name: use letters, digits, "_" and "-"')

  for (const node of graph.nodes) {
    if (!NODE_ID.test(node.id)) errors.push(`node id "${node.id}": use lower-case letters, digits and "_"`)
    if (nodes.has(node.id)) errors.push(`duplicate node id "${node.id}"`)
    nodes.set(node.id, node)
    if (node.type === 'module') {
      if (!Object.hasOwn(catalogue, node.module)) errors.push(`${node.id}: unknown module "${node.module}"`)
      else {
        const connected = new Set(graph.edges.filter((e) => e.to.startsWith(`${node.id}.`)).map((e) => e.to.slice(node.id.length + 1)))
        errors.push(...settingErrors(catalogue[node.module], node, connected).map((e) => `${node.id}: ${e}`))
      }
    } else if (node.type === 'samples') {
      if (!node.columns.length || node.columns.some((c) => !COLUMNS.includes(c))) errors.push(`${node.id}: unknown samplesheet column`)
    } else if (node.type === 'reference') {
      if (!PARAM.test(node.param) || RESERVED_PARAMS.includes(node.param)) errors.push(`${node.id}: invalid parameter name "${node.param}"`)
      if (params.has(node.param)) errors.push(`${node.id}: parameter "${node.param}" is used twice`)
      if (!PARAM.test(node.dataType)) errors.push(`${node.id}: invalid data type`)
      params.add(node.param)
    } else if (node.type === 'public') {
      if (!Object.hasOwn(DATASETS, node.dataset)) errors.push(`${node.id}: unknown dataset`)
      for (const error of [regionError(node.region), fractionError(node.fraction)]) if (error) errors.push(`${node.id}: ${error}`)
    } else errors.push('unknown node type')
  }
  if (graph.nodes.filter((n) => n.type === 'samples').length > 1) errors.push('only one samplesheet node is supported')
  if (graph.nodes.filter((n) => n.type === 'public').length > 1) errors.push('only one public data node is supported')
  if (errors.length) return { errors, order: [], connections: [] }
  // reported like the other errors, but the connections are still worked out: public data alone has commands to show
  if (!graph.nodes.some((n) => n.type === 'module')) errors.push('the pipeline has no modules')

  const connections: Connection[] = []
  const taken = new Set<string>()
  for (const edge of graph.edges) {
    const [fromId, output] = edge.from.split('.')
    const [toId, port] = edge.to.split('.')
    const source = nodes.get(fromId)
    const target = nodes.get(toId)
    const type = source && outputType(catalogue, source, output)
    if (!source || !type) { errors.push(`edge from "${edge.from}": no such output`); continue }
    const slot = target?.type === 'module' ? slotsOf(catalogue, target.module).find((s) => s.port === port) : undefined
    if (!target || !slot) { errors.push(`edge to "${edge.to}": no such input`); continue }
    if (!slot.accepts.includes(type)) errors.push(`${edge.from} (${type}) cannot connect to ${edge.to} (accepts ${slot.accepts.join(', ')})`)
    if (!slot.collect && taken.has(edge.to)) errors.push(`${edge.to} has more than one connection`)
    if (connections.some((c) => c.from.node.id === fromId && c.from.output === output && c.to.node.id === toId && c.to.port === port))
      errors.push(`duplicate edge ${edge.from} -> ${edge.to}`)
    taken.add(edge.to)
    connections.push({ from: { node: source, output, type }, to: { node: target, port } })
  }

  const modules = graph.nodes.filter((n) => n.type === 'module')
  for (const node of modules) {
    for (const slot of slotsOf(catalogue, node.module)) {
      if (!slot.optional && !taken.has(`${node.id}.${slot.port}`)) errors.push(`${node.id}.${slot.port} is not connected`)
    }
  }

  const order: Checked['order'] = []
  const state = new Map<string, 'visiting' | 'done'>()
  const visit = (node: Checked['order'][number]) => {
    if (state.get(node.id) === 'done') return
    if (state.get(node.id) === 'visiting') { errors.push(`the graph has a cycle at "${node.id}"`); return }
    state.set(node.id, 'visiting')
    for (const c of connections) if (c.to.node.id === node.id && c.from.node.type === 'module') visit(c.from.node)
    state.set(node.id, 'done')
    order.push(node)
  }
  modules.forEach(visit)

  return { errors, order, connections }
}
