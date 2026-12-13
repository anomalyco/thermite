// The program of tags.js after an edit: the record has other tags, and no comment.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "paid.example" })

cloudflare.dns.Record("tagged", { zoneId: zone.id, name: "thermite-test-tagged", type: "A", content: "192.0.2.30", tags: ["team:edge"] })