/** A module input slot that a graph edge can connect to. */
export interface Slot {
  port: string
  accepts: string[]
  optional?: boolean
  /** Takes any number of connections and gathers all files (e.g. MultiQC). */
  collect?: boolean
}

/** One argument of a Nextflow process call. */
export type Arg =
  | { tuple: Slot[] } // [ meta, slot, slot, ... ]
  | { value: boolean | string | unknown[] } // a `val` or unused `path` input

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

export interface ModuleSpec {
  id: string // "<org>/<tool>[/<subcommand>]"
  label: string
  category: string
  summary: string
  process: string
  args: Arg[]
  outputs: Record<string, string> // emit name -> data type
  userArgs?: 'args' | 'args2'
  options?: OptionSpec[]
  /** Methods sentence for an optional input that is connected. */
  inputSays?: Record<string, string>
  /** Version in the module's environment file; checked by a test. */
  version: string
  /** Methods text; "{version}" is filled in, "[...]" is for the author. */
  methods: string
  /** Trusted Groovy expressions from the catalogue, written into conf/modules.config. */
  config?: { args?: string; prefix?: string }
}

export type Column = 'reads' | 'long_reads' | 'assembly'

export type GraphNode =
  | { id: string; type: 'samples'; columns: Column[] }
  | { id: string; type: 'reference'; dataType: string; param: string }
  /** Public data fetched by region while the pipeline runs (see public.ts). */
  | { id: string; type: 'public'; dataset: 'HG002'; region: string; fraction: number }
  | { id: string; type: 'module'; module: string; args?: string; options?: Record<string, OptionValue>; useDefaults?: boolean }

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
  edges: Edge[]
  /** Node positions in the editor; ignored by the generator. */
  layout?: Record<string, { x: number; y: number }>
}

export type Catalogue = Record<string, ModuleSpec>
/** Small public data sets for the generated `test` profile. */
export interface TestData {
  source: string
  sets: { id: string; label: string; samples: Record<string, string>[]; references: Record<string, string> }[]
}

export type Sources = Record<string, { url: string; commit: string; branch: string }>
