// Usage: node tests/check-multiqc.ts <finished run directory>
// Fails if a file gathered by a MultiQC step is missing from MultiQC's list of sources.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'

const run = process.argv[2]
const [header, ...rows] = readFileSync(join(run, 'trace.txt'), 'utf8').trim().split('\n').map((l) => l.split('\t'))
let failed = false
for (const row of rows.filter((r) => r[header.indexOf('name')].startsWith('MULTIQC'))) {
  const [prefix, hash] = row[header.indexOf('hash')].split('/')
  const dir = join(run, 'work', prefix, readdirSync(join(run, 'work', prefix)).find((d) => d.startsWith(hash))!)
  const gathered = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isSymbolicLink()).map((e) => e.name)
  const data = readdirSync(dir).find((d) => d.endsWith('_data') && existsSync(join(dir, d, 'multiqc_sources.txt')))!
  const sources = new Set(readFileSync(join(dir, data, 'multiqc_sources.txt'), 'utf8').trim().split('\n').slice(1)
    .map((l) => basename(l.split('\t').at(-1)!)))
  const missing = gathered.filter((f) => !sources.has(f))
  console.log(`MultiQC: ${gathered.length - missing.length} of ${gathered.length} reports used`)
  if (missing.length) { console.log(`  missing: ${missing.join(' ')}`); failed = true }
}
process.exit(failed ? 1 : 0)
