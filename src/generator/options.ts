// Tool settings of a step: which values apply, what is passed to the tool and how it is described.
import type { GraphNode, ModuleSpec, OptionSpec, OptionValue } from './types.ts'
import { SAFE_ARGS } from './validate.ts'

type ModuleNode = Extract<GraphNode, { type: 'module' }>

/** True if the step runs with the default settings (its own settings, if any, are kept but not applied). */
export function usesDefaults(node: ModuleNode): boolean {
  return node.useDefaults ?? (!node.args && !Object.keys(node.options ?? {}).length)
}

/** What the builder passes without any user setting. */
export const builderValue = (option: OptionSpec): OptionValue => option.preset ?? option.default

export function valueOf(option: OptionSpec, node: ModuleNode): OptionValue {
  const own = usesDefaults(node) ? undefined : node.options?.[option.key]
  return own ?? builderValue(option)
}

export const extraArgs = (node: ModuleNode) => (usesDefaults(node) ? '' : (node.args ?? '').trim())

/** Options the tool would ignore with the other settings of the step are left out. */
function relevant(spec: ModuleSpec, node: ModuleNode): OptionSpec[] {
  const all = spec.options ?? []
  const value = (key: string) => valueOf(all.find((o) => o.key === key)!, node)
  return all.filter(
    (o) => (!o.onlyWith || o.onlyWith.some((key) => value(key) === true)) && Object.entries(o.onlyWhen ?? {}).every(([key, wanted]) => value(key) === wanted),
  )
}

/** The argument string of a step: settings that differ from the tool's own defaults, then the extra arguments. */
export function argumentsOf(spec: ModuleSpec, node: ModuleNode): string {
  const parts: string[] = []
  const also = new Set<string>()
  for (const option of relevant(spec, node)) {
    const value = valueOf(option, node)
    if (value === option.default) continue
    if (option.type !== 'flag') parts.push(`${option.flag} ${value}`)
    else if (value === true) parts.push(option.value ? `${option.flag} ${option.value}` : option.flag)
    if (option.also) also.add(option.also)
  }
  return [...parts, ...also, extraArgs(node)].filter(Boolean).join(' ')
}

const OUTSIDE = /^(-[A-Za-z0-9])?\/|(^|\/)\.\.(\/|$)/

/** Whether a word of the extra arguments gives this option, in any of its spellings. */
function spells(word: string, option: OptionSpec): boolean {
  const name = word.split('=')[0]
  // Picard also accepts NAME=value and -NAME
  const bare = (flag: string) => (/^--[A-Z_]+$/.test(flag) ? flag.slice(2) : null)
  return [option.flag, ...(option.aliases ?? [])].some(
    (flag) =>
      name === flag ||
      (/^-[A-Za-z0-9]$/.test(flag) && word.startsWith(flag)) || // value attached, e.g. -l100
      (bare(flag) !== null && name.replace(/^-+/, '') === bare(flag)),
  )
}

/** Problems with the settings of a step; empty if there are none. */
export function settingErrors(spec: ModuleSpec, node: ModuleNode, connectedPorts: Set<string>): string[] {
  const errors: string[] = []
  const options = spec.options ?? []
  for (const [key, value] of Object.entries(node.options ?? {})) {
    const option = options.find((o) => o.key === key)
    if (!option) errors.push(`unknown setting "${key}"`)
    else {
      const problem = valueError(option, value)
      if (problem) errors.push(`${option.label}: ${problem}`)
    }
  }
  if (node.args !== undefined) {
    if (!spec.userArgs) errors.push('this module takes no extra arguments')
    if (!SAFE_ARGS.test(node.args)) errors.push('arguments contain characters that are not allowed')
    const words = extraArgs(node).split(/\s+/).filter(Boolean)
    for (const option of options)
      if (words.some((word) => spells(word, option))) errors.push(`set ${option.flag} with the field "${option.label}", not in the extra arguments`)
    // An imported pipeline must not be able to point a tool at files elsewhere on the computer.
    if (extraArgs(node).split(/[\s=,:]+/).some((word) => OUTSIDE.test(word)))
      errors.push('extra arguments may not use paths outside the working folder (starting with "/" or containing "..")')
  }
  for (const option of options)
    if (option.notWithPort && connectedPorts.has(option.notWithPort) && valueOf(option, node) !== option.default)
      errors.push(`"${option.label}" cannot be used while the ${option.notWithPort} input is connected`)
  return errors
}

export function valueError(option: OptionSpec, value: unknown): string | null {
  if (option.type === 'flag') return typeof value === 'boolean' ? null : 'must be on or off'
  if (option.type === 'choice') return option.choices!.includes(value as string) ? null : `must be one of ${option.choices!.join(', ')}`
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number'
  if (option.type === 'int' && !Number.isInteger(value)) return 'must be a whole number'
  return value >= option.min! && value <= option.max! ? null : `must be between ${option.min} and ${option.max}`
}

/** A piece of the methods text: plain, a value taken from the settings, or a blank the author has to fill in. */
export interface Part { text: string; kind: 'text' | 'value' | 'blank' }

function parts(template: string, values: Record<string, string>): Part[] {
  return template
    .split(/(\{\w+\}|\[[^\]]+\])/)
    .filter(Boolean)
    .map((piece): Part => {
      if (piece.startsWith('{')) return { text: values[piece.slice(1, -1)] ?? piece, kind: 'value' }
      return { text: piece, kind: piece.startsWith('[') ? 'blank' : 'text' }
    })
}

export function methodsOf(spec: ModuleSpec, node: ModuleNode, connected: Set<string> = new Set()): Part[] {
  const out = parts(spec.methods, { version: spec.version })
  const add = (sentence: Part[]) => out.push({ text: ' ', kind: 'text' }, ...sentence)
  for (const [port, sentence] of Object.entries(spec.inputSays ?? {})) if (connected.has(port)) add(parts(sentence, {}))
  for (const option of relevant(spec, node)) {
    const value = valueOf(option, node)
    if (value === option.quiet) continue
    const sentence = option.says?.[String(value)] ?? (value === false ? undefined : option.say)
    if (sentence) add(parts(sentence, { v: String(value) }))
  }
  const extra = extraArgs(node)
  if (extra) add(parts('Additional arguments: {extra}.', { extra }))
  if (spec.options?.length || spec.userArgs) add(parts('All other parameters were left at their defaults.', {}))
  return out
}
