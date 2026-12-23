// Nextflow emitter: one module per tool, main.nf only includes and connects them.
import { headers, readme, type Plan, type Source, type Step, type Tool } from './plan.ts'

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

function moduleNf(tool: Tool, paired: boolean): string {
  const { spec } = tool
  const inputs = spec.inputs.map((i) =>
    `path(${i.id}, stageAs: 'in/${i.id}/${i.files === 'reads' || i.files === 'many' ? '?/' : ''}*')`)
  const outputs = spec.outputs.map((o) => {
    const names = o.path ? [o.path] : paired ? o.paired! : o.single!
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
    const names = o.path ? [o.path] : paired ? o.paired! : o.single!
    return names.map((n) => `    ${o.directory ? 'mkdir' : 'touch'} "${n.replace('{prefix}', '${prefix}')}"`)
  })
  return `process ${processName(tool)} {
    tag "\$meta.id"
    cpus ${spec.resources.threads}
    memory '${spec.resources.memory_gb} GB'

    conda "\${moduleDir}/environment.yml"

    input:
    tuple val(meta), ${inputs.join(', ')}

    output:
${[...outputs, ...extras, ...versions].join('\n')}

    script:
    def args = task.ext.args ?: ''
    def prefix = task.ext.prefix ?: meta.id
${lists.join('')}    """
    SAMPLE='\${meta.id}' PREFIX="\${prefix}" THREADS=\${task.cpus} MEMORY_MB=\${task.memory.toMega()} ARGS='\${args}' \\\\
    ${env.join(' \\\\\n    ')} \\\\
    ${spec.id}.sh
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
  const step = plan.steps.find((x) => x.id === s.step)!
  return `${alias(step, plan)}.out.${s.output}`
}

/** A tool used in several steps is included once per step under its own name. */
const alias = (step: Step, plan: Plan) =>
  plan.steps.filter((s) => s.tool === step.tool).length > 1 ? `${processName(step.tool)}_${step.id.toUpperCase()}` : processName(step.tool)

function call(step: Step, plan: Plan): string {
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

export function nextflow(plan: Plan): Record<string, string> {
  const setup: string[] = plan.references.map((r) =>
    `if( !params.${r.param} ) { error "Please provide --${r.param}" }\nch_${r.param} = channel.value(file(params.${r.param}, checkIfExists: true))`)
  if (plan.columns.length) {
    setup.push(`if( !params.input ) { error "Please provide --input <samplesheet.csv>" }
def seen = [] as Set
ch_samples = channel.fromPath(params.input, checkIfExists: true)
    .splitCsv(header: true, strip: true)
    .map { row ->
        if( !(row.sample ==~ /[A-Za-z0-9._-]+/) ) { error "Samplesheet: invalid or missing sample name: '\${row.sample}'" }
        if( !seen.add(row.sample) ) { error "Samplesheet: sample '\${row.sample}' appears twice" }
${headers(plan).map((h) => `        if( !row.${h} ) { error "Samplesheet: \${row.sample} has no ${h}" }`).join('\n')}
${plan.columns.includes('reads') && !plan.paired ? `        if( row.fastq_2 ) { error "Samplesheet: \${row.sample} has fastq_2, but this pipeline is single-end" }\n` : ''}        [ [ id: row.sample ], row ]
    }`)
    for (const column of plan.columns) {
      const files = column === 'reads'
        ? `[ file(row.fastq_1, checkIfExists: true)${plan.paired ? ', file(row.fastq_2, checkIfExists: true)' : ''} ]`
        : `file(row.${column}, checkIfExists: true)`
      setup.push(`ch_${column} = ch_samples.map { meta, row -> [ meta, ${files} ] }`)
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
${indent([...(plan.columns.length ? ['input      = null'] : []), ...plan.references.map((r) => `${r.param.padEnd(10)} = null`), "outdir     = 'results'", 'max_cpus   = 8', "max_memory = '30.GB'"].join('\n'), 4)}
}

process {
    shell = [ '/bin/bash', '-euo', 'pipefail' ]
    resourceLimits = [ cpus: params.max_cpus as int, memory: params.max_memory as nextflow.util.MemoryUnit ]
}

includeConfig 'conf/modules.config'

profiles {
    conda {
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
    ...(step.args ? [`        ext.args = ${quote(step.args)}`] : []),
    ...(step.suffix ? [`        ext.prefix = { "\${meta.id}${step.suffix}" }`] : []),
    `        publishDir = [ path: { "\${params.outdir}/${step.id}" }, mode: 'copy' ]`,
    '    }',
  ].join('\n')).join('\n')}
}
`
  const run = `nextflow run main.nf -profile conda ${[...(plan.columns.length ? ['--input samplesheet.csv'] : []), ...plan.references.map((r) => `--${r.param} <path>`)].join(' ')}`
  const files: Record<string, string> = {
    'main.nf': `#!/usr/bin/env nextflow\n// ${plan.name} -- generated by the Biodatum pipeline builder\n\n${includes.join('\n')}\n\nworkflow {\n${indent(body, 4)}\n}\n`,
    'nextflow.config': config,
    'conf/modules.config': modulesConfig,
    'README.md': readme(plan, 'Nextflow', run, 'With `-profile mamba` (faster), first run `export MAMBA_ALWAYS_YES=true`; otherwise mamba waits for a confirmation that cannot be given and the run hangs.\n'),
  }
  for (const tool of new Set(plan.steps.map((s) => s.tool))) {
    const dir = `modules/${tool.spec.id}`
    files[`${dir}/main.nf`] = moduleNf(tool, plan.paired)
    files[`${dir}/meta.yml`] = metaYml(tool)
    files[`${dir}/environment.yml`] = tool.environment
    files[`${dir}/resources/usr/bin/${tool.spec.id}.sh`] = tool.script
  }
  return files
}
