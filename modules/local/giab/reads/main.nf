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
