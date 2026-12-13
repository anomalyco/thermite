// A case of "thermite plugin test" for cloudflare.turnstile.Widget: a widget on a hostname of dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.turnstile.Widget("case", {
  name: "thermite-test-turnstile-widget-2",
  domains: ["thermite-test.dev.example.org"],
  mode: "managed",
  region: "world",
  botFightMode: false,
  offlabel: false,
  ephemeralId: false,
  clearanceLevel: "interactive",
})

return { id: made.id }
