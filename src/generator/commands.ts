// The commands of a pipeline as one would type them without Nextflow, for one sample.
// Written by hand after the module scripts of the pinned versions; a module update means checking them again.
import { argumentsOf } from './options.ts'
import { DATASETS, SEED, chromosomeOf } from './public.ts'
import type { Catalogue, Graph, GraphNode } from './types.ts'
import { slotsOf } from './validate.ts'

type ModuleNode = Extract<GraphNode, { type: 'module' }>

// What the generated pipeline gives each step with its default limits (8 CPUs, 30 GB).
const CPUS = { single: 1, low: 2, medium: 6, high: 8 }
export const MULTIQC_SETTINGS = [
  `--cl-config 'fn_clean_exts: [".gz", ".fastq", ".fq", "_fastqc", ".fastp.json", ".md.metrics", ".metrics.txt", ".mosdepth", ".bam", ".flagstat", "_NanoStats"]'`,
  `--cl-config 'fn_clean_trim: []'`,
]

/** Nodes with every step after the steps that feed it. */
export function inOrder(graph: Graph): GraphNode[] {
  const out: GraphNode[] = []
  const seen = new Set<string>()
  const visit = (node: GraphNode) => {
    if (seen.has(node.id)) return
    seen.add(node.id)
    for (const e of graph.edges) if (e.to.startsWith(`${node.id}.`)) visit(graph.nodes.find((n) => e.from.startsWith(`${n.id}.`))!)
    out.push(node)
  }
  graph.nodes.forEach(visit)
  return out
}

interface Context {
  /** Files that arrive at a port; empty if it is not connected. */
  files: (port: string) => string[]
  /** Files of a required port, or a visible gap if it is not connected. */
  need: (port: string) => string[]
  args: string
  /** Name stem of the outputs; `usual` is the module's own when it is used only once. */
  prefix: (usual?: string) => string
}

interface Step { lines: string[]; outputs: Record<string, string[]> }

/** One command, one option per line. */
const command = (...words: (string | false | undefined)[]) => words.filter(Boolean).join(' \\\n    ')
const quoted = (files: string[]) => files.map((f) => `"${f}"`).join(' ')
const stem = (path: string) => path.replace(/\.(fa|fasta|fna)(\.gz)?$/, '')
const flag = (name: string, files: string[]) => (files.length ? `${name} ${quoted(files)}` : '')

