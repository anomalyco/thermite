// A case of "thermite plugin test" for cloudflare.ssl.ClientCertificate.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const zone = cloudflare.zones.getZone({ name: "dev.example.org" })

const made = cloudflare.ssl.ClientCertificate("case", {
  "zoneId": zone.id,
  "csr": "-----BEGIN CERTIFICATE REQUEST-----\nMIICuTCCAaECAQAwdDELMAkGA1UEBhMCVVMxDjAMBgNVBAgMBVRleGFzMQ8wDQYD\nVQQHDAZBdXN0aW4xFjAUBgNVBAoMDXRoZXJtaXRlLXRlc3QxDTALBgNVBAsMBHRl\nc3QxHTAbBgNVBAMMFHRoZXJtaXRlLXRlc3QtY2xpZW50MIIBIjANBgkqhkiG9w0B\nAQEFAAOCAQ8AMIIBCgKCAQEA4Ds/ya5zxery53XGZA2QUhus8voeZ0dSufi2gzSY\nPtFHnJPVN4eKkpw++UZkIJHWsdLr+wSo1E1dYy8mMSyCAgodbdL7OKmKZeflpYHK\nBVgCuX3bYiEkLy+fGZNXrDUmMmP+EYfy83waEjad4gBbNvO5Puhd0+lwm2/kavNt\nmUUCNMfJ7HVCtN1RCBLz/Qs+WpEXnU83PpFylH2hkWloBzS0LOjQifOUxGZnd0pZ\nnM155JOwmDVsEahavNjwSwcrH8Y2LT7q8KQVmuuME9MDPgwbC5rxkh1KZSZAV6Wd\nLe5Gj5hSbzm/amSrhWVATjYRcMrHuIsQQwzhIGWunh5b/wIDAQABoAAwDQYJKoZI\nhvcNAQELBQADggEBAEgyMEVWwfChzU4frolOa0GbiO74z8PR5TCNrubLUPIXMhkz\nOCiFzqfYGE5am6i91GHoJdvq+DFjQcpFFjdJeV+Ot2DYvqsGyg+7fYjrlvsf5weE\n1LGgxiQlDd5T+rxr0an97meYEkxjR91AEobyQkd6+JhyM8wkdJeROv0qxEtcYszk\nreIUCrIOZz6Ca//26tOODqqvejDGFt6xFpPyJPpTaGrnnr8jHVzze5yaaVvikmNW\nvfpOPybIqcgfAz6RwRJAobOVA+PXie1W7FNDw8HvpSgDF6RLzIGQTtPh88WQHdYD\nP0xSb9c7hThLHvZoby/J4WDryDkDRBhJSylralk=\n-----END CERTIFICATE REQUEST-----",
  "validityDays": 365
})

return { id: made.id }
