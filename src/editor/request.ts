// A new GitHub issue with the questions already filled in. Nothing is sent from the builder itself.
import { REPO } from '../generator/assemble.ts'

const BODY = `**This issue is public. Do not include sample names, patient information, file paths or any private data.**

### What should the pipeline do?


### Input data
(for example: paired-end short reads, long reads, an assembly; organism; approximate size)

### Steps and tools
(the tools you use now or would like to see, in order)

### Expected results


### Workflow manager
(Nextflow, Snakemake or either)

### Anything else
(a link to a published method or an existing pipeline; a "Share" link from the builder if it helps)
`

export const requestUrl = () => `${REPO}/issues/new?${new URLSearchParams({ title: 'Pipeline request: ', body: BODY })}`
