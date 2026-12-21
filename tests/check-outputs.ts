// Usage: node tests/check-outputs.ts <finished test run directory>
// Checks that the outputs of a finished run are plausible, not only that every task completed:
//   * every samtools flagstat report counts reads and at least 1 % of them are mapped;
//   * every fastp JSON reports reads; every VCF is readable and holds at least one record (BCFTOOLS: env BCFTOOLS or PATH);
//   * a run that fetched public data (results/public/*.truth.vcf.gz) is compared with the benchmark: SNVs inside the confident regions,
//     exact position and alleles, recall and precision at least 0.95 (measured 1.00 / 1.00 on 2026-12-03 in chr20:10,000,000-10,200,000).
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const run = process.argv[2]
if (!run) throw new Error('usage: check-outputs.ts <run directory>')
const results = join(run, 'results')
const bcftools = process.env.BCFTOOLS ?? 'bcftools'
const problems: string[] = []
const notes: string[] = []
const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  return statSync(p).isDirectory() ? walk(p) : [p]
})
const files = existsSync(results) ? walk(results) : []
if (!files.length) problems.push('no results directory')

for (const f of files.filter((p) => p.endsWith('.flagstat'))) {
  const text = readFileSync(f, 'utf8')
  const total = Number(/^(\d+) \+ \d+ in total/m.exec(text)?.[1])
  const mapped = Number(/^(\d+) \+ \d+ mapped/m.exec(text)?.[1])
  if (!(total > 0)) problems.push(`${f}: no reads counted`)
  else if (mapped / total < 0.01) problems.push(`${f}: only ${(100 * mapped / total).toFixed(2)} % of ${total} reads mapped`)
  else notes.push(`${f.replace(run + '/', '')}: ${total} reads, ${(100 * mapped / total).toFixed(1)} % mapped`)
}
for (const f of files.filter((p) => p.endsWith('.fastp.json'))) {
  const n = JSON.parse(readFileSync(f, 'utf8')).summary?.before_filtering?.total_reads
  if (!(n > 0)) problems.push(`${f}: fastp reports no reads`)
}
const vcf = (f: string, args: string[] = []) => execFileSync(bcftools, ['view', '-H', ...args, f], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').filter(Boolean)
for (const f of files.filter((p) => /\.vcf\.gz$/.test(p) && !/truth/.test(p))) {
  try { if (!vcf(f).length) problems.push(`${f}: no records`) } catch (e) { problems.push(`${f}: not readable (${(e as Error).message.split('\n')[0]})`) }
}

for (const truth of files.filter((p) => p.endsWith('.truth.vcf.gz'))) {
  const bed = truth.replace(/\.truth\.vcf\.gz$/, '.confident.bed')
  const calls = files.filter((p) => /gatk4_haplotypecaller\/.*\.vcf\.gz$/.test(p))
  if (!existsSync(bed) || calls.length !== 1) { problems.push('benchmark comparison needs the confident-region BED and exactly one HaplotypeCaller VCF'); continue }
  const key = (f: string) => new Set(vcf(f, ['-v', 'snps', '-R', bed]).map((l) => l.split('\t').filter((_, i) => [0, 1, 3, 4].includes(i)).join(':')))
  const [t, c] = [key(truth), key(calls[0])]
  const tp = [...c].filter((k) => t.has(k)).length
  const recall = tp / t.size, precision = tp / c.size
  notes.push(`benchmark SNVs in confident regions: truth ${t.size}, called ${c.size}, shared ${tp}, recall ${recall.toFixed(3)}, precision ${precision.toFixed(3)}`)
  if (!(t.size >= 50)) problems.push(`only ${t.size} benchmark SNVs in the region: too few to judge`)
  else if (recall < 0.95 || precision < 0.95) problems.push(`benchmark agreement too low: recall ${recall.toFixed(3)}, precision ${precision.toFixed(3)}`)
}
for (const n of notes) console.log('  ' + n)
if (problems.length) { for (const p of problems) console.error('CHECK FAILED: ' + p); process.exit(1) }
console.log('  outputs plausible')
