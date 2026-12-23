import { argumentsOf } from './options.ts'
import { DATASETS, PUBLIC_MODULES, REGION, SEED, chromosomeOf } from './public.ts'
import type { Catalogue, Column, Graph, GraphNode, Slot, Sources, TestData } from './types.ts'
import { validate, type Connection } from './validate.ts'
import { testedSection } from './versions.ts'

type ModuleNode = Extract<GraphNode, { type: 'module' }>
type PublicNode = Extract<GraphNode, { type: 'public' }>
type Scope = 'sample' | 'ref'
interface Channel { expr: string; scope: Scope }
interface Wired { slot: Slot; sources: Channel[]; name: string }

export interface Project {
  /** Text files of the generated pipeline: relative path -> content. */
  files: Record<string, string>
  /** Module directories to copy into modules/ unchanged. */
  modules: string[]
}

const indent = (text: string, n = 4) => text.split('\n').map((l) => (l ? ' '.repeat(n) + l : l)).join('\n')

export function generate(graph: Graph, catalogue: Catalogue, sources: Sources, testData?: TestData): Project {
  const { errors, order, connections } = validate(graph, catalogue)
  if (errors.length) throw new Error(`invalid graph:\n  ${errors.join('\n  ')}`)

  // Process name of each node; a module used twice is included under an alias.
  const uses = new Map<string, number>()
  for (const n of order) uses.set(n.module, (uses.get(n.module) ?? 0) + 1)
  const alias = new Map<string, string>()
  for (const n of order) {
    const base = catalogue[n.module].process
    alias.set(n.id, uses.get(n.module)! > 1 ? `${base}_${n.id.toUpperCase()}` : base)
  }

  const samples = graph.nodes.find((n) => n.type === 'samples')
  const references = graph.nodes.filter((n) => n.type === 'reference')
  const fetched = graph.nodes.find((n): n is PublicNode => n.type === 'public')
  const usedColumns = new Set(connections.filter((c) => c.from.node.type === 'samples').map((c) => c.from.output as Column))
  const scopes = new Map<string, Scope>()
  const body: string[] = []

  const channelOf = (c: Connection['from']): Channel => {
    if (c.node.type === 'samples') return { expr: `ch_${c.output}`, scope: 'sample' }
    if (c.node.type === 'reference') return { expr: `ch_${c.node.param}`, scope: 'ref' }
    if (c.node.type === 'public') return { expr: `ch_public_${c.output}`, scope: c.output === 'reads' ? 'sample' : 'ref' }
    return { expr: `${alias.get(c.node.id)}.out.${c.output}`, scope: scopes.get(c.node.id)! }
  }

  for (const node of order) {
    const spec = catalogue[node.module]
    const name = alias.get(node.id)!
    const before: string[] = []

    // Wire every argument.
    const args = spec.args.map((arg) => {
      if (!('tuple' in arg)) return arg
      const slots: Wired[] = arg.tuple.map((slot) => ({
        slot,
        name: slot.port,
        sources: connections.filter((c) => c.to.node.id === node.id && c.to.port === slot.port).map((c) => channelOf(c.from)),
      }))
      return { slots }
    })
    const tupleArgs = args.filter((a) => 'slots' in a)
    const isSampleArg = (a: { slots: Wired[] }) => a.slots.some((s) => !s.slot.collect && s.sources[0]?.scope === 'sample')
    const sampleArgs = tupleArgs.filter(isSampleArg)
    scopes.set(node.id, sampleArgs.length ? 'sample' : 'ref')

    // Several per-sample inputs must be matched by sample before the call, across all arguments.
    let shared: Map<{ slots: Wired[] }, string> | undefined
    if (sampleArgs.length > 1) {
      const perSample = sampleArgs.flatMap((a) => a.slots.filter((s) => s.sources[0]?.scope === 'sample'))
      const refs = sampleArgs.flatMap((a) => a.slots.filter((s) => s.sources[0]?.scope === 'ref'))
      const variable = `in_${node.id}`
      shared = new Map()
      const branches = sampleArgs.map((a, i) => {
        shared!.set(a, `${variable}.input${i + 1}`)
        return `input${i + 1}: ${tupleLiteral(a.slots)}`
      })
      before.push(`${variable} = ${matched(perSample, refs)}\n    .multiMap { ${['meta', ...perSample.map((s) => s.name), ...refs.map((s) => s.name)].join(', ')} ->\n        ${branches.join('\n        ')}\n    }`)
    }

    const call = args.map((arg) => {
      if ('value' in arg) return literal(arg.value)
      const slots = arg.slots
      if (shared?.has(arg)) return shared.get(arg)!
      if (slots.some((s) => s.slot.collect)) return collected(node, slots, before)
      const wired = slots.filter((s) => s.sources.length)
      if (!wired.length) return `[ [:], ${slots.map(() => '[]').join(', ')} ]`
      // A single channel that already has the shape [ meta, file ] is passed on as it is.
      if (slots.length === 1) return wired[0].sources[0].expr
      const perSample = wired.filter((s) => s.sources[0].scope === 'sample')
      const refs = wired.filter((s) => s.sources[0].scope === 'ref')
      const names = ['meta', ...perSample.map((s) => s.name), ...refs.map((s) => s.name)].join(', ')
      const source = matched(perSample, refs)
      const first = perSample.length || refs.length === 1 ? '' : '\n    .first()'
      return `${source}\n    .map { ${names} -> ${tupleLiteral(slots)} }${first}`
    })

    const inline = call.map((expr, i) => {
      if (!expr.includes('\n')) return expr
      const variable = `in_${node.id}_${i + 1}`
      before.push(`${variable} = ${expr}`)
      return variable
    })
    body.push([`// ${node.id}: ${spec.id}`, ...before, `${name}(${inline.length > 1 ? `\n    ${inline.join(',\n    ')}\n` : inline[0]})`].join('\n'))
  }

  const includes = order.map((n) => {
    const spec = catalogue[n.module]
    const name = alias.get(n.id)!
    const as = name === spec.process ? spec.process : `${spec.process} as ${name}`
    return `include { ${as} } from './modules/${spec.id}/main'`
  })

  // The first public data set that provides every input of this pipeline.
  // A pipeline that only fetches public data needs no files: its test profile just limits the resources.
  const test = usedColumns.size
    ? testData?.sets.find((s) => headers(usedColumns).every((h) => s.samples.some((row) => row[h])) && references.every((r) => s.references[r.param]))
    : fetched && !references.length && testData
      ? { id: 'public', label: `the region of ${fetched.dataset} selected in the pipeline`, samples: [], references: {} }
      : undefined

  const files: Record<string, string> = {
    'main.nf': mainNf(graph, includes, samples ? usedColumns : new Set(), references, body,
      // MultiQC does not publish its version to the topic (nf-core convention), so it is added here
      order.filter((n) => n.module === 'nf-core/multiqc').map((n) => `\n    .mix(${alias.get(n.id)}.out.versions)`).join(''), fetched),
    'nextflow.config': nextflowConfig(graph, usedColumns.size > 0, references, test, fetched),
    'conf/base.config': BASE_CONFIG,
    'conf/modules.config': modulesConfig(order, catalogue, alias, fetched),
    'nextflow_schema.json': schema(graph, usedColumns.size > 0, references, fetched),
    'modules.json': modulesJson(graph, order, catalogue, sources),
    'README.md': readme(graph, order, catalogue, usedColumns, references, sources, test && { set: test, source: fetched && !usedColumns.size ? 'Genome in a Bottle' : testData!.source }, fetched),
    'pipeline.graph.json': JSON.stringify({ ...graph, layout: undefined }, null, 2) + '\n',
  }
  if (usedColumns.size) files['assets/samplesheet.csv'] = exampleSamplesheet(usedColumns)
  if (test && usedColumns.size) {
    const columns = headers(usedColumns)
    const rows = test.samples.map((row) => [row.sample, ...columns.map((h) => row[h] ?? '')].join(','))
    files['assets/test_samplesheet.csv'] = [`sample,${columns.join(',')}`, ...rows].join('\n') + '\n'
  }
  return { files, modules: [...(fetched ? PUBLIC_MODULES : []), ...new Set(order.map((n) => n.module))] }
}

