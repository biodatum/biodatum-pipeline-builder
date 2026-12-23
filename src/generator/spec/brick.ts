// A tool of spec/tools as a stand-alone module of Biodatum Bricks (github.com/biodatum/nf-modules), in the nf-core layout.
// The command is the tool's run.sh, as a Nextflow template inside the module: nothing of the builder is needed to use it.
import { stringify } from 'yaml'
import type { Tool } from './plan.ts'

export interface BrickInput {
  name: string
  input: string
  description: string
  pattern: string
  /** The channel may hold several files, which the tool takes as one comma-separated list. */
  list?: boolean
  /** Folder pattern the files are staged under, to keep equal names apart. */
  stage?: string
}
export interface Brick {
  module: string
  label: string
  description: string
  keywords: string[]
  tool: { name: string; description: string; homepage: string; documentation: string; licence: string }
  /** Biocontainers image, name:tag. */
  container: string
  authors: string[]
  methods: string
  command: string
  inputs: BrickInput[][]
  outputs: { emit: string; file: string; description: string; pattern?: string; optional?: boolean }[]
}

const comment = (text: string) => text.split('\n').map((l) => `//   ${l}`).join('\n')
const processName = (module: string) => module.replaceAll('/', '_').toUpperCase()
const meta = (i: number) => (i ? `meta${i + 1}` : 'meta')

