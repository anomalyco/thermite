// A case of "thermite plugin test" for cloudflare.ssl.OriginCaCertificate: an Origin CA certificate for a name under dev.example.org.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.ssl.OriginCaCertificate("case", {
  csr: "-----BEGIN CERTIFICATE REQUEST-----\nMIICojCCAYoCAQAwJTEjMCEGA1UEAwwadGhlcm1pdGUtdGVzdC5kZXYuYW5vbWEu\nbHkwggEiMA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQCiJsQsYZrkmRvfBXHj\nbyivK2JLo5ByyBS5EivA3JtJt5hTUT4R+cD6ozLfdpyHPPcdxkqIORKLAvrjws/x\nzL/QrBA28jb9Qr51KLZC1La7WuePQzZXGyYd67V8FXCAoitkiWaDpbqr5YR5SilB\nctWrSaEhLQCBB/2p+1s56kH/GkLS/yImqu38KZpIundW31l9orKl9nC05FrWR6yp\nJseABDvkKolZq29lEZOicuKmZwHvb/GA5yNoan/duxlq1mwGzbh9P4iiepTH63aS\nWZTxL1k34tsmHWh3o6FoK5DxVYpslpe5tavYJ0n8e2aDPfrLX+WBMJPntxTkWR4U\nDUQvAgMBAAGgODA2BgkqhkiG9w0BCQ4xKTAnMCUGA1UdEQQeMByCGnRoZXJtaXRl\nLXRlc3QuZGV2LmFub21hLmx5MA0GCSqGSIb3DQEBCwUAA4IBAQCCh9hiyPevufyX\nbQxhhOhhMTphBXtvXfcYzS+KJan19wKeSG9WlUyMozRkms3KayteD15AEAK1M2SV\n+91HIK3ZPdbUsHFcu0HBeI+CmGbHqusrDzrvyas+Zihjx5zqSJKfYkXKK79ZJTVy\nNgix+hSZkXt0bYZn0/P5jQbjcDtQ4taWUf7sFTgcaRWX96fN9iORpe0B38eEqxhh\nW4Dw3giECbqlU5O3znOtPE2J/cKVFMEE9TBPJbpYZiVl1vmweoQ/uEuStBZLsiqF\nQZfZp1gScRHq8gJSBsEOrKveo1rQcrH2rlRNpHotQvxEbazyf8LqbOjzEPoNNGX/\nsd59vAbi\n-----END CERTIFICATE REQUEST-----",
  hostnames: ["thermite-test.dev.example.org"],
  requestType: "origin-rsa",
  requestedValidity: 7
})

return { id: made.id }
