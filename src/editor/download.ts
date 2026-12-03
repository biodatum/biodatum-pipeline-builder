import { strToU8, zipSync } from 'fflate'
import type { Graph } from '../generator/types.ts'
import { assemble, type ModuleFiles, type Revision } from '../generator/assemble.ts'
import { generate } from '../generator/generate.ts'
import { catalogue, sources, testData } from './data.ts'

declare const __REVISION__: Revision

export function save(name: string, content: BlobPart, type: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/** Build the project in the browser and offer it as a zip file; nothing is sent anywhere. */
export async function downloadProject(graph: Graph) {
  const files = (await import('./generated/modules.json')).default as unknown as ModuleFiles
  const project = assemble(generate(graph, catalogue, sources, testData), files, __REVISION__)
  const entries = Object.fromEntries(Object.entries(project).map(([path, text]) => [`${graph.name}/${path}`, strToU8(text)]))
  save(`${graph.name}.zip`, zipSync(entries) as Uint8Array<ArrayBuffer>, 'application/zip')
}
