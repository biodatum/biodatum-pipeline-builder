// Node-only loading of spec/tools.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import type { ToolSpec, Tools } from './generator/spec/plan.ts'

export function loadTools(dir = join(import.meta.dirname, '..', 'spec', 'tools')): Tools {
  return Object.fromEntries(readdirSync(dir).sort().map((id) => {
    const read = (file: string) => readFileSync(join(dir, id, file), 'utf8')
    const environment = read('environment.yml')
    const dependencies = (parse(environment) as { dependencies: string[] }).dependencies
    const versions = Object.fromEntries(dependencies.map((d) => d.split('::').pop()!.split('=')))
    return [id, { spec: parse(read('tool.yml')) as ToolSpec, script: read('run.sh'), environment, versions }]
  }))
}