function literal(value: unknown): string {
  if (Array.isArray(value)) return value.length ? `[ ${value.map(literal).join(', ')} ]` : '[]'
  return typeof value === 'string' ? `'${value.replace(/[\\']/g, '\\$&')}'` : String(value)
}

const tupleLiteral = (slots: Wired[]) => `[ meta, ${slots.map((s) => (s.sources.length ? s.name : '[]')).join(', ')} ]`

/** [ meta, sample1, sample2, ..., ref1, ref2, ... ] with per-sample channels matched on meta. */
function matched(perSample: Wired[], refs: Wired[]): string {
  const [head, ...joins] = perSample.length ? perSample : refs.slice(0, 1)
  const combines = perSample.length ? refs : refs.slice(1)
  let out = head.sources[0].expr
  for (const s of joins) out += `\n    .join(${s.sources[0].expr}, failOnMismatch: true, failOnDuplicate: true)`
  // The list wrapper keeps a file list (e.g. paired reads) as one element.
  for (const s of combines) out += `\n    .combine(${s.sources[0].expr}.map { item -> [ item[1] ] })`
  return out
}

/** Argument with a slot that gathers files from many channels. */
function collected(node: ModuleNode, slots: Wired[], before: string[]): string {
  const gather = slots.find((s) => s.slot.collect)!
  const variable = `files_${node.id}`
  const mixed = gather.sources.map((s) => `${s.expr}.map { item -> item[1] }`)
  before.push(`${variable} = channel.empty()\n    .mix(\n        ${mixed.join(',\n        ')}\n    )\n    .flatten()\n    .collect()`)
  const rest = slots.map((s) => (s.slot.collect ? 'files' : '[]'))
  return `${variable}.map { files -> [ [ id: '${node.id}' ], ${rest.join(', ')} ] }`
}

