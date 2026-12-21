// Command line:
//   samtools faidx '<fasta.gz url>' <chromosome> > <chromosome>.fa
process GIAB_REFERENCE {
    tag "${chromosome}"
    label 'process_single'

    conda "${moduleDir}/environment.yml"

    input:
    tuple val(meta), val(url), val(chromosome)

    output:
    tuple val(meta), path("${chromosome}.fa"), emit: fasta
    tuple val("${task.process}"), val('samtools'), eval('samtools version | sed "1!d;s/.* //"'), emit: versions_samtools, topic: versions

    script:
    """
    samtools faidx '${url}' ${chromosome} > ${chromosome}.fa
    grep -q '^>${chromosome}' ${chromosome}.fa
    """

    stub:
    """
    echo '>${chromosome}' > ${chromosome}.fa
    """
}
