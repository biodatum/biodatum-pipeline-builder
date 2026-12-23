import { addDisclaimer, addHeader } from './disclaimer.ts'
import { embedGraph } from './marker.ts'
import type { Project } from './generate.ts'

export interface ModuleFiles {
  modules: Record<string, Record<string, string>> // module id -> relative path -> content
  licenses: Record<string, string> // source -> licence text
}

/** The commit of the builder, its date, and whether it had uncommitted changes. */
export interface Revision { hash: string; date: string; modified: boolean }

export const REPO = 'https://github.com/biodatum/biodatum-pipeline-builder'

export function generatedBy({ hash, date, modified }: Revision): string {
  if (!hash) return '\n## Builder revision\nUnknown (built outside a git checkout).\n'
  return `\n## Builder revision\n${date}, commit [\`${hash}\`](${REPO}/commit/${hash})${modified ? ', with uncommitted changes' : ''}.\n`
}

/** The complete project: generated files plus the copied modules. Used by the command line and the editor. */
export function assemble(project: Project, files: ModuleFiles, revision: Revision): Record<string, string> {
  const marked = addDisclaimer({ ...project.files, 'README.md': project.files['README.md'] + generatedBy(revision) })
  const out = embedGraph(marked, project.files['pipeline.graph.json'])
  for (const id of project.modules) {
    const module = files.modules[id]
    if (!module) throw new Error(`no files for module ${id}`)
    const own = id.startsWith('local/')
    for (const [path, content] of Object.entries(module)) out[`modules/${id}/${path}`] = own ? addHeader(path, content) : content
    const [org] = id.split('/')
    out[`modules/${org}/LICENSE`] = files.licenses[org]
  }
  return out
}
