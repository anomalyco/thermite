// The program of redirects.js after an edit: the redirect is a temporary one, and a second rule, which is off,
// sends a path on with the rest of its URL.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

cloudflare.rulesets.Ruleset("redirects", {
  zoneId: zone.id,
  phase: "http_request_dynamic_redirect",
  name: "thermite-test redirects",
  description: "made by thermite's tests",
  rules: [
    {
      action: "redirect",
      expression: "(http.host eq \"thermite-test-old.dev.example.org\")",
      description: "thermite-test: the old name goes to the new one",
      actionParameters: { from_value: { target_url: { value: "https://thermite-test-new.dev.example.org/" }, status_code: 302, preserve_query_string: true } },
    },
    {
      action: "redirect",
      expression: "(http.host eq \"thermite-test-docs.dev.example.org\" and starts_with(http.request.uri.path, \"/v1/\"))",
      description: "thermite-test: the first version's pages",
      enabled: false,
      actionParameters: {
        from_value: { target_url: { expression: "concat(\"https://thermite-test-new.dev.example.org/docs\", http.request.uri.path)" }, status_code: 308 },
      },
    },
  ],
})