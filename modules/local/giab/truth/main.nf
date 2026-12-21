// Methods: The benchmark variants of HG002 (Genome in a Bottle v4.2.1, GRCh38; Wagner et al. 2022, Cell Genomics 2:100128; doi:10.1016/j.xgen.2022.100128) and
//   the high-confidence regions of the same release were taken for the requested region with tabix and bgzip (htslib 1.25; Danecek et al. 2021,
//   GigaScience 10:giab008; doi:10.1093/gigascience/giab008). Calls should be compared with the benchmark only inside the high-confidence regions.
// Command line:
//   tabix -h '<truth vcf url>' <region> | bgzip > <sample>.truth.vcf.gz
//   tabix -p vcf <sample>.truth.vcf.gz
//   awk '<keep the parts of the high-confidence intervals inside the region>' <truth.bed> > <sample>.confident.bed
process GIAB_TRUTH {
    tag "${region}"
    label 'process_single'

    conda "${moduleDir}/environment.yml"

    input:
    tuple val(meta), val(url), val(region)
    path bed

    output:
    tuple val(meta), path("${meta.id}.truth.vcf.gz"), path("${meta.id}.truth.vcf.gz.tbi"), emit: vcf
    tuple val(meta), path("${meta.id}.confident.bed")                                    , emit: bed
    tuple val("${task.process}"), val('tabix'), eval('tabix --version | sed "1!d;s/.* //"'), emit: versions_tabix, topic: versions

    script:
    def (chromosome, span) = region.tokenize(':')
    def (start, end) = span.tokenize('-')
    """
    tabix -h '${url}' '${region}' | bgzip > ${meta.id}.truth.vcf.gz
    tabix -p vcf ${meta.id}.truth.vcf.gz
    awk -v c=${chromosome} -v s=${(start as long) - 1} -v e=${end} 'BEGIN{OFS="\\t"} \$1==c { a = \$2>s ? \$2 : s; b = \$3<e ? \$3 : e; if (a<b) print c, a, b }' ${bed} > ${meta.id}.confident.bed
    """

    stub:
    """
    echo | gzip > ${meta.id}.truth.vcf.gz
    touch ${meta.id}.truth.vcf.gz.tbi ${meta.id}.confident.bed
    """
}
