// Node-only loading of the catalogue; the generator itself takes plain objects so it also runs in a browser.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import type { ModuleFiles } from './generator/assemble.ts'
import type { Catalogue, ModuleSpec, Sources, TestData } from './generator/types.ts'

export const root = join(import.meta.dirname, '..')

export function loadCatalogue(): Catalogue {
  const dir = join(root, 'catalogue', 'modules')
  const specs = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as ModuleSpec)
  return Object.fromEntries(specs.map((s) => [s.id, s]))
}

export const loadSources = (): Sources => JSON.parse(readFileSync(join(root, 'catalogue', 'sources.json'), 'utf8'))

export const loadTestData = (): TestData => JSON.parse(readFileSync(join(root, 'catalogue', 'testdata.json'), 'utf8'))

/** Contents of the fetched module directories (without tests and lock files) and the licence of each source. */
export function loadModuleFiles(ids: string[]): ModuleFiles {
  const out: ModuleFiles = { modules: {}, licenses: {} }
  for (const id of ids) {
    const [org] = id.split('/')
    // "local" modules are part of this repository, the others are fetched at pinned commits
    const dir = org === 'local' ? join(root, 'modules', id) : join(root, '.cache', org, 'modules', id)
    if (!existsSync(dir)) throw new Error(`${dir} is missing: run "npm run fetch"`)
    const files = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => relative(dir, join(e.parentPath, e.name)))
      .filter((p) => !p.startsWith('tests/') && !p.startsWith('.conda-lock'))
      .sort()
    out.modules[id] = Object.fromEntries(files.map((p) => [p, readFileSync(join(dir, p), 'utf8')]))
    out.licenses[org] = readFileSync(org === 'local' ? join(root, 'LICENSE') : join(root, '.cache', org, 'LICENSE'), 'utf8')
  }
  return out
}
