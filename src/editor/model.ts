// Graph editing operations without any UI. All functions return a new graph.
import { readDrafts, withDrafts } from '../generator/catalogue.ts'
import { exclusive, IF_INPUTS, IF_OUTPUTS, PRODUCT_PORTS, trace } from '../generator/flow.ts'
import { DEFAULTS } from '../generator/public.ts'
import { upgrade } from '../generator/spec/convert.ts'
import type { Catalogue, Column, Graph, GraphNode, OptionValue } from '../generator/types.ts'
import { outputType, slotsOf, validate } from '../generator/validate.ts'

export const COLUMNS: Column[] = ['reads', 'long_reads', 'assembly', 'gvcf', 'long_bam']
export const NODE_WIDTH = 230

export const emptyGraph = (): Graph => ({ version: 1, name: 'my-pipeline', description: '', nodes: [], edges: [], layout: {} })

export interface Port { name: string; types: string[]; optional?: boolean; collect?: boolean }

const byId = (graph: Graph) => new Map(graph.nodes.map((n) => [n.id, n]))

/** The type a connection from "<node>.<output>" carries, followed through IF and ×. */
export function typeOf(graph: Graph, catalogue: Catalogue, from: string): string | undefined {
  const found = trace(graph, byId(graph), from)
  return found && outputType(catalogue, found.node, found.output)
}

/** IF and × pass on whatever they are given, so their ports depend on the graph. */
export function ports(node: GraphNode, catalogue: Catalogue, graph?: Graph): { inputs: Port[]; outputs: Port[] } {
  if (node.type === 'samples') return { inputs: [], outputs: node.columns.map((c) => ({ name: c, types: [c] })) }
  if (node.type === 'reference' || node.type === 'files') return { inputs: [], outputs: [{ name: 'file', types: [node.dataType] }] }
  if (node.type === 'public') return { inputs: [], outputs: [{ name: 'reads', types: ['reads'] }, { name: 'reference', types: ['fasta'] }] }
  if (node.type === 'for') return { inputs: [], outputs: [] }
  if (node.type === 'if' || node.type === 'product') {
    const passed = (output: string) => {
      const type = graph && typeOf(graph, catalogue, `${node.id}.${output}`)
      return { name: output, types: type ? [type] : [] }
    }
    return {
      inputs: (node.type === 'if' ? IF_INPUTS : PRODUCT_PORTS).map((name) => ({ name, types: ['*'] })),
      outputs: (node.type === 'if' ? IF_OUTPUTS : PRODUCT_PORTS).map(passed),
    }
  }
  return {
    inputs: slotsOf(catalogue, node.module).filter((s) => s.accepts.length).map((s) => ({ name: s.port, types: s.accepts, optional: s.optional, collect: s.collect })),
    outputs: Object.entries(catalogue[node.module].outputs).map(([name, type]) => ({ name, types: [type] })),
  }
}

/** Removes connections that no longer fit, also further downstream. */
function prune(graph: Graph, catalogue: Catalogue): Graph {
  for (;;) {
    const fits = graph.edges.filter((e) => {
      const target = graph.nodes.find((n) => n.id === end(e.to))
      const port = target && ports(target, catalogue, graph).inputs.find((p) => e.to === `${target.id}.${p.name}`)
      const type = typeOf(graph, catalogue, e.from)
      return !!type && !!port && (port.types.includes('*') || port.types.includes(type))
    })
    if (fits.length === graph.edges.length) return graph
    graph = { ...graph, edges: fits }
  }
}

/** Data types a reference file can have: everything a module accepts, except reports. */
export function referenceTypes(catalogue: Catalogue): string[] {
  const types = Object.keys(catalogue).flatMap((id) => slotsOf(catalogue, id).flatMap((s) => s.accepts))
  return [...new Set(types)].filter((t) => !['report', 'reads', 'long_reads'].includes(t)).sort()
}

function freeName(taken: string[], base: string): string {
  const stem = base.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 27) || 'step'
  if (!taken.includes(stem)) return stem
  let i = 2
  while (taken.includes(`${stem}_${i}`)) i++
  return `${stem}_${i}`
}

