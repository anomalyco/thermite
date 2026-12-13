// A case of "thermite plugin test" for cloudflare.pageRules.PageRule.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.pageRules.PageRule("case", {
  zoneId: zone.id,
  actions: [{ id: "browser_check", value: "on" }],
  targets: [
    {
      constraint: { operator: "matches", value: "dev.example.org/thermite-test-page/*" },
      target: "url",
    },
  ],
  status: "disabled",
})

return { id: made.id }
