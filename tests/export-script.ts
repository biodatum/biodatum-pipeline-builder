// Usage: node tests/export-script.ts <template.json> <data directory>   (stdout: the shell script; writes <data directory>/variables.env with test data URLs)
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { script } from '../src/generator/commands.ts'
import { loadCatalogue, loadTestData } from '../src/load.ts'

const [file, data] = process.argv.slice(2)
const graph = JSON.parse(readFileSync(file, 'utf8'))
const sets = loadTestData().sets
const sample = sets.flatMap((s) => s.samples).find((s) => s.fastq_1 && (s.long_reads || !JSON.stringify(graph).includes('long_reads')))
if (!sample) throw new Error('no test sample fits this template')
const url = (v?: string) => (v ? `'${v}'` : "''")
writeFileSync(join(data, 'variables.env'), `READS_1=${url(sample.fastq_1)}\nREADS_2=${url(sample.fastq_2)}\nLONG_READS=${url(sample.long_reads)}\nASSEMBLY=${url(sample.assembly)}\n`)
process.stdout.write(script(graph, loadCatalogue()))
