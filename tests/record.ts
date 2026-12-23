// Usage: node tests/record.ts <template> <finished test run directory> <nextflow|snakemake> <version> <"mamba X" or "conda X">
// Records a successful end-to-end run in catalogue/tested.json; the editor shows "Tested" for that exact code.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectFingerprint, type TestRecord } from '../src/generator/fingerprint.ts'
import { stripMarker } from '../src/generator/marker.ts'
import { specProject, type Manager } from '../src/generator/spec/project.ts'
import { testedVersions } from '../src/generator/versions.ts'
import { loadResources } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const [template, run, manager, version, installer] = process.argv.slice(2) as [string, string, Manager, string, string]
if (!installer || (manager !== 'nextflow' && manager !== 'snakemake'))
  throw new Error('usage: record.ts <template> <run directory> <nextflow|snakemake> <version> <conda or mamba version>')
const graph = JSON.parse(readFileSync(join(root, 'templates', `${template}.json`), 'utf8'))
const resources = loadResources()
const none = { hash: '', date: '', modified: false }

// the code that ran must be the code that is generated now (not the README: it also names the builder revision)
for (const [path, content] of Object.entries(specProject(manager, graph, resources, none))) {
  if (path === 'README.md') continue
  if (stripMarker(readFileSync(join(run, path), 'utf8')) !== stripMarker(content)) throw new Error(`${path} differs from the current generator output`)
}

let tasks: number
if (manager === 'nextflow') {
  const [header, ...rows] = readFileSync(join(run, 'trace.txt'), 'utf8').trim().split('\n').map((l) => l.split('\t'))
  const status = header.indexOf('status')
  if (!rows.length || rows.some((r) => r[status] !== 'COMPLETED' && r[status] !== 'CACHED')) throw new Error('not every task completed')
  tasks = rows.length
} else {
  const done = /(\d+) of (\d+) steps \(100%\) done/.exec(existsSync(join(run, 'run.log')) ? readFileSync(join(run, 'run.log'), 'utf8') : '')
  if (!done) throw new Error('not every step completed')
  tasks = Number(done[2])
}

const file = join(root, 'catalogue', 'tested.json')
const records: Record<string, TestRecord> = JSON.parse(readFileSync(file, 'utf8'))
for (const [key, record] of Object.entries(records)) if (record.template === template && record.manager === manager) delete records[key]
const date = new Date().toISOString().slice(0, 10)
const profile = manager === 'nextflow' ? '-profile test,mamba' : '--configfile test/config.yaml'
records[projectFingerprint(specProject(manager, { ...graph, name: 'pipeline', description: '' }, resources, none))] = { template, date, manager, version, installer, profile, tasks }
writeFileSync(file, JSON.stringify(records, null, 2) + '\n')
// the versions shown on the site must include what was just recorded
const name = manager === 'nextflow' ? 'Nextflow' : 'Snakemake'
if (!testedVersions.some((v) => v.manager === name && v.version === version && v.installer === installer))
  console.warn(`add ${name} ${version} with ${installer} to catalogue/versions.json`)
console.log(`recorded ${template} (${manager}): ${tasks} tasks`)
