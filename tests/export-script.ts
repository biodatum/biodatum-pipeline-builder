// Usage: node tests/export-script.ts <template.json> <data directory> <conda cache directory>
// stdout: the shell script, each step with the environment of its tool from the cache; writes <data directory>/variables.tsv: the addresses of the test data for the script's variables
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { commandsOf, script } from '../src/generator/commands.ts'
import { toSpecGraph } from '../src/generator/spec/convert.ts'
import { plan } from '../src/generator/spec/plan.ts'
import { testSet } from '../src/generator/spec/test.ts'
import { loadTestData } from '../src/load.ts'
import { loadTools } from '../src/load-tools.ts'

const [file, data, cache] = process.argv.slice(2)
const graph = JSON.parse(readFileSync(file, 'utf8'))
const tools = loadTools()
const converted = toSpecGraph(graph)
if ('reason' in converted) throw new Error(converted.reason)
const test = testSet(plan(converted.graph, tools), loadTestData())
if (!test) throw new Error('no test data fits this template')
// one sample that has every column, or else each column from the first sample that has it
const complete = test.samples.find((s) => test.columns.every((c) => s[c]))
const valueOf = (c: string) => (complete ?? test.samples.find((s) => s[c]))![c]
const names: Record<string, string> = { fastq_1: 'READS_1', fastq_2: 'READS_2', long_reads: 'LONG_READS', assembly: 'ASSEMBLY' }
const rows = [
  ...test.columns.map((c) => [names[c], valueOf(c)]),
  ...Object.entries(test.references).map(([param, url]) => [param.toUpperCase(), url]),
]
writeFileSync(join(data, 'variables.tsv'), rows.map((r) => r.join('\t') + '\n').join(''))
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
// the sample's name in the test data, so that the files are named as in a test run of the projects
const named = (complete ?? test.samples[0])?.sample
if (named) text = text.replace(/^SAMPLE=.*$/m, `SAMPLE=${named}`)
for (const { step } of commandsOf(graph, tools))
  text = text.replace(`(cd work/${step.id} && env `, `(cd work/${step.id} && env PATH="${environmentOf(step.tool.versions)}:$PATH" `)
process.stdout.write(text)
