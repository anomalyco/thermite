// A case of "thermite plugin test" for cloudflare.firewall.AccessRule.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.firewall.AccessRule("case", {
  configuration: { target: "ip", value: "198.51.100.77" },
  mode: "challenge",
  notes: "thermite-test-access-rule-updated"
})

return { id: made.id }
