// Public data that a pipeline can fetch by region, directly from its publisher. Only the datasets listed here:
// the addresses end up in commands on the user's computer.
const GIAB = 'https://giab.s3.amazonaws.com'
const TRUTH = `${GIAB}/release/AshkenazimTrio/HG002_NA24385_son/NISTv4.2.1/GRCh38/HG002_GRCh38_1_22_v4.2.1_benchmark`

export const DATASETS = {
  HG002: {
    label: 'Genome in a Bottle HG002: Illumina, about 60x, GRCh38',
    bam: `${GIAB}/data/AshkenazimTrio/HG002_NA24385_son/NIST_HiSeq_HG002_Homogeneity-10953946/NHGRI_Illumina300X_AJtrio_novoalign_bams/HG002.GRCh38.60x.1.bam`,
    fasta: `${GIAB}/release/references/GRCh38/GCA_000001405.15_GRCh38_no_alt_analysis_set.fasta.gz`,
    truthVcf: `${TRUTH}.vcf.gz`,
    truthBed: `${TRUTH}_noinconsistent.bed`,
  },
}
export type Dataset = keyof typeof DATASETS

export const MAX_REGION = 2_000_000
export const SEED = 7
export const DEFAULTS = { dataset: 'HG002' as Dataset, region: 'chr20:10000000-10200000', fraction: 0.5 }
/** Modules that ship with the builder (modules/local). */
export const PUBLIC_MODULES = ['local/giab/reference', 'local/giab/reads', 'local/giab/truth']

export const REGION = /^(chr(?:[1-9]|1[0-9]|2[0-2])):([1-9][0-9]{0,8})-([1-9][0-9]{0,8})$/

export const chromosomeOf = (region: string) => region.split(':')[0]

export function regionError(region: string): string | undefined {
  const match = REGION.exec(region)
  if (!match) return 'write the region as chr20:10000000-10200000 (chromosomes 1 to 22)'
  const length = Number(match[3]) - Number(match[2]) + 1
  if (length < 1) return 'the region ends before it starts'
  if (length > MAX_REGION) return `the region is longer than ${MAX_REGION / 1e6} Mb`
}

export function fractionError(fraction: number): string | undefined {
  if (!(fraction >= 0.01 && fraction <= 1)) return 'the fraction of reads must be between 0.01 and 1'
}
