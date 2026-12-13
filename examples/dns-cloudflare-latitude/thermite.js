// A server at Latitude.sh, and the names at Cloudflare that lead to it: a pair of records that point straight at
// its addresses, a hostname that Cloudflare proxies to it, and a tunnel, for a service that opens no port to the
// world.
//
// The Cloudflare half deploys to the dev account and its zone, like examples/cloudflare. The Latitude.sh half
// deploys a real server, which is paid for by the hour from the moment it is asked for: plan it as often as you
// like, and apply it when you mean to.
//
//   CLOUDFLARE_API_TOKEN=... LATITUDESH_AUTH_TOKEN=... thermite plan --stage dev

const account = "00000000000000000000000000000001"
const domain = "dev.example.org"
// The SSH key the server is deployed with. This one is nobody's: put the public half of a key of yours here, the
// one line of its .pub file. The command at the end reaches the server with that key.
const publicKey = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJLuMhjQBR7HrqsBx+AMMTCzkQf2nx2qFPBzjLf1IDQu deploy"

const cloudflare = thermite.plugin("../../plugins/cloudflare", { accountId: account })
const latitude = thermite.plugin("../../plugins/latitude", {})
const command = thermite.plugin("thermite:command", {})

const zone = cloudflare.zones.getZone({ name: domain })
// The names are relative to the zone: thermite-test-dev, origin.thermite-test-dev, tunnel.thermite-test-dev.
const host = `thermite-test-${thermite.stage}`

// ---- the server ------------------------------------------------------------------------------------------------------

const project = latitude.projects.Project("project", {
  provisioningType: "on_demand",
  environment: thermite.stage === "production" ? "Production" : "Development",
})

// The key is the team's, as the server's deploy takes keys of the team.
const key = latitude.team.SshKey("deploy", { publicKey })

// What the server does on its first boot: a web server on port 80, and cloudflared, which the tunnel needs. It is
// written as text: Latitude.sh takes a script as base64, and the plugin sends it so.
const boot = latitude.team.UserData("boot", {
  description: `${host}: nginx and cloudflared`,
  content: [
    "#cloud-config",
    "packages:",
    "  - nginx",
    "runcmd:",
    "  - curl -fsSL -o /tmp/cloudflared.deb https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64.deb",
    "  - dpkg -i /tmp/cloudflared.deb",
    "",
  ].join("\n"),
})

// The plan, the site and the operating system are slugs: latitude.plans.findPlans({ location: "DAL", inStock: true })
// lists what Dallas has. A change of any of them is another server, and a server holds what is on its disks: it is
// protected, so a plan that would replace or delete it fails until the program says otherwise. It is billed by the
// hour, and a create waits until it is on and has its addresses, which the records below take.
const server = latitude.servers.Server(
  "web",
  {
    project: project.id,
    plan: "c3-small-x86",
    site: "DAL",
    operatingSystem: "ubuntu_24_04_x64_lts",
    sshKeys: [key.id],
    userData: boot.id,
    billing: "hourly",
  },
  { protect: true },
)

// ---- names that point straight at the server ---------------------------------------------------------------------------

// The server's addresses are known once it is deployed: the records wait for it, in the same apply.
cloudflare.dns.Record("origin-v4", { zoneId: zone.id, name: `origin.${host}`, type: "A", content: server.primaryIpv4, ttl: 300, comment: "the server itself" })
cloudflare.dns.Record("origin-v6", { zoneId: zone.id, name: `origin.${host}`, type: "AAAA", content: server.primaryIpv6, ttl: 300, comment: "the server itself" })

// ---- a hostname Cloudflare proxies -------------------------------------------------------------------------------------

// A proxied record: visitors reach Cloudflare, which reaches the server. It has no TTL of its own.
const site = cloudflare.dns.Record("site", { zoneId: zone.id, name: host, type: "A", content: server.primaryIpv4, proxied: true, comment: "the site, behind Cloudflare" })

// ---- the alternative: a tunnel -----------------------------------------------------------------------------------------

// A tunnel needs no open port: cloudflared on the server connects out to Cloudflare, and a hostname is pointed at
// the tunnel. A server whose every hostname is behind a tunnel can close its ports to the world.
const tunnel = cloudflare.tunnels.Tunnel("edge", { configSrc: "cloudflare" })

cloudflare.tunnels.Config("edge", {
  tunnelId: tunnel.id,
  ingress: [{ hostname: `tunnel.${host}.${domain}`, service: "http://localhost:80" }],
})

const tunneled = cloudflare.dns.Record("tunnel", { zoneId: zone.id, name: `tunnel.${host}`, type: "CNAME", content: tunnel.cname, proxied: true, comment: "the site, through the tunnel" })

// What runs the tunnel is its token, a secret: it goes to the server over SSH, on the command's input. A plan
// and a log show a handle where it is, and the state holds it encrypted. A server that was just deployed takes a
// moment to answer, so SSH tries for a while. The command waits for the first boot to finish, and runs again
// when the tunnel or the server is another.
command.Command("cloudflared", {
  run: [
    "ssh",
    "-o",
    "StrictHostKeyChecking=accept-new",
    "-o",
    "ConnectionAttempts=60",
    `ubuntu@${server.primaryIpv4}`,
    "sudo cloud-init status --wait >/dev/null </dev/null; sudo xargs cloudflared service install",
  ],
  stdin: tunnel.token,
  inherit: ["HOME", "SSH_AUTH_SOCK"],
  triggers: [tunnel.id, server.id],
})

return {
  server: server.primaryIpv4,
  origin: `origin.${host}.${domain}`,
  site: `https://${site.fqdn}`,
  tunnel: `https://${tunneled.fqdn}`,
}