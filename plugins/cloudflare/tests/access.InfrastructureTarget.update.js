// A case of "thermite plugin test" for cloudflare.access.InfrastructureTarget: a target with a private IPv4 address.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.access.InfrastructureTarget("case", {
  hostname: "thermite-test-target",
  ip: { ipv4: { ipAddr: "10.250.0.7" } },
  tags: { purpose: "two" }
})

return { id: made.id }
