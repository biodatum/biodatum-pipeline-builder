// Generators that read spec/tools (checks of the generated text; real runs are not covered here).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { nextflow } from '../src/generator/spec/nextflow.ts'
import { CONVERTED, toSpecGraph } from '../src/generator/spec/convert.ts'
import { loadCatalogue } from '../src/load.ts'
import { specProject } from '../src/generator/spec/project.ts'
import { plan } from '../src/generator/spec/plan.ts'
import { snakemake } from '../src/generator/spec/snakemake.ts'
import { loadResources, loadTools } from '../src/load-tools.ts'
import type { Graph } from '../src/generator/types.ts'
import { testedVersions } from '../src/generator/versions.ts'

const tools = loadTools()
const example = (name: string) => JSON.parse(readFileSync(new URL(`../spec/examples/${name}.json`, import.meta.url), 'utf8')) as Graph
const graphs = ['align', 'single_end_retrim']
test('the Nextflow README warns that mamba needs MAMBA_ALWAYS_YES', () => {
  const p = plan(example('align'), tools)
  assert.match(nextflow(p)['README.md'], /export MAMBA_ALWAYS_YES=true/)
  assert.doesNotMatch(snakemake(p)['README.md'], /MAMBA_ALWAYS_YES/)
})
const template = (name: string) => JSON.parse(readFileSync(new URL(`../templates/${name}.json`, import.meta.url), 'utf8')) as Graph
const fullPlan = () => {
  const converted = toSpecGraph(template('short_reads'))
  assert.ok('graph' in converted, JSON.stringify(converted))
  return plan(converted.graph, tools)
}

test('both managers get the tool script and environment unchanged', () => {
  for (const name of graphs) {
    const nf = nextflow(plan(example(name), tools))
    const smk = snakemake(plan(example(name), tools))
    for (const step of plan(example(name), tools).steps) {
      const { id } = step.tool.spec
      const tool = step.tool
      assert.equal(nf[`modules/${id}/resources/usr/bin/${id}.sh`], tool.script)
      assert.equal(smk[`tools/${id}/run.sh`], tool.script)
      assert.equal(nf[`modules/${id}/environment.yml`], tool.environment)
      assert.equal(smk[`tools/${id}/environment.yml`], tool.environment)
    }
  }
})

test('both managers get the same settings and methods text', () => {
  const p = plan(example('align'), tools)
  const nf = nextflow(p)
  const smk = snakemake(p)
  for (const args of ['--length_required 50', '-k 21']) {
    assert.ok(nf['conf/modules.config'].includes(`ext.args = '${args}'`))
    assert.ok(smk.Snakefile.includes(`args = "${args}"`))
  }
  assert.match(p.methods, /fastp v1\.4\.0/)
  assert.match(p.methods, /BWA-MEM v0\.7\.19 .* samtools v1\.22\.1/)
  const methods = (readme: string) => readme.split('## Methods')[1].split('## Tested versions')[0]
  assert.equal(methods(nf['README.md']), methods(smk['README.md']))
  assert.match(nf['README.md'], /\| 25\.04\.6 \| mamba 2\.6\.2 \|/)
  assert.match(smk['README.md'], /\| 9\.27\.2 \| conda 26\.7\.3 \|/)
})

test('every variable a script uses is set by both managers', () => {
  const p = fullPlan()
  const nf = nextflow(p)
  const smk = snakemake(p)
  for (const [id, tool] of Object.entries(tools)) {
    if (!nf[`modules/${id}/main.nf`]) continue
    const used = new Set(tool.script.match(/\b(IN_[A-Z0-9_]+|SAMPLE|PREFIX|THREADS|MEMORY_MB|ARGS)\b/g))
    for (const variable of used) {
      assert.ok(nf[`modules/${id}/main.nf`].includes(`${variable}=`), `nextflow ${id}: ${variable}`)
      assert.ok(smk.Snakefile.includes(`${variable}=`), `snakemake ${id}: ${variable}`)
    }
  }
})

test('output names follow the read layout', () => {
  assert.match(snakemake(plan(example('align'), tools)).Snakefile, /\{sample\}_R2\.fastp\.fastq\.gz/)
  assert.doesNotMatch(snakemake(plan(example('single_end_retrim'), tools)).Snakefile, /_R2/)
})

