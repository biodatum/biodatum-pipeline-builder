// Node-only loading of the catalogue; the generator itself takes plain objects so it also runs in a browser.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Catalogue, ModuleSpec, TestData } from './generator/types.ts'

export const root = join(import.meta.dirname, '..')

export function loadCatalogue(): Catalogue {
  const dir = join(root, 'catalogue', 'modules')
  const specs = readdirSync(dir).map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as ModuleSpec)
  return Object.fromEntries(specs.map((s) => [s.id, s]))
}

export const loadTestData = (): TestData => JSON.parse(readFileSync(join(root, 'catalogue', 'testdata.json'), 'utf8'))
