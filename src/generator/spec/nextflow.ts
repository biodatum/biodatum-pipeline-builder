// Nextflow emitter: one module per tool, main.nf only includes and connects them.
import type { TestSet } from './test.ts'
import { headers, readme, together, type Plan, type Source, type Step, type Tool } from './plan.ts'
import { testRows } from './test.ts'

const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&')}'`
const variable = (id: string) => `IN_${id.toUpperCase()}`
/** A file name of the definition as a Groovy string expression. */
const name = (template: string) => `"${template.replace('{prefix}', '${task.ext.prefix ?: meta.id}')}"`
const processName = (tool: Tool) => tool.spec.id.toUpperCase()

/** One pattern for the two names of a read pair, which differ in one character. */
function either(a: string, b: string): string {
  const at = [...a].findIndex((c, i) => c !== b[i])
  return `${a.slice(0, at)}{${a[at]},${b[at]}}${a.slice(at + 1)}`
}

/** Output file names of a tool for the read layouts its steps have. */
const layouts = (o: Tool['spec']['outputs'][number], paired: boolean[]) =>
  o.path ? [[o.path]] : paired.map((p) => (p ? o.paired! : o.single!))

function moduleNf(tool: Tool, paired: boolean[]): string {
  const { spec } = tool
  const inputs = spec.inputs.map((i) =>
    `path(${i.id}, stageAs: 'in/${i.id}/${i.files === 'reads' || i.files === 'many' ? '?/' : ''}*')`)
  const outputs = spec.outputs.map((o) => {
    const found = layouts(o, paired)
    // used with paired and single reads in one pipeline: any of the names
    const names = found.length > 1 ? [`{prefix}{_1,_2,}${o.single![0].slice('{prefix}'.length)}`] : found[0]
    const pattern = names.length === 2 ? either(names[0], names[1]) : names[0]
    return `    tuple val(meta), path(${name(pattern)}), emit: ${o.id}`
  })
  const extras = (spec.extra_files ?? []).map((n, i) => `    tuple val(meta), path(${name(n)}), emit: extra_${i + 1}, optional: true`)
  const versions = Object.entries(spec.report_versions).map(([t, cmd]) =>
    `    tuple val("\${task.process}"), val(${quote(t)}), eval(${quote(cmd)}), topic: versions`)
  const env = spec.inputs.flatMap((i) => {
    if (i.files === 'reads') return [`${variable(i.id)}1=\${${i.id}_files[0]}`, `${variable(i.id)}2=\${${i.id}_files[1] ?: ''}`]
    if (i.files === 'many') return [`${variable(i.id)}=in/${i.id}`]
    return [`${variable(i.id)}=\${${i.id} ?: ''}`]
  })
  const lists = spec.inputs.filter((i) => i.files === 'reads').map((i) => `    def ${i.id}_files = [ ${i.id} ].flatten()\n`)
  const stub = spec.outputs.flatMap((o) => {
    const names = layouts(o, paired)[0]
    return names.map((n) => `    ${o.directory ? 'mkdir' : 'touch'} "${n.replace('{prefix}', '${prefix}')}"`)
  })
  return `process ${processName(tool)} {
    tag "\$meta.id"
    cpus ${spec.resources.threads}
    memory '${spec.resources.memory_gb} GB'

    conda "\${moduleDir}/environment.yml"

    input:
    ${inputs.length ? `tuple val(meta), ${inputs.join(', ')}` : 'val(meta)'}

    output:
${[...outputs, ...extras, ...versions].join('\n')}

    script:
    def args = task.ext.args ?: ''
    def prefix = task.ext.prefix ?: meta.id
${lists.join('')}    """
    SAMPLE='\${meta.id}' PREFIX="\${prefix}" THREADS=\${task.cpus} MEMORY_MB=\${task.memory.toMega()} ARGS='\${args}' \\\\
    ${[...env, `${spec.id}.sh`].join(' \\\\\n    ')}
    """

    stub:
    def prefix = task.ext.prefix ?: meta.id
    """
${stub.join('\n')}
    """
}
`
}

const metaYml = ({ spec }: Tool) => `name: ${spec.id}
description: ${JSON.stringify(spec.summary)}
input:
${spec.inputs.map((i) => `  - ${i.id}: { files: ${i.files}, optional: ${i.optional ?? false} }`).join('\n')}
output:
${spec.outputs.map((o) => `  - ${o.id}: { type: ${o.type} }`).join('\n')}
`

function channel(s: Source, plan: Plan): string {
  if (s.kind === 'sample') return `ch_${s.column}`
  if (s.kind === 'reference') return `ch_${s.param}`
  if (s.kind === 'set') return `ch_${s.set}`
  const step = plan.steps.find((x) => x.id === s.step)!
  return `${alias(step, plan)}.out.${s.output}`
}

/** A tool used in several steps is included once per step under its own name. */
const alias = (step: Step, plan: Plan) =>
  plan.steps.filter((s) => s.tool === step.tool).length > 1 ? `${processName(step.tool)}_${step.id.toUpperCase()}` : processName(step.tool)

/** Steps that a FOR, a × or an IF touches are wired by key; all others as before. */
const flows = (step: Step) => step.when.length > 0 || step.units.some((u) => u !== 'sample') ||
  step.inputs.some((i) => i.sources.some((s) => s.when?.length) || (i.input.gather === 'sample' && i.sources.length > 0))

/** A channel that is empty unless the file of its branch was, or was not, given. */
const branch = (expr: string, s: Source) => (s.when?.length
  ? `(${s.when.map((c) => `${c.given ? '' : '!'}params.${c.param}`).join(' && ')} ? ${expr} : channel.empty())`
  : expr)

const unitsOf = (s: Source, plan: Plan) =>
  s.kind === 'sample' ? ['sample'] : s.kind === 'set' ? [s.set] : s.kind === 'step' ? plan.steps.find((x) => x.id === s.step)!.units : []

/** [ what it is one of, file ] for a source. */
function keyed(s: Source, plan: Plan): string {
  const units = unitsOf(s, plan)
  const key = units.map((u) => `${u}: ${u === 'sample' ? 'meta.sample ?: meta.id' : `meta.${u}`}`).join(', ')
  if (s.kind === 'set') return branch(`${channel(s, plan)}.map { file -> [ [ ${s.set}: file.baseName ], file ] }`, s)
  if (s.kind === 'reference') return branch(`${channel(s, plan)}.map { file -> [ [:], file ] }`, s)
  return branch(`${channel(s, plan)}.map { meta, file -> [ [${key ? ` ${key} ` : ':'}], file ] }`, s)
}

function flowCall(step: Step, plan: Plan): string {
  const before: string[] = []
  const parts: { id: string; units: string[]; expr: string }[] = []
  const mixed = (sources: Source[]) => (sources.length === 1 ? keyed(sources[0], plan)
    : `channel.empty()\n    .mix(\n        ${sources.map((s) => keyed(s, plan)).join(',\n        ')}\n    )`)
  for (const { input, sources } of step.inputs) {
    if (!sources.length) continue
    const name = `files_${step.id}_${input.id}`
    const units = [...new Set(sources.flatMap((s) => unitsOf(s, plan)))]
    if (input.files !== 'many') parts.push({ id: input.id, units, expr: mixed(sources) })
    else if (input.gather === 'sample') {
      before.push(`${name} = ${mixed(sources)}\n    .map { key, file -> [ key.subMap(['sample']), file ] }\n    .groupTuple()\n    .map { key, files -> [ key, files.flatten() ] }`)
      parts.push({ id: input.id, units: units.includes('sample') ? ['sample'] : [], expr: name })
    } else {
      before.push(`${name} = ${mixed(sources)}\n    .map { key, file -> file }\n    .flatten()\n    .collect()\n    .map { files -> [ [:], files ] }`)
      parts.push({ id: input.id, units: [], expr: name })
    }
  }
  if (step.loop) parts.push({ id: '', units: [step.loop.id], expr: `channel.fromList(params.${step.loop.id}.toString().tokenize(',')).map { item -> [ [ ${step.loop.id}: item ], null ] }` })
  // one channel of [ key, [ files ] ], put together on what two inputs have in common
  let expr = `${parts[0].expr}\n    .map { key, file -> [ key, [ file ] ] }`
  let have = parts[0].units
  for (const part of parts.slice(1)) {
    const shared = `[${have.filter((u) => part.units.includes(u)).map((u) => `'${u}'`).join(', ')}]`
    expr += `\n    .map { key, files -> [ key.subMap(${shared}), key, files ] }\n    .combine(${part.expr.replaceAll('\n', '\n    ')}\n        .map { key, file -> [ key.subMap(${shared}), key, [ file ] ] }, by: 0)\n    .map { common, one, files, other, file -> [ one + other, files + file ] }`
    have = [...new Set([...have, ...part.units])]
  }
  const names = parts.map((p) => p.id)
  const meta = step.units.length ? `key + [ id: [ ${step.units.map((u) => `key.${u}`).join(', ')} ].join('.') ]` : `[ id: '${step.id}' ]`
  const tuple = step.inputs.map(({ input }) => (names.includes(input.id) ? `files[${names.indexOf(input.id)}]` : '[]')).join(', ')
  expr += `\n    .map { key, files -> [ ${meta}, ${tuple} ] }`
  return [`// ${step.id}: ${step.tool.spec.id}`, ...before, `in_${step.id} = ${expr}`, `${alias(step, plan)}(in_${step.id})`].join('\n')
}

