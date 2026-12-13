// A case of "thermite plugin test" for cloudflare.rules.ManagedTransforms, run live against dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.rules.ManagedTransforms("case", {
  zoneId: zone.id,
  managedRequestHeaders: [
    { id: "add_client_certificate_headers", enabled: false },
    { id: "add_visitor_location_headers", enabled: false },
    { id: "remove_visitor_ip_headers", enabled: false },
    { id: "add_waf_credential_check_status_header", enabled: false },
  ],
  managedResponseHeaders: [
    { id: "remove_x-powered-by_header", enabled: true },
    { id: "add_security_headers", enabled: false },
  ],
})

return {}
