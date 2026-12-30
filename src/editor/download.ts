import { strToU8, zipSync } from 'fflate'
import type { Graph } from '../generator/types.ts'
import { skillFiles } from '../generator/skill.ts'
import skill from '../../skills/biodatum-pipeline/SKILL.md?raw'
import graphSchema from '../../schema/graph.schema.json?raw'
import example from '../../templates/read_qc.json?raw'
import type { Revision } from '../generator/about.ts'
import { specProject, type Manager } from '../generator/spec/project.ts'
import { resources, tools } from './data.ts'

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
export function downloadProject(graph: Graph, manager: Manager) {
  zip(graph.name, specProject(manager, graph, resources, __REVISION__))
}

/** The agent skill as a folder to unpack into the agent's skills folder. */
export function downloadSkill() {
  const files = skillFiles({ skill, schema: graphSchema, example }, tools, new Date().toISOString().slice(0, 10))
  const entries = Object.fromEntries(Object.entries(files).map(([name, content]) => [`biodatum-pipeline/${name}`, strToU8(content)]))
  save('biodatum-pipeline-skill.zip', zipSync(entries) as Uint8Array<ArrayBuffer>, 'application/zip')
}
