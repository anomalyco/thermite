// The parent zone anoma.ly, at Cloudflare. It delegates us.anoma.ly to the child stack's name servers.
const cloudflare = thermite.plugin("../plugins/fake", { account: "cf-anomaly", region: "global" })

const child = thermite.outputs("../us", { stage: thermite.stage })
const zone = cloudflare.dns.getZone({ name: "anoma.ly" })

// Another stack's outputs are plain data: the list's length is known, so this loop is not a cut.
child.nameServers.forEach((server, index) => {
  cloudflare.dns.Record(`us-ns-${index}`, { zoneId: zone.id, type: "NS", name: "us", content: server, proxied: false })
})

return { delegated: "us.anoma.ly" }