const ids = (g: Graph) => g.nodes.map((n) => n.id)
const params = (g: Graph) => g.nodes.flatMap((n) => (n.type === 'reference' || n.type === 'files' ? [n.param] : n.type === 'for' ? [n.id] : []))

function add(graph: Graph, node: GraphNode, at?: { x: number; y: number }): Graph {
  const position = at ?? { x: 40 + (graph.nodes.length % 4) * (NODE_WIDTH + 60), y: 40 + Math.floor(graph.nodes.length / 4) * 210 }
  return { ...graph, nodes: [...graph.nodes, node], layout: { ...graph.layout, [node.id]: position } }
}

export function addModule(graph: Graph, module: string, at?: { x: number; y: number }): Graph {
  return add(graph, { id: freeName(ids(graph), module), type: 'module', module }, at)
}

export function addSamples(graph: Graph, at?: { x: number; y: number }): Graph {
  if (graph.nodes.some((n) => n.type === 'samples')) return graph
  return add(graph, { id: freeName(ids(graph), 'samples'), type: 'samples', columns: ['reads'] }, at)
}

export function addPublic(graph: Graph, at?: { x: number; y: number }): Graph {
  if (graph.nodes.some((n) => n.type === 'public')) return graph
  return add(graph, { id: freeName(ids(graph), 'public'), type: 'public', ...DEFAULTS }, at)
}

export function addReference(graph: Graph, dataType = 'fasta', at?: { x: number; y: number }): Graph {
  const param = freeName([...params(graph), 'input', 'outdir'], dataType)
  return add(graph, { id: freeName(ids(graph), `${dataType}_file`), type: 'reference', dataType, param }, at)
}

export function addFor(graph: Graph, at?: { x: number; y: number }): Graph {
  return add(graph, { id: freeName([...ids(graph), ...params(graph)], 'chrom'), type: 'for', items: ['chr20', 'chr21'] }, at)
}

export function addIf(graph: Graph, at?: { x: number; y: number }): Graph {
  return add(graph, { id: freeName(ids(graph), 'if_given'), type: 'if' }, at)
}

export function addProduct(graph: Graph, at?: { x: number; y: number }): Graph {
  return add(graph, { id: freeName(ids(graph), 'product'), type: 'product' }, at)
}

export function addFiles(graph: Graph, dataType = 'tsv', at?: { x: number; y: number }): Graph {
  const param = freeName([...params(graph), 'input', 'outdir'], `${dataType}_set`)
  return add(graph, { id: freeName([...ids(graph), param], `${dataType}_files`), type: 'files', dataType, param }, at)
}

/** Puts a step into a FOR box, or takes it out (`box` undefined). */
export function setParent(graph: Graph, id: string, box: string | undefined): Graph {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.id !== id || n.type !== 'module') return n
      const { parent: _, ...rest } = n
      return box && graph.nodes.some((x) => x.id === box && x.type === 'for') ? { ...rest, parent: box } : rest
    }),
  }
}

const end = (ref: string) => ref.slice(0, ref.indexOf('.'))

export function removeNode(graph: Graph, catalogue: Catalogue, id: string): Graph {
  const layout = { ...graph.layout }
  delete layout[id]
  // the steps of a removed box stay
  const nodes = graph.nodes.filter((n) => n.id !== id).map((n) => {
    if (n.type !== 'module' || n.parent !== id) return n
    const { parent: _, ...rest } = n
    return rest
  })
  // a draft tool that no step uses any more is forgotten
  const drafts = graph.drafts?.filter((d) => nodes.some((n) => n.type === 'module' && n.module === d.id))
  const next = { ...graph, nodes, edges: graph.edges.filter((e) => end(e.from) !== id && end(e.to) !== id), layout, ...(graph.drafts ? { drafts } : {}) }
  return prune(next, withDrafts(catalogue, next))
}

export function updateNode(graph: Graph, catalogue: Catalogue, node: GraphNode): Graph {
  // drop connections that no longer fit, e.g. after removing a samplesheet column or changing a file type
  return prune({ ...graph, nodes: graph.nodes.map((n) => (n.id === node.id ? node : n)) }, catalogue)
}

