// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for cloudflare.web3.ContentListEntry, made up from Cloudflare's description by scripts/factory.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })
const parentHostname = cloudflare.web3.Hostname("parenthostname", {
  "zoneId": zone.id,
  "target": "ipfs"
})

const made = cloudflare.web3.ContentListEntry("case", {
  "zoneId": zone.id,
  "identifier": parentHostname.id,
  "content": "QmPZ9gcCEpqKTo6aq61g2nXGUhM4iCL3ewB6LDXZCtioEB-updated",
  "type": "cid"
})

return { id: made.id }
