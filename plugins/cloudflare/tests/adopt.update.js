// The program of adopt.js after an edit: with the zone under thermite, a record is declared by hand where the
// loop had it, under the same logical ID, and changed. The records the loop still declares are untouched.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const found = cloudflare.zones.getZone({ name: "legacy.example" })

const zone = cloudflare.zones.Zone("legacy", { name: "legacy.example" })

const spf = "legacy.example/TXT/c8e9a4b7629c3e727b1e0993e8022f97"

for (const record of cloudflare.dns.findRecords({ zoneId: found.id })) {
  const id = `${record.name}/${record.type}/${record.id}`
  if (id !== spf) cloudflare.dns.Record(id, record.props)
}

cloudflare.dns.Record(spf, { zoneId: zone.id, name: "@", type: "TXT", content: "v=spf1 include:_spf.mail.example -all", ttl: 300 })

return { zone: zone.id }