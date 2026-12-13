// A case of "thermite plugin test" for cloudflare.emailSecurity.Domain: a domain onboarded through direct delivery.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.emailSecurity.Domain("case", {
  "allowedDeliveryModes": [
    "DIRECT"
  ],
  "domain": "thermite-test.dev.example.org",
  "dropDispositions": [
    "MALICIOUS"
  ],
  "ipRestrictions": [
    "192.0.2.1"
  ],
  "regions": [
    "GLOBAL"
  ],
  "folder": "Inbox"
})

return { id: made.id }
