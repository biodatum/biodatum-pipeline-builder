// The files of the agent skill, and what the site publishes so that an installed copy can tell whether it is out of date.
import { DISCLAIMER } from './disclaimer.ts'
import { projectFingerprint } from './fingerprint.ts'
import type { Tools } from './spec/plan.ts'
import { toolList } from './toollist.ts'

export interface SkillSources { skill: string; schema: string; example: string }

/** Changes with the instructions and the format, not with the tools: the tool list is fetched fresh. */
export const skillVersion = ({ skill, schema, example }: SkillSources) =>
  projectFingerprint({ 'SKILL.md': skill, 'graph.schema.json': schema, 'example.graph.json': example })

export const toolsPage = (tools: Tools, date: string) => `# Released tools, ${date}\n\n\`\`\`\n${toolList(tools)}\`\`\`\n`

export function skillFiles(sources: SkillSources, tools: Tools, date: string): Record<string, string> {
  return {
    // at the end: the first lines of a skill have to stay its name and description
    'SKILL.md': `${sources.skill}\n## Disclaimer\n${DISCLAIMER.slice(1).join('\n')}\n`,
    'VERSION': `${skillVersion(sources)}\n`,
    'TOOLS.md': toolsPage(tools, date),
    'graph.schema.json': sources.schema,
    'example.graph.json': sources.example,
  }
}
