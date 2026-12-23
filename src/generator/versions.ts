// Versions of the workflow managers and of conda/mamba with which the generated pipelines have run (catalogue/versions.json).
import data from '../../catalogue/versions.json' with { type: 'json' }

export interface TestedVersion {
  /** Which generator produced the pipeline that ran. */
  generator: 'editor' | 'command line'
  manager: string
  version: string
  installer: string
  covered: string
  date: string
}

export const testedVersions = data.tested as TestedVersion[]

/** README section for a generated project. */
export function testedSection(generator: TestedVersion['generator'], manager: string): string {
  const rows = testedVersions.filter((v) => v.generator === generator && v.manager === manager)
  return `## Tested versions
The builder's pipelines have run with these versions (${generator} generator). This does not mean that this particular pipeline was run.

| ${manager} | Environments built with | What ran | Date |
|---|---|---|---|
${rows.map((v) => `| ${v.version} | ${v.installer} | ${v.covered} | ${v.date} |`).join('\n')}
`
}