function call(step: Step, plan: Plan): string {
  if (step.inputs.some((i) => i.sources.length) && flows(step)) return flowCall(step, plan)
  if (!step.inputs.length) {
    const meta = step.perSample ? `channel.of([ id: '${plan.fixedSamples[0]}' ])` : `channel.value([ id: '${step.id}' ])`
    return `// ${step.id}: ${step.tool.spec.id}\n${alias(step, plan)}(${meta})`
  }
  const perSample: { id: string; source: Source }[] = []
  const once: { id: string; expr: string; list?: boolean }[] = []
  const before: string[] = []
  for (const { input, sources } of step.inputs) {
    if (!sources.length) continue
    const s = sources[0]
    if (input.files === 'many') {
      const variableName = `files_${step.id}_${input.id}`
      before.push(`${variableName} = channel.empty()\n    .mix(\n        ${sources.map((x) => `${channel(x, plan)}.map { item -> item[1] }`).join(',\n        ')}\n    )\n    .flatten()\n    .collect()`)
      once.push({ id: input.id, expr: variableName, list: true })
    } else if (s.kind === 'sample' || (s.kind === 'step' && plan.steps.find((x) => x.id === s.step)!.perSample)) perSample.push({ id: input.id, source: s })
    else once.push({ id: input.id, expr: s.kind === 'reference' ? channel(s, plan) : `${channel(s, plan)}.map { item -> item[1] }` })
  }
  const tuple = step.inputs.map(({ input, sources }) => (sources.length ? input.id : '[]')).join(', ')
  // combine would spread a list of files into separate items, so it is wrapped when something is combined with it
  if (step.perSample || once.length > 1) for (const o of once) if (o.list) o.expr += '.map { files -> [ files ] }'
  let expr: string
  if (step.perSample) {
    expr = channel(perSample[0].source, plan)
    for (const p of perSample.slice(1)) expr += `\n    .join(${channel(p.source, plan)}, failOnMismatch: true, failOnDuplicate: true)`
    for (const o of once) expr += `\n    .combine(${o.expr})`
    const names = ['meta', ...perSample.map((p) => p.id), ...once.map((o) => o.id)].join(', ')
    expr += `\n    .map { ${names} -> [ meta, ${tuple} ] }`
  } else {
    expr = once[0].expr
    for (const o of once.slice(1)) expr += `\n    .combine(${o.expr})`
    expr += `\n    .map { ${once.map((o) => o.id).join(', ')} -> [ [ id: '${step.id}' ], ${tuple} ] }`
  }
  return [`// ${step.id}: ${step.tool.spec.id}`, ...before, `in_${step.id} = ${expr}`, `${alias(step, plan)}(in_${step.id})`].join('\n')
}

