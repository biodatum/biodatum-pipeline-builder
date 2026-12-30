// Policy checks of a contributed tool. The changed files are read from git as data and never executed.
// Usage: node scripts/check-contribution.ts <base commit> <head commit>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Ajv2020 } from 'ajv/dist/2020.js'
import { parse } from 'yaml'
import { root } from '../src/load.ts'
import type { ToolSpec } from '../src/generator/spec/plan.ts'
import { SAFE_ARGS } from '../src/generator/validate.ts'

const [base, head] = process.argv.slice(2)
if (!base || !head) {
  console.error('usage: node scripts/check-contribution.ts <base commit> <head commit>')
  process.exit(2)
}
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 20_000_000 })
const errors: string[] = []

const ALLOWED = /^spec\/tools\/([a-z][a-z0-9_]*)\/(tool\.yml|run\.sh|environment\.yml|test\.json|test\/[A-Za-z0-9_][A-Za-z0-9._-]*)$/
const CHANNELS = ['conda-forge', 'bioconda']
const LARGEST = 1_000_000

// Applied to run.sh and to the version commands of tool.yml.
const FORBIDDEN: [RegExp, string][] = [
  [/\b(curl|wget|nc|ncat|ssh|scp|rsync|ftp|telnet)\b|\/dev\/(tcp|udp)/, 'network access'],
  [/\b(pip3?|conda|mamba|micromamba|apt|apt-get|npm|git|docker)\b/, 'installs software or starts containers'],
  [/\b(eval|base64|xxd|sudo|su|chmod|chown|crontab|nohup)\b|(^|[;&|]\s*)source\s/m, 'command that is not allowed'],
  [/\b(bash|sh|zsh)\s+-c\b|\b(python3?|perl|ruby|node|Rscript)\s+-(c|e)?(\s|$)/m, 'inline program'],
  [/(^|[\s"'=(<>:])\/(etc|home|root|usr|var|tmp|proc|sys|opt|mnt|srv|bin|sbin|lib|boot|run|dev(?!\/(null|stdout|stderr)\b))\b|~\/|\$\{?HOME\b|\.\.\//m, 'path outside the working folder'],
]
const scan = (file: string, text: string) => {
  for (const [pattern, why] of FORBIDDEN) {
    const found = text.match(pattern)
    if (found) errors.push(`${file}: ${why}: "${found[0].trim()}"`)
  }
}

const changes = git('diff', '--no-renames', '--name-status', '-z', `${base}...${head}`).split('\0').filter(Boolean)
const tools = new Set<string>()
for (let i = 0; i < changes.length; i += 2) {
  const [status, path] = [changes[i], changes[i + 1]]
  const match = path.match(ALLOWED)
  if (!match) errors.push(`${path}: a contribution may only add or change the files of a tool in spec/tools/<id>/`)
  else if (status === 'D') errors.push(`${path}: files are not removed by a contribution`)
  else tools.add(match[1])
}
if (!changes.length) errors.push('nothing changed')

const schema = JSON.parse(readFileSync(join(root, 'spec', 'tool.schema.json'), 'utf8'))
const valid = new Ajv2020({ allErrors: true, strict: false }).compile(schema)

for (const id of tools) {
  const dir = `spec/tools/${id}`
  const files = new Map(
    git('ls-tree', '-r', '-l', '-z', head, '--', dir).split('\0').filter(Boolean).map((line) => {
      const [info, path] = line.split('\t')
      const [mode, , , size] = info.split(/\s+/)
      return [path.slice(dir.length + 1), { mode, size: Number(size) }]
    }),
  )
  for (const [name, { mode, size }] of files) {
    if (mode !== '100644' && mode !== '100755') errors.push(`${dir}/${name}: links and submodules are not allowed`)
    if (size > LARGEST) errors.push(`${dir}/${name}: larger than 1 MB`)
  }
  const missing = ['tool.yml', 'run.sh', 'environment.yml', 'test.json'].filter((f) => !files.has(f))
  if (missing.length) { errors.push(`${dir}: missing ${missing.join(', ')}`); continue }
  const read = (name: string) => git('show', `${head}:${dir}/${name}`)
  for (const name of ['tool.yml', 'run.sh', 'environment.yml', 'test.json']) {
    // bidirectional and invisible characters can make code read differently from what runs
    if (/[\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/.test(read(name))) errors.push(`${dir}/${name}: invisible characters`)
  }

  try {
    const spec = parse(read('tool.yml')) as ToolSpec
    if (!valid(spec)) errors.push(...valid.errors!.map((e) => `${dir}/tool.yml: ${e.instancePath || '/'} ${e.message}`))
    else {
      if (spec.id !== id) errors.push(`${dir}/tool.yml: id must be "${id}"`)
      for (const [name, command] of Object.entries(spec.report_versions as Record<string, string>)) {
        if (!/^[A-Za-z0-9_.-]+$/.test(name)) errors.push(`${dir}/tool.yml: report_versions name "${name}"`)
        scan(`${dir}/tool.yml (report_versions)`, command)
      }
      // these strings end up in generated commands
      for (const option of spec.options ?? [])
        for (const value of [option.flag, option.value, option.also, option.default, option.preset, ...(option.choices ?? [])])
          if (typeof value === 'string' && !SAFE_ARGS.test(value)) errors.push(`${dir}/tool.yml: option "${option.key}" has characters that are not allowed`)
    }

    const env = parse(read('environment.yml'))
    if (Object.keys(env).some((k) => k !== 'channels' && k !== 'dependencies')) errors.push(`${dir}/environment.yml: only channels and dependencies`)
    if (!env.channels?.length || env.channels.some((c: string) => !CHANNELS.includes(c))) errors.push(`${dir}/environment.yml: channels must be ${CHANNELS.join(', ')}`)
    for (const d of env.dependencies ?? [])
      if (typeof d !== 'string' || !/^(conda-forge|bioconda)::[a-z0-9_.-]+=[A-Za-z0-9_.]+$/.test(d))
        errors.push(`${dir}/environment.yml: "${JSON.stringify(d)}" must be <channel>::<name>=<exact version>`)
  } catch (error) {
    errors.push(`${dir}: cannot read YAML: ${(error as Error).message.split('\n')[0]}`)
  }

  const script = read('run.sh')
  if (!/^set -euo pipefail$/m.test(script)) errors.push(`${dir}/run.sh: needs "set -euo pipefail"`)
  scan(`${dir}/run.sh`, script.split('\n').filter((line, i) => i > 0 && !line.trim().startsWith('#')).join('\n'))
  const tmp = mkdtempSync(join(tmpdir(), 'check-'))
  try {
    writeFileSync(join(tmp, 'run.sh'), script)
    // the variables are set by the workflow (SC2154), and ARGS is split on purpose (SC2086)
    execFileSync('shellcheck', ['--norc', '--severity=warning', '--exclude=SC2154,SC2086', join(tmp, 'run.sh')], { encoding: 'utf8' })
  } catch (error) {
    const failed = error as { code?: string; stdout?: string }
    if (failed.code !== 'ENOENT') errors.push(`${dir}/run.sh: ShellCheck:\n${failed.stdout}`)
    else if (process.env.CI) errors.push('ShellCheck is not installed')
    else console.warn('warning: ShellCheck is not installed, script not checked')
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

if (errors.length) {
  console.error(errors.map((e) => `FAIL ${e}`).join('\n'))
  process.exit(1)
}
console.log(`policy checks passed: ${[...tools].join(', ')}`)
