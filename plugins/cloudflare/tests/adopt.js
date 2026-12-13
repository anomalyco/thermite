// A case of "thermite plugin test": a zone somebody made by hand is brought under thermite. The zone itself is
// adopted by its ID, and every record of it by a loop over a read: the read gives each record with the ID to
// adopt it by and the props that declare it as it is, so the plan shows 131 adoptions and not one change. It
// runs against the fake only, whose zone legacy.example has the records.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const found = cloudflare.zones.getZone({ name: "legacy.example" })

const zone = cloudflare.zones.Zone("legacy", { name: "legacy.example" }, { adopt: found.id })

// A record's logical ID is of its own making: its name, its type and its ID, which no other record has.
for (const record of cloudflare.dns.findRecords({ zoneId: found.id })) {
  cloudflare.dns.Record(`${record.name}/${record.type}/${record.id}`, record.props, { adopt: record.adopt })
}

return { zone: zone.id }