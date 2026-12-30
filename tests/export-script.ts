// Usage: node tests/export-script.ts <template.json> <data directory> <conda cache directory>
// stdout: the shell script, each step with the environment of its tool from the cache;
// writes <data directory>/variables.tsv and samplesheet.urls.csv: the addresses of the test data
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandsOf, script } from '../src/generator/commands.ts'
import { loadTools } from '../src/load-tools.ts'
import { toSpecGraph } from '../src/generator/spec/convert.ts'
import { plan } from '../src/generator/spec/plan.ts'
import { testRows, testSet } from '../src/generator/spec/test.ts'
import { loadTestData } from '../src/load.ts'

const [file, data, cache] = process.argv.slice(2)
const graph = JSON.parse(readFileSync(file, 'utf8'))
const tools = loadTools()
const converted = toSpecGraph(graph, loadTools())
if ('reason' in converted) throw new Error(converted.reason)
const test = testSet(plan(converted.graph, tools), loadTestData())
if (!test) throw new Error('no test data fits this template')
// all samples of the test data, as in a test run of the projects
if (test.columns.length) writeFileSync(join(data, 'samplesheet.urls.csv'), testRows(test))
writeFileSync(join(data, 'variables.tsv'), Object.entries(test.references).map(([param, url]) => `${param.toUpperCase()}\t${url}\n`).join(''))
/** An environment of the cache holding exactly the versions a tool pins. */
function environmentOf(versions: Record<string, string>): string {
  const found = readdirSync(cache).filter((d) => d.startsWith('env-') && existsSync(join(cache, d, 'conda-meta'))).sort().find((d) => {
    const packages = readdirSync(join(cache, d, 'conda-meta'))
    return Object.entries(versions).every(([name, version]) => packages.some((p) => p.startsWith(`${name}-${version}-`)))
  })
  if (!found) throw new Error(`no environment with ${JSON.stringify(versions)} in ${cache}`)
  return join(cache, found, 'bin')
}
let text = script(graph, tools)
for (const { step } of commandsOf(graph, tools))
  text = text.replace(new RegExp(`(\\(cd "?work/${step.id}(/\\$SAMPLE)?"? && env )`), `$1PATH="${environmentOf(step.tool.versions)}:$PATH" `)
process.stdout.write(text)
