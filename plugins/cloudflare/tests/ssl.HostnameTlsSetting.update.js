// A case of "thermite plugin test" for cloudflare.ssl.HostnameTlsSetting: the minimum TLS version of a hostname under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.ssl.HostnameTlsSetting("case", {
  zoneId: zone.id,
  settingId: "min_tls_version",
  hostname: "thermite-test-tls.dev.example.org",
  value: "1.3"
})

return {}
