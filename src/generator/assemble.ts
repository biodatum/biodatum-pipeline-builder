import type { Project } from './generate.ts'

export interface ModuleFiles {
  modules: Record<string, Record<string, string>> // module id -> relative path -> content
  licenses: Record<string, string> // source -> licence text
}

/** The complete project: generated files plus the copied modules. Used by the command line and the editor. */
export function assemble(project: Project, files: ModuleFiles): Record<string, string> {
  const out = { ...project.files }
  for (const id of project.modules) {
    const module = files.modules[id]
    if (!module) throw new Error(`no files for module ${id}`)
    for (const [path, content] of Object.entries(module)) out[`modules/${id}/${path}`] = content
    const [org] = id.split('/')
    out[`modules/${org}/LICENSE`] = files.licenses[org]
  }
  return out
}
