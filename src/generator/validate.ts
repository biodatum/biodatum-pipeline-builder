import { readDrafts, withDrafts } from './catalogue.ts'
import { settingErrors } from './options.ts'
import { common, contradicts, exclusive, IF_INPUTS, ITEM, PRODUCT_PORTS, trace, unique, type Condition, type Traced } from './flow.ts'
import { DATASETS, fractionError, regionError } from './public.ts'
import type { Catalogue, Graph, GraphNode, Slot } from './types.ts'

// Everything a user can type ends up in generated Groovy and shell code, so it is restricted to safe characters.
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,60}$/
const NODE_ID = /^[a-z][a-z0-9_]{0,30}$/
const PARAM = /^[a-z][a-z0-9_]{0,30}$/
export const SAFE_ARGS = /^[A-Za-z0-9 _.,:=+/%-]*$/
const COLUMNS = ['reads', 'long_reads', 'assembly', 'gvcf', 'long_bam']
const RESERVED_PARAMS = ['input', 'outdir', 'max_cpus', 'max_memory', 'help', 'region', 'keep_fraction']

export interface Connection {
  from: { node: GraphNode; output: string; type: string }
  to: { node: GraphNode; port: string }
  /** Branches of IF nodes the data passed. */
  conditions: Condition[]
  products: string[]
}

export interface Checked {
  errors: string[]
  /** Module nodes in dependency order. */
  order: Extract<GraphNode, { type: 'module' }>[]
  connections: Connection[]
  /** What each node runs once for: "sample" and the ids of FOR boxes and file sets. None = once. */
  units: Record<string, string[]>
  /** When a node runs at all. */
  conditions: Record<string, Condition[]>
}

export function slotsOf(catalogue: Catalogue, moduleId: string): Slot[] {
  return catalogue[moduleId].args.flatMap((a) => ('tuple' in a ? a.tuple : []))
}