/** Returns an error message, or the renamed graph. */
export function renameNode(graph: Graph, from: string, to: string): Graph | string {
  if (from === to) return graph
  if (!/^[a-z][a-z0-9_]{0,30}$/.test(to)) return 'Use lower-case letters, digits and "_", starting with a letter.'
  if (ids(graph).includes(to)) return 'This name is already used.'
  const rename = (ref: string) => (end(ref) === from ? to + ref.slice(from.length) : ref)
  const layout = { ...graph.layout, [to]: graph.layout?.[from] ?? { x: 0, y: 0 } }
  delete layout[from]
  return {
    ...graph,
    nodes: graph.nodes.map((n) => (n.id === from ? { ...n, id: to } : n.type === 'module' && n.parent === from ? { ...n, parent: to } : n)),
    edges: graph.edges.map((e) => ({ from: rename(e.from), to: rename(e.to) })),
    layout,
  }
}

function reaches(graph: Graph, start: string, goal: string): boolean {
  const seen = new Set<string>()
  const stack = [start]
  while (stack.length) {
    const id = stack.pop()!
    if (id === goal) return true
    if (seen.has(id)) continue
    seen.add(id)
    for (const e of graph.edges) if (end(e.from) === id) stack.push(end(e.to))
  }
  return false
}

/** Why "<node>.<output>" cannot be connected to "<node>.<port>", or null if it can. */
export function connectionError(graph: Graph, catalogue: Catalogue, from: string, to: string): string | null {
  const source = graph.nodes.find((n) => n.id === end(from))
  const target = graph.nodes.find((n) => n.id === end(to))
  if (!source || !target) return 'unknown node'
  const type = typeOf(graph, catalogue, from)
  const port = ports(target, catalogue, graph).inputs.find((p) => to === `${target.id}.${p.name}`)
  if (!type || !port) return 'unknown port'
  if (target.type === 'if' && port.name === 'given' && source.type !== 'reference') return 'given takes a reference file'
  if (!port.types.includes('*') && !port.types.includes(type)) return `${type} cannot go into ${port.name}, which takes ${port.types.join(' or ')}`
  if (graph.edges.some((e) => e.from === from && e.to === to)) return 'already connected'
  const others = graph.edges.filter((e) => e.to === to)
  if (!port.collect && others.length) {
    // the two branches of an IF may meet at one input
    const nodes = byId(graph)
    const { conditions } = validate(graph, catalogue)
    const reached = (ref: string) => {
      const found = trace(graph, nodes, ref)
      return found ? [...found.conditions, ...(conditions[found.node.id] ?? [])] : []
    }
    if (!others.every((e) => exclusive(reached(e.from), reached(from)))) return `${port.name} already has a connection`
  }
  if (reaches(graph, target.id, source.id)) return 'this would create a loop'
  return null
}

export const connect = (graph: Graph, catalogue: Catalogue, from: string, to: string): Graph =>
  connectionError(graph, catalogue, from, to) ? graph : { ...graph, edges: [...graph.edges, { from, to }] }

export const disconnect = (graph: Graph, catalogue: Catalogue, from: string, to: string): Graph =>
  prune({ ...graph, edges: graph.edges.filter((e) => e.from !== from || e.to !== to) }, withDrafts(catalogue, graph))

/** Approximate height of a node on the canvas. */
export function height(node: GraphNode, catalogue: Catalogue): number {
  if (node.type === 'product') return 80
  const { inputs, outputs } = ports(node, catalogue)
  return 62 + (inputs.length + outputs.length) * 22
}

export interface Box { x: number; y: number; width: number; height: number }

/** A FOR box surrounds its steps; an empty one has a size of its own. */
export function boxOf(graph: Graph, catalogue: Catalogue, id: string): Box {
  const inside = graph.nodes.filter((n) => n.type === 'module' && n.parent === id)
  const at = (n: GraphNode) => graph.layout?.[n.id] ?? { x: 0, y: 0 }
  if (!inside.length) return { ...(graph.layout?.[id] ?? { x: 0, y: 0 }), width: 320, height: 200 }
  const x = Math.min(...inside.map((n) => at(n).x)) - 24
  const y = Math.min(...inside.map((n) => at(n).y)) - 48
  return {
    x, y,
    width: Math.max(...inside.map((n) => at(n).x + NODE_WIDTH)) + 24 - x,
    height: Math.max(...inside.map((n) => at(n).y + height(n, catalogue))) + 24 - y,
  }
}

