// A plugin that only exports components (D21): no types, no driver, no config. A component takes the instances
// it declares resources on as arguments, and everything it declares is keyed under its ID.

export function StaticSite(id, { aws, domain, source }) {
  return thermite.component(id, () => {
    const bucket = aws.s3.Bucket("assets", { website: true })
    const files = aws.s3.Sync("files", { bucket: bucket.name, source, prefix: "" })
    const cdn = aws.cloudfront.Distribution("cdn", { aliases: [domain], origin: { bucket: bucket.regionalDomainName } }, { dependsOn: [files] })
    return { url: `https://${domain}`, bucket: bucket.name, distribution: cdn.id }
  })
}
