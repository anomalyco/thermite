# A server at Latitude.sh, and the names at Cloudflare that lead to it

One program, two clouds: a bare-metal server at Latitude.sh, and in a Cloudflare zone the names that point at it.

| In the program | What it is |
|---|---|
| `latitude.projects.Project`, `latitude.team.SshKey`, `latitude.team.UserData` | Where the server lives, the key it is deployed with, and what it does on its first boot: nginx and `cloudflared` |
| `latitude.servers.Server` | The server: a plan, a site, an operating system. Protected, because a server holds what is on its disks |
| `cloudflare.dns.Record` `origin-v4`, `origin-v6` | An A and an AAAA record that point straight at the server's addresses |
| `cloudflare.dns.Record` `site` | A proxied hostname: visitors reach Cloudflare, and Cloudflare the server |
| `cloudflare.tunnels.Tunnel`, `cloudflare.tunnels.Config`, `cloudflare.dns.Record` `tunnel` | The alternative: a tunnel, its one rule, and the CNAME that points a hostname at it. The server opens no port for it |
| `command.Command` | Gives the tunnel's token to `cloudflared` on the server, over SSH |

The server's addresses don't exist until it is deployed. They flow from `server.primaryIpv4` into the records as values that are known after apply, and the apply makes the records once the server is on: no second deploy.

## Plan it

