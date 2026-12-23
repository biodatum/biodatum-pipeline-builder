// A pipeline inside a link: the graph, compressed, after "#p=". Browsers do not send that part to any server.
import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate'
import type { Graph } from '../generator/types.ts'

const PREFIX = '#p='
const LONGEST = 40_000 // characters of a link we read
const LARGEST = 1_000_000 // bytes of graph we unpack, the same limit as for an opened file

export function shareLink(graph: Graph, page: string): string {
  const packed = deflateSync(strToU8(JSON.stringify(graph)), { level: 9 })
  const text = btoa(String.fromCharCode(...packed)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
  return `${page}${PREFIX}${text}`
}

export const isShareHash = (hash: string) => hash.startsWith(PREFIX)

/** The data in a link, still unchecked; throws if it cannot be read. */
export function readShare(hash: string): unknown {
  const text = hash.slice(PREFIX.length)
  if (text.length > LONGEST) throw new Error('link too long')
  try {
    const packed = Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    // a fixed output buffer, so that a crafted link cannot fill the memory
    const bytes = inflateSync(packed, { out: new Uint8Array(LARGEST) })
    return JSON.parse(strFromU8(bytes))
  } catch {
    throw new Error('the link is damaged or incomplete')
  }
}
