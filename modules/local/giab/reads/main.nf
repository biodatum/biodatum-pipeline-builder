// Methods: Illumina read pairs of the Genome in a Bottle sample HG002 (about 60x, GRCh38; Zook et al. 2016, Scientific Data 3:160025; doi:10.1038/sdata.2016.25)
//   overlapping the requested region were extracted from the remote alignment file with samtools 1.25 (Danecek et al. 2021, GigaScience 10:giab008;
//   doi:10.1093/gigascience/giab008), optionally subsampled to a fraction of the reads with a fixed seed, name-collated and written as paired FASTQ files.
// Command line:
//   samtools view -b [--subsample <fraction> --subsample-seed <seed>] '<bam url>' <region> | samtools collate -u -O - tmp
//       | samtools fastq -1 <sample>_R1.fastq.gz -2 <sample>_R2.fastq.gz -0 /dev/null -s /dev/null -n -
process GIAB_READS {
    tag "${region}"
    label 'process_low'

    conda "${moduleDir}/environment.yml"

    input:
    tuple val(meta), val(url), val(region), val(fraction), val(seed)

    output:
    tuple val(meta), path("${meta.id}_R{1,2}.fastq.gz"), emit: reads
    tuple val("${task.process}"), val('samtools'), eval('samtools version | sed "1!d;s/.* //"'), emit: versions_samtools, topic: versions

    script:
    // Only the index and the blocks of the region are downloaded. Reads whose mate lies outside the region are left out.
    def subsample = (fraction as double) < 1 ? "--subsample ${fraction} --subsample-seed ${seed}" : ''
    """
    samtools view --threads ${task.cpus - 1} -b ${subsample} '${url}' '${region}' \\
        | samtools collate -u -O - collate_tmp \\
        | samtools fastq -1 ${meta.id}_R1.fastq.gz -2 ${meta.id}_R2.fastq.gz -0 /dev/null -s /dev/null -n -
    [ -n "\$(gzip -dc ${meta.id}_R1.fastq.gz | head -c 1)" ] || { echo "no read pairs in ${region}" >&2; exit 1; }
    """

    stub:
    """
    echo | gzip > ${meta.id}_R1.fastq.gz
    echo | gzip > ${meta.id}_R2.fastq.gz
    """
}