/** The arguments of a step; values the user can change at start are filled in then. */
const argsOf = (step: Step) => (step.loop
  ? `{ "${step.args.replace(/[\\"$]/g, '\\$&')} ${step.loop.flag} \${meta.${step.loop.id}}".trim() }`
  : /\{(region|chromosome|keep_fraction)\}/.test(step.args)
  ? `{ "${step.args.replace('{chromosome}', "${params.region.tokenize(':')[0]}").replace('{region}', '${params.region}').replace('{keep_fraction}', '${params.keep_fraction}')}" }`
  : quote(step.args))

export function nextflow(plan: Plan, test?: TestSet): Record<string, string> {
  const setup: string[] = plan.params.map((p) =>
    `if( !(params.${p.name}.toString() ==~ /${p.pattern.replaceAll('/', '\\/')}/) ) { error "Invalid --${p.name}: '\${params.${p.name}}'" }`)
  setup.push(...plan.references.map((r) => (plan.optional.includes(r.param)
    ? `ch_${r.param} = params.${r.param} ? channel.value(file(params.${r.param}, checkIfExists: true)) : channel.empty()`
    : `if( !params.${r.param} ) { error "Please provide --${r.param}" }\nch_${r.param} = channel.value(file(params.${r.param}, checkIfExists: true))`)))
  setup.push(...plan.sets.map((s) =>
    `if( !params.${s.param} ) { error "Please provide --${s.param} '<pattern>'" }\nch_${s.id} = channel.fromPath(params.${s.param}, checkIfExists: true)`))
  if (plan.columns.length) {
    setup.push(`if( !params.input ) { error "Please provide --input <samplesheet.csv>" }
def seen = [] as Set
ch_samples = channel.fromPath(params.input, checkIfExists: true)
    .splitCsv(header: true, strip: true)
    .map { row ->
        if( !(row.sample ==~ /[A-Za-z0-9._-]+/) ) { error "Samplesheet: invalid or missing sample name: '\${row.sample}'" }
        if( !seen.add(row.sample) ) { error "Samplesheet: sample '\${row.sample}' appears twice" }
${plan.columns.length > 1
  ? `        if( !(${headers(plan).map((h) => `row.${h}`).join(' || ')}) ) { error "Samplesheet: \${row.sample} has no files" }${plan.columns.includes('reads') && plan.paired ? `\n        if( !row.fastq_1 != !row.fastq_2 ) { error "Samplesheet: \${row.sample} needs both fastq_1 and fastq_2" }` : ''}`
  : headers(plan).map((h) => `        if( !row.${h} ) { error "Samplesheet: \${row.sample} has no ${h}" }`).join('\n')}
${plan.columns.includes('reads') && !plan.paired ? `        if( row.fastq_2 ) { error "Samplesheet: \${row.sample} has fastq_2, but this pipeline is single-end" }\n` : ''}${together(plan).map((t) => {
  const found = `[ ${t.columns.map((c) => `row.${c}`).join(', ')} ]`
  return `        if( ${found}.any() && !${found}.every() ) { error "Samplesheet: \${row.sample}: step ${t.step} needs ${t.columns.join(' and ')}" }\n`
}).join('')}        [ [ id: row.sample ], row ]
    }`)
    for (const column of plan.columns) {
      const files = column === 'reads'
        ? `[ file(row.fastq_1, checkIfExists: true)${plan.paired ? ', file(row.fastq_2, checkIfExists: true)' : ''} ]`
        : `file(row.${column}, checkIfExists: true)`
      const only = plan.columns.length > 1 ? `\n    .filter { _meta, row -> row.${column === 'reads' ? 'fastq_1' : column} }\n    ` : ''
      setup.push(`ch_${column} = ch_samples${only}.map { meta, row -> [ meta, ${files} ] }`)
    }
  }
  const versions = `// tool versions
channel.topic('versions')
    .unique()
    .map { process, tool, version -> "\${process}\\t\${tool}\\t\${version.toString().trim()}" }
    .collectFile(name: 'software_versions.tsv', storeDir: "\${params.outdir}/pipeline_info", newLine: true, sort: true)`
  const includes = plan.steps.map((step) => {
    const as = alias(step, plan) === processName(step.tool) ? alias(step, plan) : `${processName(step.tool)} as ${alias(step, plan)}`
    return `include { ${as} } from './modules/${step.tool.spec.id}/main'`
  })
  const body = [...setup, ...plan.steps.map((s) => call(s, plan)), versions].join('\n\n')
  const indent = (text: string, n: number) => text.split('\n').map((l) => (l ? ' '.repeat(n) + l : l)).join('\n')

  const config = `manifest {
    name            = '${plan.name}'
    nextflowVersion = '>=25.04.0'
    mainScript      = 'main.nf'
}

// the tool scripts live in modules/<tool>/resources/usr/bin
nextflow.enable.moduleBinaries = true

params {
${indent([...(plan.columns.length ? ['input      = null'] : []), ...plan.references.map((r) => `${r.param.padEnd(10)} = null`), ...plan.sets.map((s) => `${s.param.padEnd(10)} = null`), "outdir     = 'results'", ...plan.params.map((p) => `${p.name.padEnd(10)} = '${p.value}'`), 'max_cpus   = 8', "max_memory = '30.GB'"].join('\n'), 4)}
}

process {
    shell = [ '/bin/bash', '-euo', 'pipefail' ]
    resourceLimits = [ cpus: params.max_cpus as int, memory: params.max_memory as nextflow.util.MemoryUnit ]
}

includeConfig 'conf/modules.config'

profiles {
${test ? `    // small public data: checks that the pipeline runs on this machine, not that its results are right
    test {
${test.columns.length ? '        params.input      = "\${projectDir}/assets/test_samplesheet.csv"\n' : ''}${plan.references.filter((r) => test.references[r.param]).map((r) => `        params.${r.param.padEnd(10)} = '${test.references[r.param]}'\n`).join('')}${Object.entries(test.params).map(([p, v]) => `        params.${p.padEnd(10)} = '${v}'\n`).join('')}${Object.entries(test.sets).map(([p, v]) => `        params.${p.padEnd(10)} = [${v.map((f) => `'${f}'`).join(', ')}]\n`).join('')}        params.max_cpus   = 4
        params.max_memory = '15.GB'
        process.resourceLimits = [ cpus: 4, memory: '15.GB' ]
    }
` : ''}    conda {
        conda.enabled  = true
        conda.channels = [ 'conda-forge', 'bioconda' ]
    }
    mamba {
        conda.enabled  = true
        conda.useMamba = true
        conda.channels = [ 'conda-forge', 'bioconda' ]
    }
}
`
  const modulesConfig = `process {
${plan.steps.map((step) => [
    `    withName: '${alias(step, plan)}' {`,
    ...(step.args || step.loop ? [`        ext.args = ${argsOf(step)}`] : []),
    ...(step.suffix ? [`        ext.prefix = { "\${meta.id}${step.suffix}" }`] : []),
    `        publishDir = [ path: { "\${params.outdir}/${step.folder}" }, mode: 'copy' ]`,
    '    }',
  ].join('\n')).join('\n')}
}
`
  const run = ['nextflow run main.nf -profile conda', ...(plan.columns.length ? ['--input samplesheet.csv'] : []), ...plan.references.filter((r) => !plan.optional.includes(r.param)).map((r) => `--${r.param} <path>`), ...plan.sets.map((s) => `--${s.param} '<pattern>'`)].join(' ')
  const testing = test ? `\n## Test on your machine\n\`\`\`\nexport MAMBA_ALWAYS_YES=true\nnextflow run main.nf -profile test,mamba\n\`\`\`\n(or \`-profile test,conda\`). Data: ${test.label}; Nextflow downloads it. A successful test means every task completed on this machine; it does not check the results.\n` : ''
  const files: Record<string, string> = {
    'main.nf': `#!/usr/bin/env nextflow\n// ${plan.name} -- generated by the Biodatum pipeline builder\n\n${includes.join('\n')}\n\nworkflow {\n${indent(body, 4)}\n}\n`,
    'nextflow.config': config,
    'conf/modules.config': modulesConfig,
    'README.md': readme(plan, 'Nextflow', run, 'With `-profile mamba` (faster), first run `export MAMBA_ALWAYS_YES=true`; otherwise mamba waits for a confirmation that cannot be given and the run hangs.\nSet `--max_cpus` and `--max_memory` to what your machine has.\n' + (plan.steps.some((s) => s.tool.spec.id === 'yak_count') ? '`yak count` allocates its k-mer filter in full (about 16 GB with `-b 37`), whatever the data size.\n' : '') + testing),
  }
  for (const tool of new Set(plan.steps.map((s) => s.tool))) {
    const dir = `modules/${tool.spec.id}`
    files[`${dir}/main.nf`] = moduleNf(tool, [...new Set(plan.steps.filter((s) => s.tool === tool).map((s) => s.paired))])
    files[`${dir}/meta.yml`] = metaYml(tool)
    files[`${dir}/environment.yml`] = tool.environment
    files[`${dir}/resources/usr/bin/${tool.spec.id}.sh`] = tool.script
  }
  if (test?.columns.length) files['assets/test_samplesheet.csv'] = testRows(test)
  return files
}
