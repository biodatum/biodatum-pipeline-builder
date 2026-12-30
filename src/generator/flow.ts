// Flow control (FOR, IF) and the Cartesian product: where a connection really comes from and what each step runs once for.
import type { Graph, GraphNode } from './types.ts'

/** A step runs only if the file of `param` was given (`given: true`) or was not (`false`). */
export interface Condition { param: string; given: boolean }

export interface Traced {
  node: GraphNode
  output: string
  conditions: Condition[]
  /** × nodes the data passed through: only their two sides may be combined. */
  products: string[]
}

export const IF_INPUTS = ['data', 'given']
export const IF_OUTPUTS = ['yes', 'no']
export const PRODUCT_PORTS = ['a', 'b']
export const ITEM = /^[A-Za-z0-9][A-Za-z0-9_]{0,40}$/

/** Follows an output back through IF and × to the node that produces the data; undefined while something is not connected. */
export function trace(graph: Graph, nodes: Map<string, GraphNode>, from: string, seen = new Set<string>()): Traced | undefined {
  const [id, output] = from.split('.')
  const node = nodes.get(id)
  if (!node || seen.has(id)) return undefined
  if (node.type !== 'if' && node.type !== 'product') return { node, output, conditions: [], products: [] }
  seen.add(id)
  const into = (port: string) => graph.edges.find((e) => e.to === `${id}.${port}`)?.from
  if (node.type === 'product') {
    if (!PRODUCT_PORTS.includes(output)) return undefined
    const source = into(output)
    const found = source ? trace(graph, nodes, source, seen) : undefined
    return found && { ...found, products: [...found.products, id] }
  }
  if (!IF_OUTPUTS.includes(output)) return undefined
  const data = into('data')
  const tested = into('given')
  const found = data ? trace(graph, nodes, data, seen) : undefined
  const file = tested ? nodes.get(tested.split('.')[0]) : undefined
  if (!found || file?.type !== 'reference') return undefined
  return { ...found, conditions: [...found.conditions, { param: file.param, given: output === 'yes' }] }
}

export const same = (a: Condition, b: Condition) => a.param === b.param && a.given === b.given
export const unique = (list: Condition[]) => list.filter((c, i) => list.findIndex((x) => same(c, x)) === i)
export const contradicts = (list: Condition[]) => list.some((c) => list.some((x) => x.param === c.param && x.given !== c.given))
/** True if one of the two is taken exactly when the other is not, so their results can be joined. */
export const exclusive = (a: Condition[], b: Condition[]) => a.some((c) => b.some((x) => x.param === c.param && x.given !== c.given))
/** What holds whichever of the branches was taken. */
export const common = (lists: Condition[][]) => (lists.length ? lists[0].filter((c) => lists.every((l) => l.some((x) => same(c, x)))) : [])
