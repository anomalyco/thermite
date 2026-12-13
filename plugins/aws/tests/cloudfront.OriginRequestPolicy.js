// A case: CloudFront's policies, a function and its key value store, and a public key in a key group, none of them on
// a distribution.

const aws = thermite.plugin("./plugins/aws", { region: "us-east-1", account: "123456789012" })

const tags = { "thermite:test": "true" }
aws.cloudfront.OriginRequestPolicy("forward", {
  comment: "forwards nothing",
  cookiesConfig: { cookieBehavior: "none" },
  headersConfig: { headerBehavior: "none" },
  queryStringsConfig: { queryStringBehavior: "none" },
})
aws.cloudfront.ResponseHeadersPolicy("headers", { comment: "no sniffing", securityHeadersConfig: { contentTypeOptions: { override: true } } })
aws.cloudfront.KeyValueStore("store", { comment: "the function's keys" })
aws.cloudfront.Function("rewrite", { runtime: "cloudfront-js-2.0", comment: "passes the request on", code: "function handler(event) {\n  return event.request\n}\n" })
const key = aws.cloudfront.PublicKey("signer", {
  comment: "signs URLs",
  encodedKey: "-----BEGIN PUBLIC KEY-----\nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjGf/dbaDVyXeR7ugfzNq\nNZhmXCWGK/uqgsiZ0YSeZdf2bYGRNeWT84GZJk7q0jPsle0xnDjdVrtVUskGTkUX\nGJ0HQYpbO1W/y03iU/DVZdwWTNbFUN0HtkVGaQAnQ+Ay9IawjjMW3y4Xcpp2CUon\ntnJy3Lp5yMX2QNxuD0zMHHKpWY4W2eoK7pZAyLCBkxIcw40Z3dN/P0Hn0C757U8d\nvyX3H0Fy40mglTyy3hqUdikwUd45YgjKUMXkb7zF8/soxoOPI8zJMd4J52M6SrWY\npeptui8W0EAyofbtrcIhIccM6ScaBHBzwf5YIN3p8nZwvT15ZPoOILWFxnlyvHe3\nywIDAQAB\n-----END PUBLIC KEY-----\n",
})
aws.cloudfront.KeyGroup("signers", { comment: "the signing keys", items: [key.id] })

return {}
