// A case of "thermite plugin test": the redirects of a zone, which are the rules of one phase of it. A rule's
// own fields are spelled as a program spells them, and an action's parameters as the API does.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

cloudflare.rulesets.Ruleset("redirects", {
  zoneId: zone.id,
  phase: "http_request_dynamic_redirect",
  name: "thermite-test redirects",
  rules: [
    {
      action: "redirect",
      expression: "(http.host eq \"thermite-test-old.dev.example.org\")",
      description: "thermite-test: the old name goes to the new one",
      actionParameters: { from_value: { target_url: { value: "https://thermite-test-new.dev.example.org/" }, status_code: 301, preserve_query_string: true } },
    },
  ],
})