const STEPS: Record<string, (c: Context) => Step> = {
  'nf-core/fastp': ({ files, need, args, prefix }) => {
    const p = prefix()
    const [r1, r2] = need('reads')
    if (!r2) { // a single file is treated as unpaired, as the module does
      const single = `${p}.fastp.fastq.gz`
      return {
        lines: [command('fastp', `--in1 "${r1}"`, `--out1 ${single}`, `--json ${p}.fastp.json`, `--html ${p}.fastp.html`,
          flag('--adapter_fasta', files('adapters')), `--thread ${CPUS.medium - 1}`, args, `2> ${p}.fastp.log`)],
        outputs: { reads: [single], json: [`${p}.fastp.json`] },
      }
    }
    const out = [`${p}_R1.fastp.fastq.gz`, `${p}_R2.fastp.fastq.gz`]
    return {
      lines: [command('fastp', `--in1 "${r1}"`, `--in2 "${r2}"`, `--out1 ${out[0]}`, `--out2 ${out[1]}`, `--json ${p}.fastp.json`, `--html ${p}.fastp.html`,
        flag('--adapter_fasta', files('adapters')), `--thread ${CPUS.medium - 2}`, '--detect_adapter_for_pe', args, `2> ${p}.fastp.log`)],
      outputs: { reads: out, json: [`${p}.fastp.json`] },
    }
  },
  'nf-core/chopper': ({ need, args, prefix }) => {
    const out = `${prefix('.chopper')}.fastq.gz`
    return {
      lines: [`pigz --decompress --stdout ${quoted(need('reads'))} \\\n    | ${['chopper', `--threads ${CPUS.medium}`, args].filter(Boolean).join(' ')} \\\n    | pigz --processes ${CPUS.medium} --stdout > ${out}`],
      outputs: { fastq: [out] },
    }
  },
  'nf-core/fastqc': ({ need, args, prefix }) => {
    const p = prefix()
    const names = need('reads').map((_, i) => `${p}_${i + 1}.gz`)
    return {
      // FastQC names its report after the input file, so the files get the sample name first
      lines: [...need('reads').map((f, i) => `ln -sf "$(realpath "${f}")" ${names[i]}`), command('fastqc', args, `--threads ${CPUS.low}`, '--memory 6144', names.join(' '))],
      outputs: { zip: names.map((n) => n.replace(/\.gz$/, '_fastqc.zip')) },
    }
  },
  'nf-core/nanoplot': ({ need, args, prefix }) => {
    const p = prefix()
    return {
      lines: [command('NanoPlot', `--prefix ${p}`, args, `-t ${CPUS.low}`, flag('--fastq', need('reads')))],
      outputs: { txt: [`${p}NanoStats.txt`] },
    }
  },
  'nf-core/bwa/index': ({ need }) => {
    const [fasta] = need('fasta')
    const index = `bwa/${stem(fasta.split('/').pop()!).replace(/^\$FASTA$/, 'genome')}`
    return { lines: ['mkdir -p bwa', command('bwa index', `-p ${index}`, `"${fasta}"`)], outputs: { index: [index] } }
  },
  'nf-core/bwa/mem': ({ need, args, prefix }) => {
    const out = `${prefix()}.bam`
    const mem = command('bwa mem', `-R '${'@RG'}\\tID:'"$SAMPLE"'\\tSM:'"$SAMPLE"'\\tPL:ILLUMINA'`, args, `-t ${CPUS.high}`, need('index')[0], quoted(need('reads')))
    return { lines: [`${mem} \\\n    | samtools sort --threads ${CPUS.high} -o ${out} -`], outputs: { bam: [out] } }
  },
  'nf-core/picard/markduplicates': ({ files, need, args, prefix }) => {
    const p = prefix('.md')
    return {
      lines: [command('picard -Xmx24576M MarkDuplicates', args, flag('--INPUT', need('bam')), `--OUTPUT ${p}.bam`, flag('--REFERENCE_SEQUENCE', files('fasta')), `--METRICS_FILE ${p}.metrics.txt`)],
      outputs: { bam: [`${p}.bam`], metrics: [`${p}.metrics.txt`] },
    }
  },
  'nf-core/samtools/faidx': ({ need }) => {
    const [fasta] = need('fasta')
    return { lines: [`samtools faidx "${fasta}"`], outputs: { fai: [`${fasta}.fai`] } }
  },
  'nf-core/gatk4/createsequencedictionary': ({ need }) => {
    const [fasta] = need('fasta')
    const out = fasta === '$FASTA' ? '${FASTA%.*}.dict' : `${stem(fasta)}.dict`
    return {
      lines: [command('gatk --java-options "-Xmx4915M" CreateSequenceDictionary', `--REFERENCE "${fasta}"`, `--URI "${fasta}"`, '--TMP_DIR .')],
      outputs: { dict: [out] },
    }
  },
  'nf-core/samtools/index': ({ need }) => {
    const [bam] = need('bam')
    return { lines: [`samtools index -@ ${CPUS.low} "${bam}"`], outputs: { index: [`${bam}.bai`] } }
  },
  'nf-core/samtools/flagstat': ({ need, prefix }) => {
    const out = `${prefix()}.flagstat`
    return { lines: [`samtools flagstat --threads ${CPUS.single} "${need('bam')[0]}" > ${out}`], outputs: { flagstat: [out] } }
  },
  'nf-core/mosdepth': ({ files, need, args, prefix }) => {
    const p = prefix()
    return {
      lines: [command('mosdepth', `--threads ${CPUS.medium}`, flag('--by', files('bed')), flag('--fasta', files('fasta')), args, p, `"${need('bam')[0]}"`)],
      outputs: { summary_txt: [`${p}.mosdepth.summary.txt`], global_txt: [`${p}.mosdepth.global.dist.txt`] },
    }
  },
  'nf-core/gatk4/haplotypecaller': ({ files, need, args, prefix }) => {
    const out = `${prefix()}.vcf.gz`
    return {
      lines: [command('gatk --java-options "-Xmx9830M" HaplotypeCaller', flag('--input', need('bam')), `--output ${out}`, flag('--reference', need('fasta')),
        `--native-pair-hmm-threads ${CPUS.low}`, flag('--dbsnp', files('dbsnp')), flag('--intervals', files('intervals')), flag('--dragstr-params-path', files('dragstr_model')), '--tmp-dir .', args)],
      outputs: { vcf: [out], tbi: [`${out}.tbi`] },
    }
  },
  'nf-core/multiqc': ({ files, need, args }) => ({
    lines: [command('multiqc --force', ...MULTIQC_SETTINGS, args, ...files('config').map((f) => `--config "${f}"`),
      ...files('logo').map((f) => `--cl-config 'custom_logo: "'"${f}"'"'`), flag('--replace-names', files('replace_names')),
      flag('--sample-names', files('sample_names')), ...need('reports').map((f) => `"${f}"`))],
    outputs: { report: ['multiqc_report.html'] },
  }),
  'nf-core/yak/count': ({ need, args, prefix }) => {
    const out = `${prefix()}.yak`
    const reads = quoted(need('reads'))
    // for paired reads yak reads the data twice
    return { lines: [command('yak count', args, `-t${CPUS.low}`, `-o ${out}`, `<(zcat ${reads}) <(zcat ${reads})`)], outputs: { yak: [out] } }
  },
  'biodatum/yak/qv': ({ need, args, prefix }) => {
    const out = `${prefix()}.qv.txt`
    return { lines: [command('yak qv', args, `-t ${CPUS.low}`, `"${need('yak')[0]}"`, `"${need('assembly')[0]}"`, `> ${out}`)], outputs: { qv: [out] } }
  },
  'biodatum/inspector': ({ need, args, prefix }) => {
    // Nextflow keeps each step in its own folder; in one folder, tools that write a folder need distinct names
    const p = `${prefix()}.inspector`
    return {
      lines: [command('inspector.py', `-c "${need('assembly')[0]}"`, `-r ${quoted(need('reads'))}`, '--datatype nanopore', args, `-t ${CPUS.high}`, `-o ${p}`)],
      outputs: { summary: [`${p}/summary_statistics`], structural_errors: [`${p}/structural_error.bed`] },
    }
  },
  'biodatum/craq': ({ need, args, prefix }) => {
    const p = `${prefix()}.craq`
    return {
      // CRAQ needs an uncompressed assembly; gzip -f passes a file that is not compressed through
      lines: [`gzip -cdf "${need('assembly')[0]}" > ${p}.assembly.fa`,
        command('craq', `-g ${p}.assembly.fa`, `-sms "${need('long_reads').join(',')}"`, `-ngs "${need('short_reads').join(',')}"`, `-t ${CPUS.high}`, `-D ${p}`, args)],
      outputs: { report: [`${p}/runAQI_out/out_final.Report`], regional: [`${p}/runAQI_out/out_regional.Report`] },
    }
  },
}

