// Snakemake emitter: one rule per step, each running the tool's script in its own work folder.
import { headers, readme, type Plan, type Source, type Step } from './plan.ts'
import { testRows, type TestSet } from './test.ts'

const py = (s: string) => JSON.stringify(s) // a JSON string is also a valid Python string
const variable = (id: string) => `IN_${id.toUpperCase()}`
const prefixOf = (step: Step) => (step.perSample ? `{sample}${step.suffix}` : step.id)

const outputPath = (step: Step, template: string) => `results/${step.folder}/${template.replace('{prefix}', prefixOf(step))}`
/** The samples a step runs on. */
const samplesOf = (step: Step) => (step.columns.length ? `having(${step.columns.map((c) => py(c === 'reads' ? 'fastq_1' : c)).join(', ')})` : 'list(SAMPLES)')

/** Python expression for the file(s) a source provides; `each` = over all samples. */
function files(s: Source, plan: Plan, each: boolean): string[] {
  if (s.kind === 'reference') return [`config[${py(s.param)}]`]
  if (s.kind === 'sample') {
    const columns = s.column === 'reads' ? (plan.paired ? ['fastq_1', 'fastq_2'] : ['fastq_1']) : [s.column]
    return columns.map((c) => (each ? `[SAMPLES[s][${py(c)}] for s in having(${py(columns[0])})]` : `lambda w: SAMPLES[w.sample][${py(c)}]`))
  }
  const step = plan.steps.find((x) => x.id === s.step)!
  return step.outputs.find((o) => o.id === s.output)!.names.map((n) => {
    const path = py(outputPath(step, n))
    return each && step.perSample ? `expand(${path}, sample=${samplesOf(step)})` : path
  })
}

function rule(step: Step, plan: Plan): string {
  const { spec } = step.tool
  const input: string[] = []
  const env: string[] = []
  // input paths are made absolute before the script changes into its work folder
  const resolve: string[] = []
  const real = (key: string) => {
    resolve.push(`p_${key}="$(realpath {input.${key}:q})"`)
    return `"$p_${key}"`
  }
  const stage: string[] = []
  for (const { input: i, sources } of step.inputs) {
    if (i.files === 'many') {
      sources.forEach((s, k) => files(s, plan, true).forEach((expr, j) => input.push(`${i.id}_${k}_${j} = ${expr}`)))
      const keys = sources.flatMap((s, k) => files(s, plan, true).map((_, j) => `{input.${i.id}_${k}_${j}:q}`))
      stage.push(`n=0; for f in ${keys.join(' ')}; do n=$((n+1)); mkdir -p "$work/in/${i.id}/$n"; ln -s "$(realpath "$f")" "$work/in/${i.id}/$n/"; done`)
      env.push(`${variable(i.id)}=in/${i.id}`)
    } else if (i.files === 'reads') {
      const found = sources.length ? files(sources[0], plan, false) : []
      for (const k of [0, 1]) {
        if (found[k]) input.push(`${i.id}${k + 1} = ${found[k]}`)
        env.push(`${variable(i.id)}${k + 1}=${found[k] ? real(`${i.id}${k + 1}`) : ''}`)
      }
    } else {
      if (sources.length) input.push(`${i.id} = ${files(sources[0], plan, false)[0]}`)
      env.push(`${variable(i.id)}=${sources.length ? real(i.id) : ''}`)
    }
  }
  const outputs = step.outputs.flatMap((o) => o.names.map((n, k) => {
    const path = py(outputPath(step, n))
    return `${o.id}${o.names.length > 1 ? k + 1 : ''} = ${o.directory ? `directory(${path})` : path}`
  }))
  const produced = step.outputs.flatMap((o) => o.names.map((n) => n.replace('{prefix}', prefixOf(step))))
  const work = `work/${step.id}${step.perSample ? '/{wildcards.sample}' : ''}`
  const lines = [
    `work=${work}; rm -rf "$work"; mkdir -p "$work" results/${step.folder}`,
    ...stage,
    ...resolve,
    `script=$(realpath {params.script:q})`,
    `(cd "$work" && env SAMPLE=${step.perSample ? '{wildcards.sample:q}' : ''} PREFIX=${step.perSample ? `{wildcards.sample:q}${step.suffix}` : step.id} THREADS={threads} MEMORY_MB={resources.mem_mb} ARGS={params.args:q} ${env.join(' ')} bash "$script")`,
    ...produced.map((n) => {
      const file = n.replace('{sample}', '{wildcards.sample}')
      return `rm -rf "results/${step.folder}/${file}"; mv "$work/${file}" results/${step.folder}/`
    }),
    // files that only some settings produce are kept if they are there
    ...(step.tool.spec.extra_files ?? []).map((n) => `for f in "$work"/${n.replace('{prefix}', prefixOf(step).replace('{sample}', '{wildcards.sample}'))}; do [[ ! -e $f ]] || mv "$f" results/${step.folder}/; done`),
  ]
  const block = (title: string, items: string[]) => (items.length ? `    ${title}:\n${items.map((x) => `        ${x},`).join('\n')}\n` : '')
  return `rule ${step.id}:
${block('input', input)}${block('output', outputs)}    params:
        script = os.path.join(workflow.basedir, ${py(`tools/${spec.id}/run.sh`)}),
        args = ${/\{[a-z_]+\}/.test(step.args) ? `${py(step.args)}.format(**PARAMS)` : py(step.args)},
    threads: ${spec.resources.threads}
    resources:
        mem_mb = ${spec.resources.memory_gb * 1000},
    conda: ${py(`tools/${spec.id}/environment.yml`)}
    shell:
        r"""
${lines.map((l) => `        ${l}`).join('\n')}
        """

rule versions_${step.id}:
    output:
        ${py(`results/pipeline_info/${step.id}.versions.tsv`)},
    conda: ${py(`tools/${spec.id}/environment.yml`)}
    shell:
        r"""
${Object.entries(spec.report_versions).map(([t, cmd], k) =>
    `        printf '%s\\t%s\\n' ${t} "$(${cmd.replace(/[{}]/g, '$&$&')})" ${k ? '>>' : '>'} {output:q}`).join('\n')}
        """
`
}

