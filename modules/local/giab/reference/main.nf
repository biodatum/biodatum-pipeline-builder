// Methods: The reference sequence of the analysed chromosome was read directly from the Genome in a Bottle copy of the GRCh38 no-alt analysis set
//   (GCA_000001405.15) with samtools faidx (samtools 1.25; Danecek et al. 2021, GigaScience 10:giab008; doi:10.1093/gigascience/giab008); only the
//   requested chromosome was downloaded.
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
