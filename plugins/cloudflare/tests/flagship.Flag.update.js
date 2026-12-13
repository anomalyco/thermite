// A case of "thermite plugin test" for cloudflare.flagship.Flag.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const parentApp = cloudflare.flagship.App("parentapp", { name: "thermite-test-flagship-flag-app" })

const made = cloudflare.flagship.Flag("case", {
  appId: parentApp.id,
  key: "thermite-test-flag",
  description: "thermite test updated",
  defaultVariation: "off",
  enabled: true,
  rules: [],
  variations: { on: true, off: false },
})

return { id: made.id }
