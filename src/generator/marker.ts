// The pipeline inside main.nf or the Snakefile, as one comment line, so that the builder can open the file again.
const LABEL = 'biodatum-pipeline:'
const LINE = /^(\/\/|#) biodatum-pipeline: ([A-Za-z0-9+/=]+)\s*$/m

/** Appends the line to the main file of a project; base64, so that nothing in a name or description can leave the comment. */
export function embedGraph(files: Record<string, string>, graphJson: string): Record<string, string> {
  const data = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(JSON.parse(graphJson)))))
  const out = { ...files }
  if (out['main.nf']) out['main.nf'] += `// ${LABEL} ${data}\n`
  if (out['Snakefile']) out['Snakefile'] += `# ${LABEL} ${data}\n`
  return out
}

export const stripMarker = (content: string): string => content.replace(new RegExp(`${LINE.source}\\n?`, 'm'), '')

/** The graph data of a file, still unchecked, or null if it has no marker line. */
export function embeddedGraph(content: string): unknown {
  const found = LINE.exec(content)
  if (!found) return null
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(found[2]), (c) => c.charCodeAt(0))))
}