test('a tool used twice keeps its files apart', () => {
  const p = plan(example('single_end_retrim'), tools)
  assert.match(snakemake(p).Snakefile, /results\/second\/\{sample\}-second\.fastp\.json/)
  assert.match(nextflow(p)['main.nf'], /FASTP as FASTP_SECOND/)
})

test('an invalid graph is refused', () => {
  const graph = example('align')
  graph.edges = graph.edges.filter((e) => e.to !== 'align.index')
  assert.throws(() => plan(graph, tools), /align\.index is not connected/)
})

test('every recorded run has its versions listed for the site', () => {
  const records = Object.values(JSON.parse(readFileSync(new URL('../catalogue/tested.json', import.meta.url), 'utf8'))) as { manager: string; version: string; installer: string }[]
  for (const r of records)
    assert.ok(testedVersions.some((v) => v.manager.toLowerCase() === r.manager && v.version === r.version && v.installer === r.installer), `${r.manager} ${r.version} ${r.installer}`)
})

test('every editor workflow builds for both managers', () => {
  const none = { hash: '', date: '', modified: false }
  for (const name of ['trim_align', 'short_reads', 'read_qc', 'assembly_qc', 'public_variants'])
    for (const manager of ['nextflow', 'snakemake'] as const)
      assert.ok(specProject(manager, template(name), loadResources(), none)['pipeline.graph.json'])
})

test('public data: three downloads, settings that can be changed, and a test of its own', () => {
  const files = specProject('snakemake', template('public_variants'), loadResources(), { hash: '', date: '', modified: false })
  assert.match(files.Snakefile, /rule public_reads:/)
  assert.match(files.Snakefile, /PARAMS\["region"\]/)
  assert.match(files['README.md'], /snakemake --use-conda --cores 4\n/)
  const nf = specProject('nextflow', template('public_variants'), loadResources(), { hash: '', date: '', modified: false })
  assert.match(nf['conf/modules.config'], /\$\{params\.region\}/)
  assert.match(nf['nextflow.config'], /region\s+= 'chr20:10000000-10200000'/)
})

test('samples may lack columns that no step needs together, and test data is included', () => {
  const files = specProject('nextflow', template('read_qc'), loadResources(), { hash: '', date: '', modified: false })
  assert.match(files['main.nf'], /filter \{ _meta, row -> row\.long_reads \}/)
  assert.match(files['assets/test_samplesheet.csv'], /^sample,fastq_1,fastq_2,long_reads\nhuman1,https/)
  assert.match(files['nextflow.config'], /test \{/)
})

// the editor shows versions, settings and methods from the catalogue: they must be those of the downloaded project
test('the catalogue of the editor agrees with the tool definitions', () => {
  const catalogue = loadCatalogue()
  for (const [module, { tool }] of Object.entries(CONVERTED)) {
    const [shown, built] = [catalogue[module], tools[tool]]
    assert.ok(Object.values(built.versions).includes(shown.version), `${module}: version ${shown.version} is not in spec/tools/${tool}/environment.yml`)
    assert.deepEqual(built.spec.options ?? [], shown.options ?? [], `${module}: settings`)
    assert.deepEqual(built.spec.outputs.map((o) => o.id).filter((o) => o in shown.outputs).sort(), Object.keys(shown.outputs).sort(), `${module}: outputs`)
  }
})

test('a sample with only some of the files a step needs stops both managers at the start', () => {
  const build = (manager: 'nextflow' | 'snakemake') => specProject(manager, template('assembly_qc'), loadResources(), { hash: '', date: '', modified: false })
  const nf = build('nextflow')
  assert.match(nf['main.nf'], /\[ row\.assembly, row\.long_reads \]\.any\(\) && !\[ row\.assembly, row\.long_reads \]\.every\(\).*step inspect needs assembly and long_reads/)
  assert.match(build('snakemake').Snakefile, /step inspect needs assembly and long_reads/)
  assert.match(nf['README.md'], /sample,fastq_1,fastq_2,long_reads,assembly\ns1,\/path\/s1_R1/)
})