function mainNf(graph: Graph, includes: string[], columns: Set<Column>, references: Extract<GraphNode, { type: 'reference' }>[], body: string[], extraVersions: string, fetched?: PublicNode): string {
  const setup: string[] = []
  if (fetched) {
    const data = DATASETS[fetched.dataset]
    includes = [...['reference', 'reads', 'truth'].map((m) => `include { GIAB_${m.toUpperCase()} } from './modules/local/giab/${m}/main'`), ...includes]
    setup.push(`// public data, fetched by region from its publisher
if( !(params.region ==~ /${REGION.source.replaceAll('/', '\\/')}/) ) { error "Invalid --region: '\${params.region}'" }
if( !((params.keep_fraction as double) > 0 && (params.keep_fraction as double) <= 1) ) { error "--keep_fraction must be between 0 and 1" }
def public_meta = [ id: '${fetched.dataset}', single_end: false ]
def chromosome = params.region.tokenize(':')[0]
GIAB_REFERENCE(channel.value([ [ id: chromosome ], '${data.fasta}', chromosome ]))
ch_public_reference = GIAB_REFERENCE.out.fasta
GIAB_READS(channel.of([ public_meta, '${data.bam}', params.region, params.keep_fraction, ${SEED} ]))
ch_public_reads = GIAB_READS.out.reads
// the variants known to be true in this region, saved for comparison
GIAB_TRUTH(channel.of([ public_meta, '${data.truthVcf}', params.region ]), file('${data.truthBed}'))`)
  }
  for (const r of references) {
    setup.push(`if( !params.${r.param} ) { error "Please provide --${r.param}" }\nch_${r.param} = channel.value([ [ id: '${r.param}' ], file(params.${r.param}, checkIfExists: true) ])`)
  }
  if (columns.size) {
    setup.push(`if( !params.input ) { error "Please provide --input <samplesheet.csv>" }
def seen = [] as Set
ch_samples = channel.fromPath(params.input, checkIfExists: true)
    .splitCsv(header: true, strip: true)
    .map { row ->
        if( !(row.sample ==~ /[A-Za-z0-9._-]+/) ) { error "Samplesheet: invalid or missing sample name: '\${row.sample}'" }
        if( !seen.add(row.sample) ) { error "Samplesheet: sample '\${row.sample}' appears twice" }
        [ [ id: row.sample, single_end: !row.fastq_2 ], row ]
    }`)
    const input = (f: string) => `file(row.${f}, checkIfExists: true)`
    if (columns.has('reads'))
      setup.push(`ch_reads = ch_samples
    .filter { _meta, row -> row.fastq_1 }
    .map { meta, row -> [ meta, row.fastq_2 ? [ ${input('fastq_1')}, ${input('fastq_2')} ] : [ ${input('fastq_1')} ] ] }`)
    for (const column of ['long_reads', 'assembly'] as const) {
      if (columns.has(column))
        setup.push(`ch_${column} = ch_samples
    .filter { _meta, row -> row.${column} }
    .map { meta, row -> [ meta, ${input(column)} ] }`)
    }
  }
  const versions = `// tool versions
channel.topic('versions')${extraVersions}
    .unique()
    .map { process, tool, version -> "\${process}\\t\${tool}\\t\${version.toString().trim()}" }
    .collectFile(name: 'software_versions.tsv', storeDir: "\${params.outdir}/pipeline_info", newLine: true, sort: true)`

  return `#!/usr/bin/env nextflow
// ${graph.name} -- generated by the Biodatum pipeline builder

${includes.join('\n')}

workflow {
${indent([...setup, ...body, versions].join('\n\n'))}
}
`
}