export function outputType(catalogue: Catalogue, node: GraphNode, output: string): string | undefined {
  if (node.type === 'public') return output === 'reads' ? 'reads' : output === 'reference' ? 'fasta' : undefined
  if (node.type === 'samples') return node.columns.includes(output as never) ? output : undefined
  if (node.type === 'reference' || node.type === 'files') return output === 'file' ? node.dataType : undefined
  if (node.type !== 'module') return undefined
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
    } else if (node.type === 'for') {
      if (!Array.isArray(node.items) || !node.items.length || node.items.length > 500 || node.items.some((i) => !ITEM.test(i)))
        errors.push(`${node.id}: list 1 to 500 items (letters, digits and "_")`)
      else if (new Set(node.items).size < node.items.length) errors.push(`${node.id}: an item is listed twice`)
      if (node.id === 'sample') errors.push(`${node.id}: "sample" is a reserved name`)
    } else if (node.type === 'if' || node.type === 'product') {
      // nothing to set
    } else if (node.type === 'files') {
      if (!PARAM.test(node.param) || RESERVED_PARAMS.includes(node.param)) errors.push(`${node.id}: invalid parameter name "${node.param}"`)
      if (params.has(node.param)) errors.push(`${node.id}: parameter "${node.param}" is used twice`)
      if (!PARAM.test(node.dataType)) errors.push(`${node.id}: invalid data type`)
      if (node.id === 'sample') errors.push(`${node.id}: "sample" is a reserved name`)
      params.add(node.param)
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
  for (const node of graph.nodes) {
    if (node.type === 'module' && node.parent !== undefined && nodes.get(node.parent)?.type !== 'for') errors.push(`${node.id}: "${node.parent}" is not a FOR box`)
  }
  if (errors.length) return { errors, order: [], connections: [], units: {}, conditions: {} }
  // reported like the other errors, but the connections are still worked out: public data alone has commands to show
  if (!graph.nodes.some((n) => n.type === 'module')) errors.push('the pipeline has no modules')

  const connections: Connection[] = []
  const taken = new Set<string>()
  const typeOf = (from: string) => {
    const found = trace(graph, nodes, from)
    const type = found && outputType(catalogue, found.node, found.output)
    return found && type ? { found, type } : undefined
  }
  for (const edge of graph.edges) {
    const [toId, port] = edge.to.split('.')
    const [fromId, output] = edge.from.split('.')
    const target = nodes.get(toId)
    if (target?.type === 'if' || target?.type === 'product') {
      // checked here, and followed through when a tool reads from the node
      const ports = target.type === 'if' ? IF_INPUTS : PRODUCT_PORTS
      if (!ports.includes(port)) errors.push(`edge to "${edge.to}": no such input`)
      else if (taken.has(edge.to)) errors.push(`${edge.to} has more than one connection`)
      else if (port === 'given' && nodes.get(fromId)?.type !== 'reference') errors.push(`${edge.to}: connect a reference file, which may be left out when the pipeline starts`)
      else if (port !== 'given' && !typeOf(edge.from)) errors.push(`edge from "${edge.from}": no such output`)
      taken.add(edge.to)
      continue
    }
    const source = typeOf(edge.from)
    if (!source) { errors.push(`edge from "${edge.from}": no such output`); continue }
    const { found, type } = source
    const slot = target?.type === 'module' ? slotsOf(catalogue, target.module).find((s) => s.port === port) : undefined
    if (!target || !slot) { errors.push(`edge to "${edge.to}": no such input`); continue }
    if (!slot.accepts.includes(type)) errors.push(`${edge.from} (${type}) cannot connect to ${edge.to} (accepts ${slot.accepts.join(', ')})`)
    taken.add(edge.to)
    connections.push({ from: { node: found.node, output: found.output, type }, to: { node: target, port }, conditions: found.conditions, products: found.products })
  }

  const modules = graph.nodes.filter((n) => n.type === 'module')
  for (const node of modules) {
    for (const slot of slotsOf(catalogue, node.module)) {
      if (!slot.optional && !taken.has(`${node.id}.${slot.port}`)) errors.push(`${node.id}.${slot.port} is not connected`)
    }
  }
  for (const node of graph.nodes) {
    const ports = node.type === 'if' ? IF_INPUTS : node.type === 'product' ? PRODUCT_PORTS : []
    for (const port of ports) if (!taken.has(`${node.id}.${port}`)) errors.push(`${node.id}.${port} is not connected`)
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

  const { units, conditions } = unitsOf(graph, nodes, catalogue, order, connections, errors)
  return { errors, order, connections, units, conditions }
}

/** What every step runs once for, and under which conditions; adds what does not fit to `errors`. */
function unitsOf(graph: Graph, nodes: Map<string, GraphNode>, catalogue: Catalogue, order: Checked['order'], connections: Connection[], errors: string[]) {
  const units: Record<string, string[]> = {}
  const conditions: Record<string, Condition[]> = {}
  const kind = new Map(graph.nodes.map((n) => [n.id, n.type]))
  for (const n of graph.nodes) {
    units[n.id] = n.type === 'samples' || n.type === 'public' ? ['sample'] : n.type === 'files' ? [n.id] : []
    conditions[n.id] = []
  }
  const unitsFrom = (c: Connection) => (c.from.node.type === 'public' && c.from.output === 'reference' ? [] : units[c.from.node.id])
  const within = (a: string[], b: string[]) => a.every((x) => b.includes(x))
  const describe = (u: string[]) => u.join(' and ')
  /** The pairs of units that the × nodes on the way to these inputs combine, e.g. "sample panels". */
  const crossedBy = (list: Connection[]) => {
    const pairs = new Set<string>()
    for (const id of new Set(list.flatMap((c) => c.products))) {
      const [a, b] = PRODUCT_PORTS.map((port) => graph.edges.find((e) => e.to === `${id}.${port}`)!.from.split('.'))
        .map(([from, output]) => {
          const found = trace(graph, nodes, `${from}.${output}`)!
          return found.node.type === 'public' && found.output === 'reference' ? [] : units[found.node.id]
        })
      for (const x of a) for (const y of b) if (x !== y) pairs.add(`${x} ${y}`).add(`${y} ${x}`)
    }
    return pairs
  }
  for (const node of order) {
    const incoming = connections.filter((c) => c.to.node.id === node.id)
    const slots = slotsOf(catalogue, node.module)
    const reached = (c: Connection) => unique([...c.conditions, ...conditions[c.from.node.id]])
    // two branches of an IF may meet at one input, because only one of them produces a file
    incoming.forEach((c, i) => {
      const others = incoming.slice(0, i).filter((o) => o.to.port === c.to.port)
      if (!slots.find((s) => s.port === c.to.port)!.collect && !others.every((o) => exclusive(reached(o), reached(c))))
        errors.push(`${node.id}.${c.to.port} has more than one connection`)
      if (others.some((o) => o.from.node.id === c.from.node.id && o.from.output === c.from.output && !exclusive(reached(o), reached(c))))
        errors.push(`duplicate edge into ${node.id}.${c.to.port}`)
    })
    const single = incoming.filter((c) => !slots.find((s) => s.port === c.to.port)!.collect)
    const loop = node.parent
    const dims = new Set<string>(loop ? [loop] : [])
    for (const c of single) {
      for (const unit of unitsFrom(c)) {
        if (kind.get(unit) === 'for' && unit !== loop) errors.push(`${node.id}.${c.to.port}: results leaving the FOR box "${unit}" can only go to an input that takes many files`)
        dims.add(unit)
      }
    }
    // different things may only be combined if a × says so
    for (const a of single) for (const b of single) {
      const [x, y] = [unitsFrom(a).filter((u) => u !== loop), unitsFrom(b).filter((u) => u !== loop)]
      const crossed = crossedBy(incoming)
      if (a.to.port < b.to.port && !within(x, y) && !within(y, x) &&
          x.some((u) => !y.includes(u) && y.some((v) => !x.includes(v) && !crossed.has(`${u} ${v}`))))
        errors.push(`${node.id}: ${a.to.port} is one per ${describe(x)}, ${b.to.port} one per ${describe(y)}: connect them through a ×`)
    }
    for (const c of incoming) {
      const slot = slots.find((s) => s.port === c.to.port)!
      // gathering the parts of a sample removes the loop or the file set, not the sample
      if (slot.collect && slot.gather === 'sample') for (const unit of unitsFrom(c)) if (unit === 'sample' || unit === loop) dims.add(unit)
    }
    if (loop && !catalogue[node.module].perItem && !single.some((c) => unitsFrom(c).includes(loop)))
      errors.push(`${node.id}: ${node.module} cannot be restricted to one item, so it would do the same work for every item of "${loop}"`)
    units[node.id] = ['sample', ...[...dims].filter((d) => d !== 'sample').sort()].filter((d) => dims.has(d))

    // what a step needs: every input that takes one file; of two branches meeting at it, what both have
    const ports = [...new Set(single.map((c) => c.to.port))]
    const needs = ports.flatMap((port) => common(single.filter((c) => c.to.port === port).map((c) => unique([...c.conditions, ...conditions[c.from.node.id]]))))
    const gathered = incoming.filter((c) => !single.includes(c)).map((c) => unique([...c.conditions, ...conditions[c.from.node.id]]))
    if (!ports.length && gathered.length && gathered.every((g) => g.length) && !gathered.some((a) => gathered.some((b) => exclusive(a, b)))) {
      const always = common(gathered)
      if (!always.length) errors.push(`${node.id}: everything it collects comes from branches that may be skipped`)
      needs.push(...always)
    }
    conditions[node.id] = unique(needs)
    if (contradicts(conditions[node.id])) errors.push(`${node.id}: needs both branches of an IF, so it would never run`)
  }
  return { units, conditions }
}
