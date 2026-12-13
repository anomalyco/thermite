// The same program with one prop changed in place.

const cloudflare = thermite.plugin("./plugins/cloudflare", { accountId: "00000000000000000000000000000001" })

const made = cloudflare.zeroTrust.ResourceLibraryApplication("case", {
  name: "thermite-test-resource-library-app",
  humanId: "thermite-test-resource-library-app",
  categoryId: 12,
  hostnames: ["thermite-test-app.dev.example.org", "thermite-test-app-2.dev.example.org"],
  portProtocols: ["tcp/443"]
})

return { id: made.id }
