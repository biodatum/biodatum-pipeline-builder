// Lists the tools of spec/tools with their connections and settings. Usage: node scripts/tools.ts
import { toolList } from '../src/generator/toollist.ts'
import { loadTools } from '../src/load-tools.ts'

process.stdout.write(toolList(loadTools()))
