import { builderValue, extraArgs, settingErrors, usesDefaults, valueError, valueOf } from '../generator/options.ts'
import type { GraphNode, ModuleSpec, OptionSpec, OptionValue } from '../generator/types.ts'
import { SAFE_ARGS } from '../generator/validate.ts'
import { Field } from './Panel.tsx'

type ModuleNode = Extract<GraphNode, { type: 'module' }>
interface Props { spec: ModuleSpec; node: ModuleNode; onChange: (node: ModuleNode) => void }

export function Settings({ spec, node, onChange }: Props) {
  if (!spec.options?.length && !spec.userArgs) return <p className="muted">This tool has no settings here.</p>
  const defaults = usesDefaults(node)

  const set = (option: OptionSpec, value: OptionValue | undefined) => {
    const options = { ...node.options }
    if (value === undefined || value === builderValue(option)) delete options[option.key]
    else options[option.key] = value
    onChange({ ...node, useDefaults: false, options: Object.keys(options).length ? options : undefined })
  }

  const field = (option: OptionSpec) => {
    const value = valueOf(option, node)
    const changed = value !== builderValue(option)
    return (
      <div key={option.key} className={`option${option.type === 'flag' ? ' check' : ''}${changed ? ' changed' : ''}`} data-option={option.key}>
        {option.type === 'flag' ? (
          <>
            <label><input type="checkbox" checked={value === true} disabled={defaults} onChange={(e) => set(option, e.target.checked)} />{option.label}</label>
            <small title={option.flag}>{option.help}</small>
          </>
        ) : option.type === 'choice' ? (
          <label className="field">
            <span>{option.label}</span>
            <select aria-label={option.label} value={String(value)} disabled={defaults} onChange={(e) => set(option, e.target.value)}>
              {option.choices!.map((c) => <option key={c}>{c}</option>)}
            </select>
            <small title={option.flag}>{option.help}</small>
          </label>
        ) : (
          <fieldset className="bare" disabled={defaults}>
            <Field
              label={option.label}
              value={String(value)}
              hint={option.help}
              onCommit={(text) => {
                if (!text.trim()) return set(option, undefined) // an empty field goes back to the default
                const number = Number(text)
                const problem = valueError(option, number)
                if (problem) return `It ${problem}.`
                set(option, number)
              }}
            />
          </fieldset>
        )}
      </div>
    )
  }

  // values typed before the defaults were switched on are not applied, so they are not checked either
  const problems = settingErrors(spec, node, new Set()).filter((e) => e.startsWith('set '))
  return (
    <div className="settings">
      <label className="toggle">
        <input type="checkbox" checked={defaults} onChange={(e) => onChange({ ...node, useDefaults: e.target.checked })} />
        Use default settings
      </label>
      <div className={defaults ? 'off' : undefined}>
        {spec.options?.map(field)}
        {spec.userArgs && (
          <fieldset className="bare" disabled={defaults}>
            <Field
              label="Extra arguments"
              value={defaults ? '' : (node.args ?? '')}
              hint="Anything not listed above. No quotes or shell characters."
              onCommit={(args) => {
                if (!SAFE_ARGS.test(args)) return 'Only letters, digits, spaces and _ . , : = + / % - are allowed.'
                onChange({ ...node, useDefaults: false, args: args || undefined })
              }}
            />
          </fieldset>
        )}
        {extraArgs(node) && problems.map((p) => <small key={p} className="error">{p}</small>)}
      </div>
    </div>
  )
}