// step names that would clash with a rule of the Snakefile or are not allowed as a rule name
const RESERVED = /^(all|fetch|versions_.*|and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield)$/

export function snakemake(plan: Plan, test?: TestSet, fetchEnvironment = ''): Record<string, string> {
  const clash = plan.steps.find((s) => RESERVED.test(s.id))
  if (clash) throw new Error(`rename the step "${clash.id}": Snakemake cannot use this name`)
  const targets = plan.steps.flatMap((step) => [
    ...step.outputs.flatMap((o) => o.names.map((n) => {
      const path = py(outputPath(step, n))
      return step.perSample ? `expand(${path}, sample=${samplesOf(step)})` : path
    })),
    py(`results/pipeline_info/${step.id}.versions.tsv`),
  ])
  const required = [...(plan.columns.length ? ['input'] : []), ...plan.references.map((r) => r.param)]
  const many = plan.columns.length > 1
  const remote = plan.columns.length || plan.references.length
  const check = many
    ? `        if not any(row.get(column) for column in ${JSON.stringify(headers(plan))}):
            raise WorkflowError(f"Samplesheet: {name} has no files")
        for column in ${JSON.stringify(headers(plan))}:
            if row.get(column):
                row[column] = local(row[column], f"{name}/{column}", f"Samplesheet: {name}: missing file in column {column}")
${plan.columns.includes('reads') && plan.paired ? `        if bool(row.get("fastq_1")) != bool(row.get("fastq_2")):\n            raise WorkflowError(f"Samplesheet: {name} needs both fastq_1 and fastq_2")\n` : ''}`
    : `        for column in ${JSON.stringify(headers(plan))}:
            row[column] = local(row.get(column), f"{name}/{column}", f"Samplesheet: {name}: missing file in column {column}")
`
  // a step that needs several files of a sample stops the run if the sample has only some of them
  const together = [...new Set(plan.steps.filter((s) => s.columns.length > 1).map((s) => JSON.stringify({ step: s.id, columns: s.columns.map((c) => (c === 'reads' ? 'fastq_1' : c)) })))]
    .map((x) => JSON.parse(x) as { step: string; columns: string[] })
  const partial = together.map((t) => `for name, row in SAMPLES.items():
    found = [bool(row.get(c)) for c in ${JSON.stringify(t.columns)}]
    if any(found) and not all(found):
        raise WorkflowError(f"Samplesheet: {name}: step ${t.step} needs ${t.columns.join(' and ')}")
`).join('')
  const downloads = remote ? `# files given as web addresses are downloaded first
DOWNLOADS = {}


def local(path, folder, missing):
    if path and path.startswith("https://"):
        target = f"downloads/{folder}/{path.rsplit('/', 1)[-1]}"
        DOWNLOADS[target] = path
        return target
    if not path or not os.path.exists(path):
        raise WorkflowError(missing)
    return path

` : ''
  const settings = plan.params.length ? `PARAMS = {${plan.params.map((p) => `\n    ${py(p.name)}: str(config.get(${py(p.name)}, ${py(p.value)})),`).join('')}
}
${plan.params.map((p) => `if not re.fullmatch(${py(p.pattern)}, PARAMS[${py(p.name)}]):\n    raise WorkflowError(f"Invalid ${p.name}: {PARAMS[${py(p.name)}]!r}")\n`).join('')}PARAMS["chromosome"] = PARAMS["region"].split(":")[0]

` : ''
  const references = plan.references.map((r) => `config[${py(r.param)}] = local(config[${py(r.param)}], ${py(`reference/${r.param}`)}, ${py(`missing file: ${r.param}`)})\n`).join('')
  const sheet = plan.columns.length
    ? `SAMPLES = {}
with open(config["input"], newline="") as handle:
    for row in csv.DictReader(handle, skipinitialspace=True):
        name = row.get("sample") or ""
        if not re.fullmatch(r"[A-Za-z0-9._-]+", name):
            raise WorkflowError(f"Samplesheet: invalid or missing sample name: {name!r}")
        if name in SAMPLES:
            raise WorkflowError(f"Samplesheet: sample {name!r} appears twice")
${plan.columns.includes('reads') && !plan.paired ? `        if row.get("fastq_2"):\n            raise WorkflowError(f"Samplesheet: {name} has fastq_2, but this pipeline is single-end")\n` : ''}${check}        SAMPLES[name] = row
if not SAMPLES:
    raise WorkflowError("Samplesheet: no samples")
${partial}`
    : `SAMPLES = {${plan.fixedSamples.map((s) => `${py(s)}: {}`).join(', ')}}\n`
  const having = `

def having(*columns):
    return [s for s in SAMPLES if all(SAMPLES[s].get(c) for c in columns)]


wildcard_constraints:
    sample = "|".join(re.escape(s) for s in SAMPLES),
`
  const fetch = remote ? `rule fetch:
    output:
        "downloads/{file}",
    wildcard_constraints:
        file = ".+",
    params:
        url = lambda w: DOWNLOADS["downloads/" + w.file],
    conda: "tools/fetch/environment.yml"
    shell:
        "curl -fsSL --retry 3 -o {output:q} {params.url:q}"

` : ''
  const samples = `${downloads}${settings}${references}${sheet}${plan.columns.length || plan.fixedSamples.length ? having : ''}`
  const snakefile = `# ${plan.name} -- generated by the Biodatum pipeline builder
import csv
import os
import re

from snakemake.exceptions import WorkflowError

for key in ${JSON.stringify(required)}:
    if not config.get(key):
        raise WorkflowError(f"Please provide --config {key}=<path>")

${samples}

rule all:
    input:
${targets.map((t) => `        ${t},`).join('\n')}


${fetch}${plan.steps.map((s) => rule(s, plan)).join('\n\n')}`
  const run = ['snakemake --use-conda --cores 8', ...(required.length ? ['--config', ...required.map((k) => `${k}=${k === 'input' ? 'samplesheet.csv' : '<path>'}`)] : [])].join(' ')
  const testing = test ? `\n## Test on your machine\n\`\`\`\nsnakemake --use-conda --cores 4${test.columns.length || plan.references.length ? ' --configfile test/config.yaml' : ''}\n\`\`\`\nData: ${test.label}; Snakemake downloads it. A successful test means every step completed on this machine; it does not check the results.\n` : ''
  const files: Record<string, string> = { Snakefile: snakefile, 'README.md': readme(plan, 'Snakemake', run, testing) + '\n## Requirements\nSnakemake with conda 24.7.1 or later (tested with Snakemake 9.27.2). Conda can be installed in the Snakemake environment.\n' }
  for (const tool of new Set(plan.steps.map((s) => s.tool))) {
    files[`tools/${tool.spec.id}/run.sh`] = tool.script
    files[`tools/${tool.spec.id}/environment.yml`] = tool.environment
  }
  if (remote) files['tools/fetch/environment.yml'] = fetchEnvironment
  if (test && (test.columns.length || plan.references.length)) {
    const config = [...(test.columns.length ? ['input: test/samplesheet.csv'] : []), ...plan.references.map((r) => `${r.param}: ${test.references[r.param]}`)]
    files['test/config.yaml'] = config.join('\n') + '\n'
    if (test.columns.length) files['test/samplesheet.csv'] = testRows(test)
  }
  return files
}
