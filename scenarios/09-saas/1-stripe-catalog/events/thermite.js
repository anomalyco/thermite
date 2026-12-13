// A Stripe catalog and a webhook. Prices are immutable: a new amount is a new price, and the old one is archived.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const stripe = thermite.plugin("./plugins/fake", {
  account: "stripe-anomaly",
  region: "live",
  token: aws.secrets.getSecret({ id: "stripe/api" }).fields["secretKey"],
})

const billing = thermite.component("billing", () => {
  const product = stripe.stripe.Product("pro", { productName: "Pro", metadata: { stage: thermite.stage } }, { retain: true })
  const retry = { retry: { attempts: 4 } }
  const monthly = stripe.stripe.Price("pro-monthly", { product: product.id, unitAmount: 5900, interval: "month", lookupKey: "pro_monthly", transferLookupKey: true }, retry)
  stripe.stripe.Price("pro-yearly", { product: product.id, unitAmount: 49000, interval: "year", lookupKey: "pro_yearly" }, retry)

  const endpoint = stripe.stripe.WebhookEndpoint("billing", { url: "https://billing.anoma.ly/stripe", events: ["invoice.paid", "customer.subscription.deleted"] })
  // The signing secret is returned once. A secret output can go straight into the store the ingester reads.
  aws.secretsmanager.Secret("webhook-signing", { secretName: "billing/webhookSigningSecret", value: endpoint.secret })

  return { priceId: monthly.id, productId: product.id }
})

return billing