/** The graph after nodes were dragged: a moved box takes its steps along, a step dropped on a box goes into it. */
export function moved(graph: Graph, catalogue: Catalogue, to: { id: string; position: { x: number; y: number } }[]): Graph {
  const layout = { ...graph.layout }
  const dragged = new Set(to.map((n) => n.id))
  for (const { id, position } of to) {
    if (graph.nodes.find((n) => n.id === id)?.type !== 'for') { layout[id] = position; continue }
    const box = boxOf(graph, catalogue, id)
    for (const n of graph.nodes) {
      if (n.type !== 'module' || n.parent !== id || dragged.has(n.id)) continue
      const p = layout[n.id] ?? { x: 0, y: 0 }
      layout[n.id] = { x: p.x + position.x - box.x, y: p.y + position.y - box.y }
    }
    layout[id] = position
  }
  let next: Graph = { ...graph, layout }
  for (const { id, position } of to) {
    const node = next.nodes.find((n) => n.id === id)
    if (node?.type !== 'module' || node.parent) continue
    const centre = { x: position.x + NODE_WIDTH / 2, y: position.y + height(node, catalogue) / 2 }
    const onto = next.nodes.find((n) => {
      if (n.type !== 'for') return false
      const b = boxOf(next, catalogue, n.id)
      return centre.x > b.x && centre.x < b.x + b.width && centre.y > b.y && centre.y < b.y + b.height
    })
    if (onto) next = setParent(next, id, onto.id)
  }
  return next
}

/** The first place at or below (then right of) "near" where a node of the given height covers no other node. */
export function freePlace(graph: Graph, catalogue: Catalogue, near: { x: number; y: number }, needed: number): { x: number; y: number } {
  const covers = (x: number, y: number) =>
    graph.nodes.some((n) => {
      const p = n.type === 'for' ? undefined : graph.layout?.[n.id]
      return !!p && x < p.x + NODE_WIDTH + 20 && x + NODE_WIDTH + 20 > p.x && y < p.y + height(n, catalogue) + 20 && y + needed + 20 > p.y
    })
  for (let column = 0; ; column++) {
    const x = near.x + column * (NODE_WIDTH + 40)
    for (let y = near.y; y <= near.y + 360; y += 20) if (!covers(x, y)) return { x, y }
  }
}

/** Columns by distance from the inputs. */
export function arrange(graph: Graph, catalogue: Catalogue): Graph {
  const depth = new Map<string, number>()
  const depthOf = (id: string, trail = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!
    if (trail.has(id)) return 0
    trail.add(id)
    const before = graph.edges.filter((e) => end(e.to) === id).map((e) => depthOf(end(e.from), trail) + 1)
    const d = Math.max(0, ...before)
    depth.set(id, d)
    return d
  }
  const bottom: number[] = []
  const layout: Graph['layout'] = {}
  for (const node of graph.nodes) {
    const column = depthOf(node.id)
    const { inputs, outputs } = ports(node, catalogue)
    layout[node.id] = { x: 40 + column * (NODE_WIDTH + 90), y: bottom[column] ?? 40 }
    bottom[column] = layout[node.id].y + 80 + (inputs.length + outputs.length) * 24
  }
  return { ...graph, layout }
}