function nextflowConfig(graph: Graph, hasSamples: boolean, references: Extract<GraphNode, { type: 'reference' }>[], test?: TestData['sets'][number], fetched?: PublicNode): string {
  const testProfile = test
    ? `    // small public data: checks that the pipeline runs on this machine, not that its results are right
    test {
${hasSamples ? '        params.input      = "\${projectDir}/assets/test_samplesheet.csv"\n' : ''}${references.map((r) => `        params.${r.param.padEnd(10)} = '${test.references[r.param]}'\n`).join('')}        params.max_cpus   = 4
        params.max_memory = '15.GB'
        process.resourceLimits = [ cpus: 4, memory: '15.GB' ]
    }\n`
    : ''
  const params = [
    ...(hasSamples ? ['input      = null'] : []),
    ...references.map((r) => `${r.param.padEnd(10)} = null`),
    ...(fetched ? [`region     = '${fetched.region}'`, `keep_fraction = ${fetched.fraction}`] : []),
    "outdir     = 'results'",
    'max_cpus   = 8',
    "max_memory = '30.GB'",
  ]
  return `manifest {
    name            = '${graph.name}'
    nextflowVersion = '>=25.04.0'
    mainScript      = 'main.nf'
}

params {
${indent(params.join('\n'))}
}

includeConfig 'conf/base.config'
includeConfig 'conf/modules.config'

profiles {
${testProfile}    conda {
        conda.enabled  = true
        conda.channels = [ 'conda-forge', 'bioconda' ]
    }
    mamba {
        conda.enabled  = true
        conda.useMamba = true
        // mamba 2 asks for confirmation when it creates an environment: set MAMBA_ALWAYS_YES=true before the run
        conda.channels = [ 'conda-forge', 'bioconda' ]
    }
}
`
}

const BASE_CONFIG = `process {
    shell = [ '/bin/bash', '-euo', 'pipefail' ]
    resourceLimits = [ cpus: params.max_cpus as int, memory: params.max_memory as nextflow.util.MemoryUnit ]

    cpus   = 1
    memory = '6.GB'

    withLabel: process_single { cpus = 1;  memory = '6.GB' }
    withLabel: process_low    { cpus = 2;  memory = '12.GB' }
    withLabel: process_medium { cpus = 6;  memory = '36.GB' }
    withLabel: process_high   { cpus = 12; memory = '72.GB' }
}
`

