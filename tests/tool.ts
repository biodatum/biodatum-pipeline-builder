// Runs one tool on the small inputs of its test.json, without network access, and checks that the declared outputs exist.
// Usage: node tests/tool.ts <tool> <work directory> [existing environment]
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { loadTools } from '../src/load-tools.ts'
import { root } from '../src/load.ts'

const [id, workArg, envArg] = process.argv.slice(2)
if (!id || !workArg) {
  console.error('usage: node tests/tool.ts <tool> <work directory> [existing environment]')
  process.exit(2)
}
const tool = loadTools()[id]
if (!tool) throw new Error(`unknown tool "${id}"`)
const work = resolve(workArg)
mkdirSync(work, { recursive: true })
const dir = join(root, 'spec', 'tools', id)

interface Case { name: string; inputs: Record<string, string[]>; args?: string }
const cases = JSON.parse(readFileSync(join(dir, 'test.json'), 'utf8')) as Case[]
if (!Array.isArray(cases) || !cases.length) throw new Error('test.json: give at least one case')
const reads = tool.spec.inputs.find((i) => i.files === 'reads')
if (reads) for (const n of [1, 2]) if (!cases.some((c) => c.inputs[reads.id]?.length === n)) throw new Error(`test.json: ${n === 1 ? 'a single-end' : 'a paired'} case is needed`)

// only files of the tool's test folder, or public test data pinned to a commit
const PUBLIC = /^https:\/\/raw\.githubusercontent\.com\/nf-core\/test-datasets\/[0-9a-f]{40}\/[A-Za-z0-9._/-]+$/
const LOCAL = /^test\/[A-Za-z0-9_][A-Za-z0-9._-]*$/
async function stage(source: string, folder: string): Promise<string> {
  mkdirSync(folder, { recursive: true })
  const target = join(folder, basename(source))
  if (LOCAL.test(source)) copyFileSync(join(dir, source), target)
  else if (PUBLIC.test(source) && !source.includes('..')) {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`${source}: ${response.status}`)
    writeFileSync(target, Buffer.from(await response.arrayBuffer()))
  } else throw new Error(`test.json: input not allowed: ${source}`)
  return target
}

const env = envArg ? resolve(envArg) : join(work, 'env')
if (!envArg) {
  const conda = process.env.CONDA ? join(process.env.CONDA, 'bin', 'conda') : 'mamba'
  execFileSync(conda, ['env', 'create', '--yes', '--prefix', env, '--file', join(dir, 'environment.yml')], { stdio: 'inherit' })
}

// The script runs with no network, a clean environment, and no way to gain rights.
function sandboxed(cwd: string, variables: Record<string, string>, command: string[]) {
  const clean = ['env', '-i', `PATH=${env}/bin:/usr/bin:/bin`, `HOME=${cwd}`, ...Object.entries(variables).map(([k, v]) => `${k}=${v}`), ...command]
  const argv =
    process.env.TOOL_SANDBOX === 'sudo' // CI: no extra groups (docker), and sudo cannot be used again
      ? ['sudo', 'unshare', '--net', '--', 'setpriv', `--reuid=${process.getuid!()}`, `--regid=${process.getgid!()}`, '--clear-groups', '--no-new-privs', ...clean]
      : ['unshare', '--map-root-user', '--net', '--', ...clean]
  execFileSync(argv[0], argv.slice(1), { cwd, stdio: 'inherit', timeout: 15 * 60_000 })
}

for (const [n, test] of cases.entries()) {
  const run = join(work, `case${n + 1}`)
  const cwd = join(run, 'work')
  mkdirSync(cwd, { recursive: true })
  const unknown = Object.keys(test.inputs).filter((k) => !tool.spec.inputs.some((i) => i.id === k))
  if (unknown.length) throw new Error(`test.json: unknown input ${unknown.join(', ')}`)
  const variables: Record<string, string> = { PREFIX: 'sample', SAMPLE: 'sample', THREADS: '2', MEMORY_MB: '4000', ARGS: test.args ?? '' }
  for (const input of tool.spec.inputs) {
    const name = `IN_${input.id.toUpperCase()}`
    const sources = test.inputs[input.id] ?? []
    if (!sources.length && !input.optional) throw new Error(`test.json: case ${n + 1} lacks input "${input.id}"`)
    const folder = join(run, 'in', input.id)
    const files: string[] = []
    for (const [i, source] of sources.entries()) files.push(await stage(source, input.files === 'many' ? join(folder, `${i + 1}`) : folder))
    if (input.files === 'reads') Object.assign(variables, { [`${name}1`]: files[0] ?? '', [`${name}2`]: files[1] ?? '' })
    else variables[name] = input.files === 'one' ? (files[0] ?? '') : files.length ? folder : ''
  }
  console.log(`== ${id}: ${test.name}`)
  sandboxed(cwd, variables, ['bash', join(dir, 'run.sh')])
  for (const output of tool.spec.outputs) {
    const paired = test.inputs[reads?.id ?? '']?.length === 2
    for (const pattern of output.path ? [output.path] : (paired ? output.paired! : output.single!)) {
      const path = join(cwd, pattern.replace('{prefix}', 'sample'))
      if (!statSync(path).isDirectory() && !statSync(path).size) throw new Error(`empty output: ${pattern}`)
    }
  }
  for (const command of Object.values(tool.spec.report_versions as Record<string, string>)) sandboxed(cwd, {}, ['bash', '-c', command])
}
console.log(`${id}: ${cases.length} case(s) passed`)