/** Check a graph read from a file or browser storage before the editor uses it. Throws on anything unexpected. */
export function parseGraph(data: unknown, released: Catalogue): Graph {
  const fail = (why: string): never => { throw new Error(`not a pipeline graph: ${why}`) }
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const text = (v: unknown, what: string): string => (typeof v === 'string' ? v : fail(`${what} must be text`))
  if (!isObject(data) || data.version !== 1) return fail('unsupported version')
  if (!Array.isArray(data.nodes) || !Array.isArray(data.edges)) return fail('nodes and edges are required')
  const seen = new Set<string>()
  const nodes: GraphNode[] = data.nodes.map((n: unknown) => {
    if (!isObject(n)) return fail('bad node')
    const id = text(n.id, 'node id')
    if (!/^[a-z][a-z0-9_]{0,30}$/.test(id) || seen.has(id)) fail(`bad or repeated node id "${id}"`)
    seen.add(id)
    if (n.type === 'samples') {
      if (!Array.isArray(n.columns) || n.columns.some((c) => !COLUMNS.includes(c as Column))) fail('bad columns')
      return { id, type: 'samples', columns: n.columns as Column[] }
    }
    if (n.type === 'reference' || n.type === 'files') return { id, type: n.type, dataType: text(n.dataType, 'data type'), param: text(n.param, 'parameter') }
    if (n.type === 'if' || n.type === 'product') return { id, type: n.type }
    if (n.type === 'for') {
      if (!Array.isArray(n.items) || n.items.some((i) => typeof i !== 'string')) return fail('bad list of items')
      return { id, type: 'for', items: n.items as string[] }
    }
    if (n.type === 'public') {
      if (n.dataset !== 'HG002' || typeof n.fraction !== 'number') return fail('bad public data')
      return { id, type: 'public', dataset: n.dataset, region: text(n.region, 'region'), fraction: n.fraction }
    }
    if (n.type !== 'module') return fail('unknown node type')
    const module = text(n.module, 'module')
    const { options, useDefaults } = n
    if (options !== undefined && (!isObject(options) || Object.values(options).some((v) => !['number', 'boolean', 'string'].includes(typeof v)))) fail('bad settings')
    if (useDefaults !== undefined && typeof useDefaults !== 'boolean') fail('bad settings')
    return {
      id,
      type: 'module',
      module,
      ...(n.parent === undefined ? {} : { parent: text(n.parent, 'box') }),
      ...(n.args === undefined ? {} : { args: text(n.args, 'arguments') }),
      ...(options === undefined ? {} : { options: options as Record<string, OptionValue> }),
      ...(useDefaults === undefined ? {} : { useDefaults: useDefaults as boolean }),
    }
  })
  const { drafts, errors } = readDrafts(data.drafts)
  if (errors.length) fail(errors[0])
  const links = (data.edges as unknown[]).map((e) => {
    if (!isObject(e)) return fail('bad edge')
    return { from: text(e.from, 'edge'), to: text(e.to, 'edge') }
  })
  // former tool names are replaced before anything is looked up
  const read = upgrade({ version: 1, name: '', nodes, edges: links })
  const catalogue = withDrafts(released, { drafts })
  for (const n of read.nodes) if (n.type === 'module' && !Object.hasOwn(catalogue, n.module)) fail(`unknown module "${n.module}"`)
  const used = drafts.filter((d) => !Object.hasOwn(released, d.id) && read.nodes.some((n) => n.type === 'module' && n.module === d.id))
  let graph: Graph = {
    version: 1,
    name: text(data.name, 'name'),
    description: typeof data.description === 'string' ? data.description : '',
    ...(data.readLayout === 'single' || data.readLayout === 'paired' ? { readLayout: data.readLayout } : {}),
    nodes: read.nodes,
    ...(used.length ? { drafts: used } : {}),
    edges: [],
    layout: {},
  }
  for (const n of graph.nodes) {
    if (n.type === 'module' && n.parent !== undefined && !graph.nodes.some((x) => x.id === n.parent && x.type === 'for')) fail(`${n.id} is in a box that does not exist`)
  }
  // a connection from an IF or × needs the one into it first, so take them as they become possible
  let open = read.edges
  while (open.length) {
    const later = open.filter(({ from, to }) => {
      if (connectionError(graph, catalogue, from, to)) return true
      graph = connect(graph, catalogue, from, to)
      return false
    })
    if (later.length === open.length) fail(`${open[0].from} to ${open[0].to}: ${connectionError(graph, catalogue, open[0].from, open[0].to)}`)
    open = later
  }
  const saved = isObject(data.layout) ? data.layout : {}
  const arranged = arrange(graph, catalogue).layout!
  for (const node of graph.nodes) {
    const at = saved[node.id]
    graph.layout![node.id] = isObject(at) && Number.isFinite(at.x) && Number.isFinite(at.y) ? { x: at.x as number, y: at.y as number } : arranged[node.id]
  }
  return graph
}
