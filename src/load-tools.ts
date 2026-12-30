// Node-only loading of spec/tools.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { asCatalogue } from './generator/catalogue.ts'
import type { Resources } from './generator/spec/project.ts'
import type { ToolSpec, Tools } from './generator/spec/plan.ts'
import { loadTestData } from './load.ts'

export function loadTools(dir = join(import.meta.dirname, '..', 'spec', 'tools')): Tools {
  return Object.fromEntries(readdirSync(dir).sort().map((id) => {
    const read = (file: string) => readFileSync(join(dir, id, file), 'utf8')
    const environment = read('environment.yml')
    const dependencies = (parse(environment) as { dependencies: string[] }).dependencies
    const versions = Object.fromEntries(dependencies.map((d) => d.split('::').pop()!.split('=')))
    return [id, { spec: parse(read('tool.yml')) as ToolSpec, script: read('run.sh'), environment, versions }]
  }))
}

/** The released tools as the validator sees them. */
export const loadCatalogue = () => asCatalogue(loadTools())

export const loadFetchEnvironment = () => readFileSync(join(import.meta.dirname, '..', 'spec', 'fetch', 'environment.yml'), 'utf8')

export const loadResources = (): Resources => ({ tools: loadTools(), testData: loadTestData(), fetchEnvironment: loadFetchEnvironment() })