function modulesConfig(order: ModuleNode[], catalogue: Catalogue, alias: Map<string, string>, fetched?: PublicNode): string {
  const uses = (module: string) => order.filter((n) => n.module === module).length
  const blocks = order.map((node) => {
    const spec = catalogue[node.module]
    const lines: string[] = []
    const userArgs = argumentsOf(spec, node)
    // "{node}" and "{userArgs}" are placeholders in the catalogue expressions; both values are restricted to safe characters.
    const fill = (expr: string) => expr.replaceAll('{node}', node.id).replaceAll('{userArgs}', userArgs).replace(/ +(?=['"]( \})?$)/, '')
    const argsInConfig = spec.config?.args?.includes('{userArgs}')
    if (spec.userArgs && userArgs && !argsInConfig) lines.push(`ext.${spec.userArgs} = '${userArgs}'`)
    if (spec.config?.args) lines.push(`ext.args = ${fill(spec.config.args)}`)
    // A module used in several steps gets the step in its file names, so reports do not overwrite each other.
    const prefix = uses(node.module) > 1 ? '{ "${meta.id}-{node}" }' : spec.config?.prefix
    if (prefix) lines.push(`ext.prefix = ${fill(prefix)}`)
    lines.push(`publishDir = [ path: { "\${params.outdir}/${node.id}" }, mode: 'copy' ]`)
    return `    withName: '${alias.get(node.id)}' {\n${indent(lines.join('\n'), 8)}\n    }`
  })
  // the fetched files are saved too, so they can be looked at and used outside the pipeline
  if (fetched) blocks.unshift(`    withName: 'GIAB_.*' {\n        publishDir = [ path: { "\${params.outdir}/${fetched.id}" }, mode: 'copy' ]\n    }`)
  return `process {\n${blocks.join('\n')}\n}\n`
}

function schema(graph: Graph, hasSamples: boolean, references: Extract<GraphNode, { type: 'reference' }>[], fetched?: PublicNode): string {
  const properties: Record<string, object> = {}
  if (hasSamples) properties.input = { type: 'string', format: 'file-path', description: 'Samplesheet (CSV)' }
  for (const r of references) properties[r.param] = { type: 'string', format: 'file-path', description: `Reference file (${r.dataType})` }
  const required = Object.keys(properties)
  if (fetched) {
    properties.region = { type: 'string', pattern: REGION.source, default: fetched.region, description: `Region of ${fetched.dataset} to fetch (GRCh38)` }
    properties.keep_fraction = { type: 'number', exclusiveMinimum: 0, maximum: 1, default: fetched.fraction, description: 'Fraction of the read pairs to keep' }
  }
  properties.outdir = { type: 'string', format: 'directory-path', default: 'results' }
  properties.max_cpus = { type: 'integer', default: 8 }
  properties.max_memory = { type: 'string', default: '30.GB' }
  return JSON.stringify({ $schema: 'https://json-schema.org/draft/2020-12/schema', title: graph.name, type: 'object', required, properties }, null, 2) + '\n'
}

function modulesJson(graph: Graph, order: ModuleNode[], catalogue: Catalogue, sources: Sources): string {
  const repos: Record<string, { modules: Record<string, Record<string, object>> }> = {}
  for (const id of new Set(order.map((n) => catalogue[n.module].id))) {
    const [org, ...rest] = id.split('/')
    const source = sources[org]
    repos[source.url] ??= { modules: { [org]: {} } }
    repos[source.url].modules[org][rest.join('/')] = { branch: source.branch, git_sha: source.commit, installed_by: ['modules'] }
  }
  return JSON.stringify({ name: graph.name, homePage: '', repos }, null, 2) + '\n'
}

const COLUMN_HEADERS: Record<Column, string[]> = { reads: ['fastq_1', 'fastq_2'], long_reads: ['long_reads'], assembly: ['assembly'] }
const COLUMN_EXAMPLES: Record<string, string> = {
  fastq_1: '/path/to/sample1_R1.fastq.gz',
  fastq_2: '/path/to/sample1_R2.fastq.gz',
  long_reads: '/path/to/sample1_long.fastq.gz',
  assembly: '/path/to/sample1.fasta.gz',
}

function headers(columns: Set<Column>): string[] {
  return (Object.keys(COLUMN_HEADERS) as Column[]).filter((c) => columns.has(c)).flatMap((c) => COLUMN_HEADERS[c])
}

function exampleSamplesheet(columns: Set<Column>): string {
  const h = headers(columns)
  return `sample,${h.join(',')}\nsample1,${h.map((c) => COLUMN_EXAMPLES[c]).join(',')}\n`
}

function readme(graph: Graph, order: ModuleNode[], catalogue: Catalogue, columns: Set<Column>, references: Extract<GraphNode, { type: 'reference' }>[], sources: Sources, test?: { set: TestData['sets'][number]; source: string }, fetched?: PublicNode): string {
  const options = [...(columns.size ? ['--input samplesheet.csv'] : []), ...references.map((r) => `--${r.param} <file>`)]
  const rows = order.map((n) => `| ${n.id} | ${catalogue[n.module].id} |`)
  return `# ${graph.name}

${graph.description ?? ''}

Generated by the Biodatum pipeline builder. Requires Nextflow >= 25.04 and conda or mamba.

## Run
\`\`\`
nextflow run main.nf -profile conda ${options.join(' ')}
\`\`\`
With \`-profile mamba\` (faster), first run \`export MAMBA_ALWAYS_YES=true\`; otherwise mamba waits for a confirmation that cannot be given and the run hangs.
Set \`--max_cpus\` and \`--max_memory\` to what your machine has.
${test ? `
## Test on your machine
\`\`\`
export MAMBA_ALWAYS_YES=true
nextflow run main.nf -profile test,mamba
\`\`\`
(or \`-profile test,conda\`). Data: ${test.set.label}, from ${test.source}; Nextflow downloads it. The test uses at most 4 CPUs and requests at most 15 GB of memory.${order.some((n) => n.module === 'nf-core/yak/count') ? ' `yak count` allocates its k-mer filter in full (about 16 GB with `-b 37`), whatever the data size.' : ''}
The first run also builds the software environments (several GB). A successful test means every task completed on this machine; it does not check the results.
` : ''}${columns.size ? `\n## Samplesheet\nColumns: \`sample,${headers(columns).join(',')}\` (see \`assets/samplesheet.csv\`). Leave a cell empty if a sample has no such file; a step that needs several files of one sample stops with an error if one is missing.\n` : ''}
${fetched ? `
## Public data
The pipeline downloads reads of ${DATASETS[fetched.dataset].label}, for the region \`${fetched.region}\` (change with \`--region\`; keep more or fewer read pairs with \`--keep_fraction\`), the reference sequence of that chromosome, and the variants known to be true there (\`results/${fetched.id}/\`).
These reads were chosen because they had already been aligned to the region, so more of them map than in real data; pairs with a mate outside the region are left out. The region limits how much is downloaded, apart from the alignment index (9 MB) and the list of confident intervals (11 MB).
Data are fetched from Genome in a Bottle (NIST): https://registry.opendata.aws/giab/ - cite Zook et al., Sci Data 3:160025 (2016), and for the known variants Wagner et al., Cell Genomics 2:100128 (2022).
` : ''}
## Steps
| Step | Module |
|---|---|
${rows.join('\n')}

Modules are copied unchanged from ${Object.entries(sources).map(([org, s]) => `[${org}](${s.url.replace(/\.git$/, '')}) at \`${s.commit.slice(0, 7)}\``).join(' and ')}, both MIT licensed (see \`modules/<org>/LICENSE\`). Each tool has its own licence.${fetched ? ' The modules in \`modules/local\` come with the builder (MIT).' : ''}

${testedSection('editor', 'Nextflow')}
## What was checked
The builder only connects inputs and outputs whose data types match. It does not check that a combination of steps is scientifically appropriate: review the pipeline and the parameters before using the results.
`
}
