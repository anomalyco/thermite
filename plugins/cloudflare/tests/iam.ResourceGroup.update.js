// The program of iam.ResourceGroup.js with the name changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.iam.ResourceGroup("case", {
  name: "thermite-test-resource-group-2",
  scope: {
    key: "com.cloudflare.api.account.00000000000000000000000000000001",
    objects: [{ key: `com.cloudflare.api.account.zone.${zone.id}` }]
  }
})

return { id: made.id }
