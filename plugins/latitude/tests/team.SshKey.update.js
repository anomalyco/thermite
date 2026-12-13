// A case of "thermite plugin test" for latitude.team.SshKey: an SSH key of the team. Nobody holds its private half: it was thrown away when the pair was made. It costs nothing, and scripts/latitude/live.sh runs it
// against Latitude.sh itself with an API key of the team (LATITUDESH_AUTH_TOKEN).

const latitude = thermite.plugin("./plugins/latitude", {})

const made = latitude.team.SshKey("case", {
  name: "thermite-test-key-renamed",
  publicKey: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIDjdy+XXN9YHnBVMU7Y0F+XxpnpkCnSEwW2o9+Ept5Zm thermite-test",
})

return { id: made.id, fingerprint: made.fingerprint }
