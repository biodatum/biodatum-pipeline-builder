/** A module input slot that a graph edge can connect to. */
export interface Slot {
  port: string
  accepts: string[]
  optional?: boolean
  /** Takes any number of connections and gathers all files (e.g. MultiQC). */
  collect?: boolean
  /** A collecting input that gathers the parts of one sample instead of everything. */
  gather?: 'sample'
}

export type Arg = { tuple: Slot[] }

export interface ToolInput { id: string; accepts: string[]; files: 'one' | 'reads' | 'many' | 'directory'; optional?: boolean; says?: string; gather?: 'sample' }
export interface ToolOutput { id: string; type: string; path?: string; paired?: string[]; single?: string[]; directory?: boolean }

/** A tool that is not released yet, as a graph carries it: enough to draw and connect it, and no code. */
export interface DraftTool {
  id: string
  label: string
  category?: string
  summary: string
  inputs: Pick<ToolInput, 'id' | 'accepts' | 'files' | 'optional'>[]
  outputs: { id: string; type: string }[]
}

export type OptionValue = number | boolean | string

/** A common setting of a tool, offered as a form field. */
export interface OptionSpec {
  key: string
  label: string
  help: string
  flag: string
  /** Other spellings of the flag, so it cannot be given twice. */
  aliases?: string[]
  type: 'int' | 'number' | 'flag' | 'choice'
  /** The tool's own value when the flag is not given. */
  default: OptionValue
  /** The builder's value, used instead of the tool's unless the user changes it. */
  preset?: OptionValue
  min?: number
  max?: number
  choices?: string[]
  /** For flags that need a word after them, e.g. "true". */
  value?: string
  /** Further arguments the tool needs for this setting to work. */
  also?: string
  /** Used only if one of these flags is on. */
  onlyWith?: string[]
  /** Used only while other settings have these values. */
  onlyWhen?: Record<string, OptionValue>
  notWithPort?: string
  /** Methods sentence, "{v}" is the value; `says` has one sentence per choice. */
  say?: string
  says?: Record<string, string>
  /** Value that is not worth a sentence (e.g. 0 = no limit). */
  quiet?: OptionValue
}

/** A tool as the editor and the validator see it (see catalogue.ts). */
export interface ModuleSpec {
  id: string
  label: string
  category: string
  summary: string
  args: Arg[]
  outputs: Record<string, string> // output name -> data type
  /** Whether extra arguments can be given. */
  userArgs?: boolean
  options?: OptionSpec[]
  /** Methods sentence for an optional input that is connected. */
  inputSays?: Record<string, string>
  version: string
  /** Methods text; "[...]" is for the author. */
  methods: string
  draft?: boolean
  /** The tool can be restricted to one item of a FOR box. */
  perItem?: boolean
}

export type Column = 'reads' | 'long_reads' | 'assembly' | 'gvcf' | 'long_bam'

export type GraphNode =
  | { id: string; type: 'samples'; columns: Column[] }
  | { id: string; type: 'reference'; dataType: string; param: string }
  /** Public data fetched by region while the pipeline runs (see public.ts). */
  | { id: string; type: 'public'; dataset: 'HG002'; region: string; fraction: number }
  | { id: string; type: 'module'; module: string; args?: string; options?: Record<string, OptionValue>; useDefaults?: boolean; parent?: string }
  /** A box: the steps inside (`parent`) run once per item. */
  | { id: string; type: 'for'; items: string[] }
  /** A set of files given as a pattern: each file is one item. */
  | { id: string; type: 'files'; dataType: string; param: string }
  /** Passes `data` to `yes` if the file at `given` was provided, else to `no`. */
  | { id: string; type: 'if' }
  /** Cartesian product: every item of `a` with every item of `b`. */
  | { id: string; type: 'product' }

export interface Edge {
  from: string // "<node>.<output>"
  to: string // "<node>.<port>"
}

export interface Graph {
  version: 1
  name: string
  description?: string
  /** Layout of the short reads of every sample; used by the generators in spec/ (default: paired). */
  readLayout?: 'single' | 'paired'
  nodes: GraphNode[]
  /** Tools the graph uses that are not released yet. */
  drafts?: DraftTool[]
  edges: Edge[]
  /** Node positions in the editor; ignored by the generator. */
  layout?: Record<string, { x: number; y: number }>
}

export type Catalogue = Record<string, ModuleSpec>
/** Small public data sets for the generated `test` profile. */
export interface TestData {
  source: string
  sets: {
    id: string
    label: string
    samples: Record<string, string>[]
    references: Record<string, string>
    /** Items of FOR boxes, by the id of the box. */
    params?: Record<string, string>
    /** Files of sets of files, by parameter name. */
    sets?: Record<string, string[]>
  }[]
}