export const hasCommand = (module: string) => Object.hasOwn(STEPS, module)
const PUBLIC_MODULE = 'public data (needs samtools and tabix)'

export interface StepCommand { node: string; module: string; lines: string[] }

const COLUMN_FILES: Record<string, string[]> = { reads: ['$READS_1', '$READS_2'], long_reads: ['$LONG_READS'], assembly: ['$ASSEMBLY'] }

/** Commands of every step, in an order in which they can run. Missing inputs show as <name>. */
export function commandsOf(graph: Graph, catalogue: Catalogue): StepCommand[] {
  const made = new Map<string, string[]>() // "<node>.<output>" -> files
  const uses = (module: string) => graph.nodes.filter((n) => n.type === 'module' && n.module === module).length
  const out: StepCommand[] = []
  for (const node of inOrder(graph)) {
    if (node.type === 'samples') for (const c of node.columns) made.set(`${node.id}.${c}`, COLUMN_FILES[c])
    else if (node.type === 'reference') made.set(`${node.id}.file`, [`$${node.param.toUpperCase()}`])
    else if (node.type === 'public') {
      const data = DATASETS[node.dataset]
      const chromosome = chromosomeOf(node.region)
      const subsample = node.fraction < 1 ? ` --subsample ${node.fraction} --subsample-seed ${SEED}` : ''
      out.push({
        node: node.id,
        module: PUBLIC_MODULE,
        lines: [
          `samtools faidx '${data.fasta}' ${chromosome} > ${chromosome}.fa`,
          `samtools view -b${subsample} '${data.bam}' '${node.region}' \\\n    | samtools collate -u -O - collate_tmp \\\n    | samtools fastq -1 \${SAMPLE}_R1.fastq.gz -2 \${SAMPLE}_R2.fastq.gz -0 /dev/null -s /dev/null -n -`,
          `tabix -h '${data.truthVcf}' '${node.region}' | bgzip > \${SAMPLE}.truth.vcf.gz`,
        ],
      })
      made.set(`${node.id}.reads`, ['${SAMPLE}_R1.fastq.gz', '${SAMPLE}_R2.fastq.gz'])
      made.set(`${node.id}.reference`, [`${chromosome}.fa`])
    }
    else {
      const step = commandOf(node, graph, catalogue, made, uses(node.module) > 1)
      out.push({ node: node.id, module: node.module, lines: step.lines })
      for (const [port, files] of Object.entries(step.outputs)) made.set(`${node.id}.${port}`, files)
    }
  }
  return out
}

