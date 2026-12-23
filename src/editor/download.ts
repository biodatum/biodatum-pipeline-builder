import { strToU8, zipSync } from 'fflate'
import type { Graph } from '../generator/types.ts'
import { assemble, type ModuleFiles, type Revision } from '../generator/assemble.ts'
import { generate } from '../generator/generate.ts'
import { specProject, type Manager } from '../generator/spec/project.ts'
import { toSpecGraph } from '../generator/spec/convert.ts'
import { catalogue, sources, testData, resources } from './data.ts'

declare const __REVISION__: Revision

export function save(name: string, content: BlobPart, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/** Zip with the scripts marked executable: Nextflow runs the scripts of a module directly. */
function zip(name: string, project: Record<string, string>) {
  const script = { os: 3, attrs: (0o100755 << 16) >>> 0 }
  const entries = Object.fromEntries(Object.entries(project).map(([path, text]) =>
    [`${name}/${path}`, path.endsWith('.sh') ? [strToU8(text), script] as const : strToU8(text)]))
  save(`${name}.zip`, zipSync(entries as Parameters<typeof zipSync>[0]) as Uint8Array<ArrayBuffer>, 'application/zip')
}

/** Build the project in the browser and offer it as a zip file; nothing is sent anywhere. */
export async function downloadProject(graph: Graph, manager: Manager) {
  if ('graph' in toSpecGraph(graph)) return zip(graph.name, specProject(manager, graph, resources, __REVISION__))
  const files = (await import('./generated/modules.json')).default as unknown as ModuleFiles
  zip(graph.name, assemble(generate(graph, catalogue, sources, testData), files, __REVISION__))
}
