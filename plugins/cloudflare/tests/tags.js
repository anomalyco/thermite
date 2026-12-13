// A case of "thermite plugin test": a record with tags, in a zone whose plan has room for them. It runs against
// the fake only: the zone the tests have at Cloudflare is on the free plan, which has none.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "paid.example" })

cloudflare.dns.Record("tagged", { zoneId: zone.id, name: "thermite-test-tagged", type: "A", content: "192.0.2.30", comment: "the api", tags: ["team:platform", "owner:thermite"] })