function commandOf(node: ModuleNode, graph: Graph, catalogue: Catalogue, made: Map<string, string[]>, repeated: boolean): Step {
  const files = (port: string) => {
    if (!slotsOf(catalogue, node.module).some((s) => s.port === port)) throw new Error(`${node.module} has no input "${port}"`)
    return graph.edges.filter((e) => e.to === `${node.id}.${port}`).flatMap((e) => made.get(e.from) ?? [`<${e.from}>`])
  }
  const need = (port: string) => {
    const found = files(port)
    // paired reads need two names even as a gap
    return found.length ? found : port === 'reads' || port === 'short_reads' ? [`<${port}_1>`, `<${port}_2>`] : [`<${port}>`]
  }
  // the same naming as in the generated pipeline (conf/modules.config)
  const prefix = (usual = '') =>
    node.module === 'nf-core/nanoplot' ? `\${SAMPLE}-${node.id}_` : repeated ? `\${SAMPLE}-${node.id}` : `\${SAMPLE}${usual}`
  return STEPS[node.module]({ files, need, prefix, args: argumentsOf(catalogue[node.module], node) })
}

/** A shell script with all commands of the pipeline. */
export function script(graph: Graph, catalogue: Catalogue): string {
  const steps = commandsOf(graph, catalogue)
  const variables: string[] = []
  const samples = graph.nodes.find((n) => n.type === 'samples')
  const fetched = graph.nodes.find((n) => n.type === 'public')
  if (steps.some((s) => s.lines.join().includes('SAMPLE'))) variables.push(`SAMPLE=${fetched?.type === 'public' ? fetched.dataset : 'sample1'}`)
  if (samples?.type === 'samples') {
    if (samples.columns.includes('reads')) variables.push('READS_1=/path/to/sample1_R1.fastq.gz', 'READS_2=/path/to/sample1_R2.fastq.gz')
    if (samples.columns.includes('long_reads')) variables.push('LONG_READS=/path/to/sample1_long.fastq.gz')
    if (samples.columns.includes('assembly')) variables.push('ASSEMBLY=/path/to/sample1.fasta.gz')
  }
  for (const n of graph.nodes) if (n.type === 'reference') variables.push(`${n.param.toUpperCase()}=/path/to/${n.param}`)
  const versions = [...new Set(steps.filter((s) => s.module !== PUBLIC_MODULE).map((s) => `#   ${s.module.split('/').slice(1).join('/')} ${catalogue[s.module].version}`))]
  return `#!/usr/bin/env bash
# ${graph.name}: the commands of the pipeline for one sample, written out by the Biodatum pipeline builder.
# Edit the variables below. Paired-end short reads are assumed. Run it in an empty folder.
# Threads and memory are those of the generated pipeline with 8 CPUs and 30 GB.
# Written from the module scripts; the tested form is the Nextflow project, so check these before use.
#
# Versions (install them yourself):
${[...(fetched ? ['#   samtools and tabix (htslib) 1.25, for the public data'] : []), ...versions].join('\n')}
set -euo pipefail

${variables.join('\n')}

${steps.map((s) => `# ${s.node}: ${s.module}\n${s.lines.join('\n')}`).join('\n\n')}
`
}