From the repository root, build the Blood binary and select the example. For a local plan, follow [Without keys](#without-keys) after creating the stage.

```sh
./scripts/build.sh
export PATH="$PWD/blood/out:$PATH"
cd examples/dns-cloudflare-latitude
thermite lock
thermite stage new dev
```

With both tokens set in your environment:

```sh
thermite plan --stage dev
```

- `CLOUDFLARE_API_TOKEN` is a token for the account and the zone the first two constants name: the example account and `dev.example.org`.
- `LATITUDESH_AUTH_TOKEN` is an API key of a Latitude.sh team (the dashboard, Settings & Billing, API Keys).
- **A plan costs nothing. An apply deploys a real server**, which is billed by the hour from the moment it is asked for until it is deleted.

Before an apply:

- **Put your own public key into `publicKey`.** The one in the program is nobody's. The last step reaches the server over SSH with that key, as the user `ubuntu`, through the SSH agent of the machine that deploys.
- **Look at what the site has:** `latitude.plans.findPlans({ location: "DAL", inStock: true })` in a program, or the dashboard. A site that has no machine of the plan fails the apply with what Latitude.sh says, as `latitude.Invalid`.

## What the plan says

```text
plan sha256:4383ed178c2db9cb58dbdf7924753d77c59cf8e43c40a93477eac93c29a44a1c for stage dev
new stage dev: pinning team "thermite-fake" of latitude~44136f (credentials: env LATITUDESH_AUTH_TOKEN)
  create           latitude.projects.Project:project  [latitude:thermite-fake]  thermite.js:27
  create           latitude.team.SshKey:deploy  [latitude:thermite-fake]  thermite.js:33
  create           latitude.team.UserData:boot  [latitude:thermite-fake]  thermite.js:37
  create           latitude.servers.Server:web  [latitude:thermite-fake]  thermite.js:54
  create           cloudflare.dns.Record:origin-v4  [cloudflare:00000000000000000000000000000001]  thermite.js:71
  create           cloudflare.dns.Record:origin-v6  [cloudflare:00000000000000000000000000000001]  thermite.js:72
  create           cloudflare.dns.Record:site  [cloudflare:00000000000000000000000000000001]  thermite.js:77
  create           cloudflare.tunnels.Tunnel:edge  [cloudflare:00000000000000000000000000000001]  thermite.js:83
  create           cloudflare.tunnels.Config:edge  [cloudflare:00000000000000000000000000000001]  thermite.js:85
  create           cloudflare.dns.Record:tunnel  [cloudflare:00000000000000000000000000000001]  thermite.js:90
  create           command.Command:cloudflared  [local]  thermite.js:96
summary: {"create":11,"update":0,"replace":0,"delete":0,"cuts":0}
```

**This plan was made against the two plugins' fakes** (`thermite plugin fake plugins/latitude` and `plugins/cloudflare`), which is why the team is `thermite-fake`. Both the Latitude.sh plugin and its fake are generated from the same API description.

`thermite plan --stage dev --json` is the plan an agent reads. A record that waits for the server says so, and names what it waits for:

```json
{
  "key": "cloudflare.dns.Record:origin-v4",
  "actions": ["create"],
  "props": {
    "zoneId": "0000000000000000000000000000d0e5",
    "name": "origin.thermite-test-dev",
    "type": "A",
    "content": { "$pending": "latitude.servers.Server:web.primaryIpv4" },
    "ttl": 300,
    "comment": "the server itself"
  },
  "deps": ["latitude.servers.Server:web"]
}
```

The tunnel's token is a secret, and a plan holds a handle where it goes, never the token:

```json
{
  "key": "command.Command:cloudflared",
  "actions": ["create"],
  "props": {
    "run": ["ssh", "-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectionAttempts=60", { "$join": ["ubuntu@", { "$pending": "latitude.servers.Server:web.primaryIpv4" }] }, "sudo cloud-init status --wait >/dev/null </dev/null; sudo xargs cloudflared service install"],
    "stdin": { "$secret": "out:cloudflare.tunnels.Tunnel:edge.token" },
    "inherit": ["HOME", "SSH_AUTH_SOCK"],
    "triggers": [{ "$pending": "cloudflare.tunnels.Tunnel:edge.id" }, { "$pending": "latitude.servers.Server:web.id" }]
  },
  "deps": ["cloudflare.tunnels.Tunnel:edge", "latitude.servers.Server:web"]
}
```

## What an apply does

1. The project, the key, the first-boot script and the tunnel are made at once: nothing of theirs waits for the server.
2. The server is deployed. The apply waits until Latitude.sh says its status is `on`, as its API description lists the statuses of a deploy. A wait of an hour that runs out fails with `latitude.Timeout`, and one whose status is `failed_deployment` fails with `latitude.Failed`.
3. With the server's addresses known, the three records that point at it are made. The tunnel's rule and its record follow the tunnel.
4. The command gives the token to `cloudflared` on the server, once its first boot is done.

The outputs are the server's address and the three names:

```json
{
  "server": "203.0.113.4",
  "origin": "origin.thermite-test-dev.dev.example.org",
  "site": "https://thermite-test-dev.dev.example.org",
  "tunnel": "https://tunnel.thermite-test-dev.dev.example.org"
}
```

## What is open

A server at Latitude.sh has no firewall in front of it: what listens on it is open to the world. Here that is SSH and nginx on port 80, which is what the `origin` records and the proxied hostname need.

- **A tunnel needs no open port.** A server that is reached only through `tunnel.…` can close everything but SSH.
- **Latitude.sh's own firewall runs on the server** (latitude.sh/docs/networking/firewall), and is billed by the machine it protects (latitude.sh/pricing/networking). The plugin has `latitude.networks.Firewall` and `latitude.networks.FirewallAssignment` for the rules and for which machines they are for (`plugins/README.md`, latitude).

## What a change does

| The program changes | The plan |
|---|---|
| The server's `hostname`, its `project`, its `billing` | An update, where the server is: what Latitude.sh's update of a server takes |
| Its `plan`, `site`, `operatingSystem`, `sshKeys` or `userData` | A replace, which `protect: true` refuses (`E_PROTECTED`). Without the protection the new server is deployed first, the records move to its addresses, and the old one is deleted last |
| The text of the first-boot script | An update of `latitude.team.UserData`. The server is not touched: a script runs when a server is deployed |
| A record's `content`, `ttl`, `comment`, `proxied` | An update of that record |
| The tunnel's rules | An update of `tunnels.Config` |
| The server leaves the program, or `thermite destroy` | Refused while the server is protected. Take `protect` off in a deploy of its own, then remove it |

## A zone that already has records

A zone that was made by hand is brought under thermite by a loop over a read. The plan shows one adoption per record and not one change (`plugins/README.md`, DNS records):

```js
for (const record of cloudflare.dns.findRecords({ zoneId: zone.id })) {
  cloudflare.dns.Record(`${record.name}/${record.type}/${record.id}`, record.props, { adopt: record.adopt })
}
```

## Without keys

From the example directory, start both fakes and substitute the addresses they print in the plan command:

```sh
thermite plugin fake ../../plugins/latitude &     # {"address":"http://127.0.0.1:41233","base":"LATITUDESH_API_URL",...}
thermite plugin fake ../../plugins/cloudflare &   # {"address":"http://127.0.0.1:41307","base":"CLOUDFLARE_BASE_URL",...}
LATITUDESH_API_URL=http://127.0.0.1:41233 LATITUDESH_AUTH_TOKEN=x \
CLOUDFLARE_BASE_URL=http://127.0.0.1:41307 CLOUDFLARE_API_TOKEN=x thermite plan --stage dev
```

The fakes replace the cloud APIs only. The SSH step still runs a local command on apply.
