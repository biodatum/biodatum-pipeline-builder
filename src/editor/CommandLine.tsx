import { commandsOf, commandText } from '../generator/commands.ts'
import type { Graph } from '../generator/types.ts'
import { Copy } from './Copy.tsx'
import { tools } from './data.ts'

/** What one step, or every step, runs without a workflow manager. */
export function CommandLine({ graph, node }: { graph: Graph; node?: string }) {
  let text: string
  try {
    text = commandsOf(graph, tools).filter((s) => !node || s.node === node)
      .map((s) => (node ? '' : `# ---- ${s.step.id}\n`) + commandText(s)).join('\n\n')
  } catch {
    return null // the problem is listed with the other errors
  }
  if (!text) return null
  return (
    <details className="methods commands">
      <summary>Command line</summary>
      <pre tabIndex={0}>{text}</pre>
      <small>
        The variables, then the script that the Nextflow and Snakemake projects run. <code>$NAMES</code> are your files or earlier results,
        <code>&lt;name&gt;</code> is an input not yet connected. “Export CLI” writes a script that runs all steps for all your samples.
      </small>
      <Copy text={text} label="Copy command" />
    </details>
  )
}
