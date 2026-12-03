import { commandsOf } from '../generator/commands.ts'
import type { Graph } from '../generator/types.ts'
import { Copy } from './Copy.tsx'
import { catalogue } from './data.ts'

/** The command of one step, or of all steps, as it would be typed without Nextflow. */
export function CommandLine({ graph, node }: { graph: Graph; node?: string }) {
  const steps = commandsOf(graph, catalogue).filter((s) => !node || s.node === node)
  if (!steps.length) return null
  const text = steps.map((s) => (node ? '' : `# ${s.node}\n`) + s.lines.join('\n')).join('\n\n')
  return (
    <details className="methods commands">
      <summary>Command line</summary>
      <pre tabIndex={0}>{text}</pre>
      <small>
        For one sample with paired short reads. <code>$NAMES</code> are your files, <code>&lt;name&gt;</code> is an input not yet connected.
        “Export CLI” writes these as a script with the variables to fill in.
      </small>
      <Copy text={text} label="Copy command" />
    </details>
  )
}
