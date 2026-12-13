// A Slack app whose URLs point at a worker made in the same deploy, its signing secret handed back to the
// worker, and one notification after everything else.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const cloudflare = thermite.plugin("./plugins/fake", { account: "cf-anomaly", region: "global" })
const slack = thermite.plugin("./plugins/fake", { account: "slack-anomaly", region: "global", token: aws.secrets.getSecret({ id: "slack/config" }).fields["token"] })

const zone = cloudflare.dns.getZone({ name: "anoma.ly" })
const worker = cloudflare.workers.Script("contact", { scriptName: "contact", code: thermite.asset("./worker") })
const site = cloudflare.dns.Record("contact", { zoneId: zone.id, type: "CNAME", name: "contact", content: worker.workersDevUrl, proxied: true })

// Slack verifies the request URL when the app is created, so the worker has to answer first.
const probe = aws.http.Request(
  "probe",
  { method: "GET", url: "https://contact.anoma.ly/_health", expect: { status: 200 }, triggers: [site.id] },
  { retry: { attempts: 20 } },
)
const base = `${worker.workersDevUrl}/slack`
const app = slack.slack.App(
  "contact",
  {
    manifest: {
      display_information: { name: "Contact" },
      settings: {
        event_subscriptions: { request_url: `${base}/events`, bot_events: ["message.channels"] }, // pending, deep in a document: still data
        interactivity: { is_enabled: true, request_url: `${base}/interactive` },
      },
      oauth_config: { scopes: { bot: ["chat:write", "channels:history"] } },
    },
  },
  { dependsOn: [probe], retry: { attempts: 5 } },
)
const secret = cloudflare.workers.Secret("signing-secret", { scriptName: worker.name, secretName: "SLACK_SIGNING_SECRET", value: app.signingSecret })

// "After everything" has to be spelled out: the notification names what it comes after.
aws.http.Request(
  "deploy-notify",
  {
    method: "POST",
    url: "https://hooks.slack.fake.test/services/T000/B000",
    headers: { authorization: aws.secrets.getSecret({ id: "slack/config" }).fields["webhook"] },
    body: { text: `deployed contact to ${thermite.stage}` },
    triggers: [worker.latestVersionId, app.appId],
  },
  { dependsOn: [app, secret] },
)

return { app: app.appId }
