# User test plan

Manual tests of the editor and of the pipelines it generates, done the way a user would. Written 2026-12-23.
Automated tests are described in [DEVELOPMENT.md](DEVELOPMENT.md); this plan does not replace them.

Mark each test **pass**, **fail** or **unclear** ("unclear" counts: if you had to guess what to do, that is a finding).
For a failure, note the test number, what you did, what you saw, the browser, and if possible a Share link or the downloaded project.

## Setup

- **Page:** open https://builder.biodatum.io (or a local build: `npm ci && npm run build && npm run preview`) in a
  **private window** (so that no earlier settings are remembered).
- **Engine tests:** Linux with Nextflow 25.04.6 and mamba 2.6.2, and Snakemake 9.27.2 with conda 24.7.1 or later. About 10 GB of free
  disk space (software environments are several GB) and network access.
- Before a Nextflow run with `-profile mamba`: `export MAMBA_ALWAYS_YES=true` (otherwise the run waits for ever; the project's README should say so).
- Use a new, empty folder for every run. Use public data only.

## Part A. Editor

| # | Task | You should see |
|---|---|---|
| A0 | Before reading further here, press **How to run** and try to get a test run going with only what it says. | You know what to install, what to type after downloading, and what your samplesheet must look like. Note where you had to guess. |
| A1 | Look at the page without clicking anything. | A palette of steps, an empty canvas with a floating menu, a side panel. The code view is collapsed and something signals that it opens. |
| A2 | Press **Start from a workflow…** (or Ctrl+L), type a few letters of "trim" and press Enter. | Five connected steps, "Ready" in the side panel, "Not tested" in the header (no public test data has a BWA index). |
| A3 | Open the code view, click the **align** step, then collapse the view again. | The code of the project, moved to the part for that step. |
| A4 | In the floating menu switch **Nextflow → Snakemake** and back, with the code view open. | The code changes between `main.nf` and `Snakefile`. The steps stay as they are. |
| A5 | Switch the read type to **Single-end reads**, then look at the samplesheet columns and the Methods text. | `fastq_2` is gone. The setting applies to all short reads of the pipeline. |
| A6 | Click the **trim** step, change one setting (for example the minimum read length). | The change appears in the code and in the Methods text. |
| A7 | **Undo**, then **Redo** (icons, then Ctrl+Z and Ctrl+Shift+Z). | The setting goes back and returns. |
| A8 | Delete the **align** step (select it, press Delete). | "To do" lists what is missing, and **Download → Download Project** is disabled. Undo restores it. |
| A9 | Press **Find** (or Ctrl+F), search for `mosdepth`, add it, and connect it by dragging between the dots. | The step is added. To finish it you also need a step that makes the BAM index (samtools index). |
| A9b | Press the cog next to **Filter tools**, untick one menu, reload the page, then use the filter to search for a tool of that menu. | The menu stays hidden after the reload ("1 hidden"), and the filter still finds its tools. |
| A10 | Try to connect two ports that do not fit (for example reads into the BWA index input). | No connection, and a message that says why. |
| A11 | Move some steps around, press **Arrange**. Drag the floating menu by its grip. | Steps are tidied; the menu moves and hides nothing you need. |
| A12 | Press **Save**, then **Clear** (confirm), then **Open** the saved `.graph.json`. | The same pipeline comes back. |
| A13 | Press the **Share** icon (tooltip "Share this pipeline/workflow"); open the link in another window. | A "Link copied" message; the same pipeline in the new window. |
| A14 | **Download → Download Project** once for Nextflow and once for Snakemake. Unpack both. | Each has a `README.md` with a run command, a `DISCLAIMER.md` and a disclaimer at the top of the code. |
| A15 | **Clear**, then **Open** the Snakemake `.zip`. | The pipeline comes back, the manager is set to Snakemake, no warning. |
| A16 | Change a command in the unpacked `Snakefile`, zip the folder again and **Open** that zip. | The pipeline opens with a warning that the hand changes were **not** imported. |
| A17 | **Open** a single `main.nf` or `Snakefile` (in the file dialog choose "All files"). | A clear refusal that names what can be opened; your current pipeline is untouched. |
| A18 | Load the other workflows (**Read QC**, **Assembly QC**, **Public data**) and switch the manager. | Both managers work for each; "✓ Tested" in the header. For public data the read type is fixed to paired. |
| A19 | Press **Request Workflow**, then **via GitHub**; again, then **via Email**. Do not submit or send unless you mean to: the issue is public. | GitHub opens a new issue with a warning about private data; your email program opens a message to info@biodatum.io. With a pipeline on the canvas, both hold it. |
| A20 | Read "Tested versions" in the side panel. | You understand which versions were tried, and what was not. |
| A21 | Narrow the window to about phone width. | Still readable and usable. |

## Part B. Engine

The runs use the **Genome in a Bottle HG002** reads of a 200 kb region of chromosome 20.

**B1. Get the data (and test a full download-and-run).** Load **Public data: variants**, **Download → Download Project** (Nextflow), unpack, and:

```
nextflow run main.nf -profile mamba
```

*Expected:* all tasks complete; `results/public/` holds reads, `reference.fa` and the known variants, and `results/bwa_index/bwa_index.bwa` the index.

Set `DATA` to that `results` folder and make the samplesheet:

```
DATA=/full/path/to/results
printf 'sample,fastq_1,fastq_2\nHG002,%s,%s\n' $DATA/public/HG002_R1.fastq.gz $DATA/public/HG002_R2.fastq.gz > samplesheet.csv
```

**B2. Trim and align.** Run the two downloads of test A14, each in its own folder, following their READMEs:

```
nextflow run main.nf -profile mamba --input /path/samplesheet.csv --bwa_index $DATA/bwa_index/bwa_index.bwa --max_cpus 8
snakemake --use-conda --cores 8 --config input=/path/samplesheet.csv bwa_index=$DATA/bwa_index/bwa_index.bwa
```

*Expected:* both finish; `results/report/multiqc_report.html` shows the sample `HG002` with almost all reads mapped.

**B3. Short-read variants.** Load **Short reads: variants**, download for both managers, run with `--fasta $DATA/public/reference.fa`
(Snakemake: `fasta=$DATA/public/reference.fa`) in place of the index. Indexing the chromosome takes a few minutes.

*Expected:* both finish with `results/call/HG002.vcf.gz`, about 500 records (501 in our run).

**B4. Do the managers agree?** Run in the folder that holds both B3 folders (needs bcftools and samtools); same CPU number for both:

```
for d in nextflow-folder snakemake-folder; do bcftools view -H $d/results/call/HG002.vcf.gz | md5sum; done
for d in nextflow-folder snakemake-folder; do samtools view $d/results/markdup/HG002.md.bam | md5sum; done
```

*Expected:* the two lines of each command are equal.

**B5. Are the variants plausible?** Compare with the known SNVs inside the region and the confident intervals:

```
region=chr20:10000000-10200000
bcftools view -H -v snps -r $region -T $DATA/public/HG002.confident.bed $DATA/public/HG002.truth.vcf.gz | wc -l
bcftools view -H -v snps -r $region -T $DATA/public/HG002.confident.bed nextflow-folder/results/call/HG002.vcf.gz | wc -l
```

*Expected:* nearly the same number of SNVs (374 and 374 in our run; with multi-allelic sites split, all 375 known SNVs were called and no others). This is a sanity
check on easy data, not an accuracy benchmark.

**B6. Your own changes.** Change something you would really change (single-end reads, a calling setting, intervals as a public or
file input), download, run, and check that the change shows up in the command (Nextflow: `.command.sh` in the task's work folder;
Snakemake: the job's log) and that the Methods text describes what ran.

**B8. Long reads and assemblies.** For **Read QC: short and long** and **Assembly QC**, download and run the built-in test
(`nextflow run main.nf -profile test,mamba`; `snakemake --use-conda --cores 4 --configfile test/config.yaml`). *Expected:* all
tasks finish for both. Then run one of them on a small data set of your own that is public.

**B7. Export CLI.** Load **Short reads: variants**, press **Download → Export CLI**, read the top of the script, then run it on a folder of
`<sample>_R1.fastq.gz` / `<sample>_R2.fastq.gz` files or on a samplesheet (set `FASTA=` first; the tools must be installed in the listed
versions). *Expected:* it prints the samples it found and writes `results/`. Misnamed files and missing mates stop it with a message.
*Question:* is the script something you would hand to a colleague?

## Part C. Open questions

1. What did you try to do that the builder did not let you do?
2. Where did you have to guess?
3. Would you use the downloaded project as it is? If not, what would you edit first?
4. Which tool or workflow would you request first?

## Known limits (no need to report)

- Paired or single-end is one setting for the whole pipeline; samples cannot be mixed.
- "Trim and align" shows "Not tested".
- With several threads, filtered long reads can be in a different order from run to run.
- Open takes a project `.zip` or `.graph.json`; edits made to the code are not imported.
