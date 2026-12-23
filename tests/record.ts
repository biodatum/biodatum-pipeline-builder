// Usage: node tests/record.ts <template> <finished test run directory> <Nextflow version> <profile> <"mamba X" or "conda X">
// Records a successful end-to-end run in catalogue/tested.json; the editor shows "Tested" for that exact code.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { addHeader } from '../src/generator/disclaimer.ts'
import { stripMarker } from '../src/generator/marker.ts'
import { fingerprint, type TestRecord } from '../src/generator/fingerprint.ts'
import { generate } from '../src/generator/generate.ts'
import { loadCatalogue, loadSources, loadTestData, root } from '../src/load.ts'
import { testedVersions } from '../src/generator/versions.ts'

const [template, run, nextflow, profile, installer] = process.argv.slice(2)
if (!installer) throw new Error('usage: record.ts <template> <run directory> <Nextflow version> <profile> <conda or mamba version>')
const graph = JSON.parse(readFileSync(join(root, 'templates', `${template}.json`), 'utf8'))
const [catalogue, sources, testData] = [loadCatalogue(), loadSources(), loadTestData()]

// the code that ran must be the code that is generated now
// (not the README: the written one also names the builder revision)
for (const [path, content] of Object.entries(generate(graph, catalogue, sources, testData).files)) {
  if (path === 'README.md') continue
  if (stripMarker(readFileSync(join(run, path), 'utf8')) !== addHeader(path, content)) throw new Error(`${path} differs from the current generator output`)
}
const [header, ...rows] = readFileSync(join(run, 'trace.txt'), 'utf8').trim().split('\n').map((l) => l.split('\t'))
const status = header.indexOf('status')
if (!rows.length || rows.some((r) => r[status] !== 'COMPLETED' && r[status] !== 'CACHED')) throw new Error('not every task completed')

const file = join(root, 'catalogue', 'tested.json')
const records: Record<string, TestRecord> = JSON.parse(readFileSync(file, 'utf8'))
for (const [key, record] of Object.entries(records)) if (record.template === template) delete records[key]
const date = new Date().toISOString().slice(0, 10)
records[fingerprint(graph, catalogue, sources, testData)] = { template, date, nextflow, installer, profile, tasks: rows.length }
writeFileSync(file, JSON.stringify(records, null, 2) + '\n')
// the versions shown on the site must include what was just recorded
if (!testedVersions.some((v) => v.generator === 'editor' && v.version === nextflow && v.installer === installer))
  console.warn(`add Nextflow ${nextflow} with ${installer} to catalogue/versions.json`)
console.log(`recorded ${template}: ${rows.length} tasks`)