/** run.sh with the variables it reads taken from the process. */
function template(tool: Tool, brick: Brick): string {
  const files = brick.inputs.flat()
  for (const input of tool.spec.inputs) {
    if (input.files !== 'one' && input.files !== 'reads') throw new Error(`${tool.spec.id}: the brick export cannot handle the input "${input.id}"`)
    if (files.filter((f) => f.input === input.id).length !== 1) throw new Error(`${tool.spec.id}: brick.yml has to name the input "${input.id}" once`)
  }
  const body = tool.script.replace(/^#!.*\n/, '')
  if (body.includes('<%')) throw new Error(`${tool.spec.id}: "<%" would be read as template code`)
  // every $ and \ of the script is meant for bash; $ARGS is filled in by Nextflow, so that quotes in ext.args work
  const escaped = body.replaceAll('\\', '\\\\').replaceAll('$', '\\$').replace(/\\\$(ARGS\b|\{ARGS\})/g, '${args}')
  const read = (name: string) => new RegExp(`\\$\\{?${name}\\b`).test(body)
  const variables = [
    ['SAMPLE', '"${meta.id}"'], ['PREFIX', '"${prefix}"'], ['THREADS', '${task.cpus}'], ['MEMORY_MB', '${task.memory ? task.memory.toMega() : 4096}'],
    ...files.flatMap((f) => {
      const { files: kind, optional } = tool.spec.inputs.find((i) => i.id === f.input)!
      // an input that is not given arrives as an empty list
      const value = f.list || kind === 'reads' ? `"\${[${f.name}].flatten().join(',')}"` : optional ? `"\${${f.name} ?: ''}"` : `"\${${f.name}}"`
      const variable = `IN_${f.input.toUpperCase()}`
      // paired read files are all given in the first variable
      return kind === 'reads' ? [[`${variable}1`, value], [`${variable}2`, "''"]] : [[variable, value]]
    }),
  ].filter(([name]) => read(name))
  return `#!/usr/bin/env bash\n${variables.map(([name, value]) => `${name}=${value}`).join('\n')}\n${escaped}`
}

/** Empty files where the outputs would be; folders of optional outputs exist too. */
function stubLines(brick: Brick): string {
  const paths = brick.outputs.map((o) => o.file.replace('{prefix}', '${prefix}'))
  const folders = [...new Set(paths.filter((p) => p.includes('/')).map((p) => p.slice(0, p.lastIndexOf('/'))))]
  const files = paths.filter((p) => !p.includes('*'))
  // folders that hold no other folder of the list are enough for mkdir -p
  const leaves = folders.filter((f) => !folders.some((g) => g.startsWith(`${f}/`)))
  return [...(leaves.length ? [`    mkdir -p ${leaves.join(' ')}`] : []), `    touch ${files.join(' ')}`].join('\n')
}

function mainNf(tool: Tool, brick: Brick): string {
  const [name, ...sub] = brick.module.split('/')
  const image = brick.container
  const inputs = brick.inputs.map((channel, i) => `    tuple val(${meta(i)}), ${channel.map((f) => (f.stage ? `path(${f.name}, stageAs: '${f.stage}')` : `path(${f.name})`)).join(', ')}`)
  const file = (o: Brick['outputs'][number]) => `"${o.file.replace('{prefix}', '${prefix}')}"`
  const versions = Object.entries(tool.spec.report_versions).map(([t, cmd]) =>
    `    tuple val("\${task.process}"), val('${t}'), eval('${cmd.replace(/[\\']/g, '\\$&')}'), emit: versions_${t}, topic: versions`)
  return `// Written by the Biodatum pipeline builder from spec/tools/${tool.spec.id}; change it there.
// Methods: ${brick.methods.split('\n').join('\n//   ')}
// Command line:
${comment(brick.command)}
process ${processName([name, ...sub].join('/'))} {
    tag "\${meta.id}"
    label '${brick.label}'

    conda "\${moduleDir}/environment.yml"
    container "\${workflow.containerEngine in ['singularity', 'apptainer'] && !task.ext.singularity_pull_docker_container
        ? 'https://depot.galaxyproject.org/singularity/${image}'
        : 'quay.io/biocontainers/${image}'}"

    input:
${inputs.join('\n')}

    output:
${[...brick.outputs.map((o) => `    tuple val(meta), path(${file(o)}), emit: ${o.emit}${o.optional ? ', optional: true' : ''}`), ...versions].join('\n')}

    when:
    task.ext.when == null || task.ext.when

    script:
    // without "def": the template has to see them
    args = task.ext.args ?: ''
    prefix = task.ext.prefix ?: "\${meta.id}"
    template '${tool.spec.id}.sh'

    stub:
    prefix = task.ext.prefix ?: "\${meta.id}"
    """
${stubLines(brick)}
    """
}
`
}

function metaYml(tool: Tool, brick: Brick): string {
  const map = { type: 'map', description: "Groovy Map with sample information, e.g. `[ id:'sample1' ]`" }
  const file = (description: string, pattern: string) => ({ type: 'file', description, pattern, ontologies: [] })
  const versions = Object.entries(tool.spec.report_versions).map(([t, cmd]) => [
    { '${task.process}': { type: 'string', description: 'The name of the process' } },
    { [t]: { type: 'string', description: 'The name of the tool' } },
    { [cmd]: { type: 'eval', description: 'The expression to obtain the version of the tool' } },
  ])
  const names = Object.keys(tool.spec.report_versions)
  return stringify({
    name: brick.module.replaceAll('/', '_'),
    description: brick.description,
    keywords: brick.keywords,
    tools: [{ [brick.tool.name]: {
      description: brick.tool.description, homepage: brick.tool.homepage, documentation: brick.tool.documentation,
      tool_dev_url: brick.tool.homepage, licence: [brick.tool.licence], identifier: '',
    } }],
    input: brick.inputs.map((channel, i) => [{ [meta(i)]: map }, ...channel.map((f) => ({ [f.name]: file(f.description, f.pattern) }))]),
    output: {
      ...Object.fromEntries(brick.outputs.map((o) => [o.emit, [[{ meta: map }, { [o.file.replace('{prefix}', '${prefix}')]: file(o.description, o.pattern ?? `*${o.file.replace('{prefix}', '')}`) }]]])),
      ...Object.fromEntries(versions.map((v, i) => [`versions_${names[i]}`, [v]])),
    },
    topics: { versions },
    authors: brick.authors,
    maintainers: brick.authors,
  }, { lineWidth: 0, aliasDuplicateObjects: false })
}

/** The generated files of a brick, with paths relative to its module folder. */
export function brickFiles(tool: Tool, brick: Brick): Record<string, string> {
  return {
    'main.nf': mainNf(tool, brick),
    'meta.yml': metaYml(tool, brick),
    'environment.yml': tool.environment.startsWith('---') ? tool.environment : `---\n${tool.environment}`,
    [`templates/${tool.spec.id}.sh`]: template(tool, brick),
  }
}
