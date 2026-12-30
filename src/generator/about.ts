// The builder itself: its repository and the revision that wrote a project.

/** The commit of the builder, its date, and whether it had uncommitted changes. */
export interface Revision { hash: string; date: string; modified: boolean }

export const REPO = 'https://github.com/biodatum/biodatum-pipeline-builder'

export function generatedBy({ hash, date, modified }: Revision): string {
  if (!hash) return '\n## Builder revision\nUnknown (built outside a git checkout).\n'
  return `\n## Builder revision\n${date}, commit [\`${hash}\`](${REPO}/commit/${hash})${modified ? ', with uncommitted changes' : ''}.\n`
}
export const SITE = 'https://builder.biodatum.io'
