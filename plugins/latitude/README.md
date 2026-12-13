# The latitude plugin

Latitude.sh's API as resource types: projects, SSH keys, first-boot scripts and tags of the team, bare-metal servers
and their deploy config, virtual machines with their network attachments and backups, private networks and their
assignments, elastic IPs and their BGP sessions, public networks, firewalls and their assignments, block, file and
object storage, Kubernetes clusters (LKS) and node pools, inference endpoints, sandboxes, baselines and a GPU cluster's
node groups: 29 types, and 111 reads, of what they are and of what Latitude.sh only reads (plans, regions, operating
systems, the team).

**All of it is generated** by the plugin factory (`docs/factory.md`, `scripts/factory/providers/latitude.mjs`) from
Latitude.sh's API description, and runs on one driver, `lib/generic.js`, from the data the factory writes into
`types.json`. Nothing is written by hand for one resource. `COVERAGE.md` lists every resource with how far it is
verified.

## Provenance

| Source | What it is used for |
|---|---|
| Latitude.sh's API description, `https://spec.speakeasy.com/latitude/latitude/latitude-sh-api-with-code-samples` (the one latitude.sh/docs/api-reference is built from), pinned by its content hash in `factory/latitude/pins.json` | Generation: every operation, field, type, enumeration and example of the types, the reads and the fake |
| Latitude.sh's documentation, latitude.sh/docs | The API's conventions the driver follows: the key in a bearer `Authorization` header (api-reference/authentication), `API-Version` (api-reference/versioning), pages by `page[number]` and `page[size]` (api-reference/pagination), a 429 with `meta.retry_after` (api-reference/rate-limits), and `LATITUDESH_AUTH_TOKEN`, the variable it has an API key exported as; and what a live test may touch (latitude.sh/pricing) |
| What the API does when our own tests run against it | Nothing yet: no API key has been given. A first live run's findings are patches in `factory/latitude/patches` |

Pulumi has no Latitude.sh provider. **Terraform providers and the Terraform registry are excluded by policy:** nothing
here is read or derived from them.

### The audit of the plugin written by hand (December 2026)

The plugin this one replaces (commit `dc5f297`) was written by hand, and its commit, its README, its fake and four of
its comments said it was written from three sources: the API's description, Latitude.sh's documentation and
**Latitude.sh's Terraform provider** (MPL-2.0). What came from the provider can't be told line by line from what came
from the other two, and reading the provider to tell them apart is what the policy excludes. So none of it was kept:

- **Taken from the Terraform provider, as the code said:** the key sent without `Bearer` ("as its Terraform provider
  sends it"), every server update carrying the hostname, a refresh that doesn't compare a server's operating system,
  keys, script and RAID, a firewall's ID taken from the list after its create, a site always sent in capitals,
  monthly billing as the default, `allowReinstall` ("the Terraform provider's `allow_reinstall`"), a project's delete
  sent again while its addresses are released, and a firewall's default SSH rule left out of what a read reports. And
  through them the fake, which was "written from three accounts" of the API, the provider one of them.
- **Its shape:** the same eleven resources the provider has, `plan()`'s refusals (a hostname's characters, billing
  only going up, a reinstall needing the program's word), and the waits of a deploy, a reinstall, a release and a
  drain.

**Regenerated from the description:** the types (their props, outputs and which props replace), the driver
(`lib/api.js`, `lib/generic.js`, `lib/reads.js`, `driver.js`), the reads, the fake and the cases. What the plugin
does now is what the description says: a server's project, plan and operating system are taken by ID or slug and read
back as the thing itself (`references`, from the create's fields and the read's), a server is waited for until its
status, which the description lists, is `on` (a `waiter` patch), a private network's update names its type as the
description's update does (`updateType`), and a tag, a filesystem and an assignment are read in their lists, as the
description has no read of one. `plan.js` is gone: what it refused came from the provider, and nothing in the
description says it.

What the old plugin knew that the description doesn't say is lost until a live run finds it again, as a patch with
`found: live <date>: ...`.

## Config and credentials

| Field | Class | |
|---|---|---|
| `team` | target | The team's slug. Left out, it is pinned from the key on a stage's first deploy: an API key is of one team |
| `apiToken` | access | An API key, as a secret handle: `thermite.secret("latitude")`, or a field of a secret read. A literal is refused |

The credential chain is the plugin's own: `apiToken` from the config, then `LATITUDESH_AUTH_TOKEN`, the variable
Latitude.sh's documentation has an API key exported as. `LATITUDESH_API_URL` points the plugin at another server that
speaks the API: a test's fake.

## Live tests

`scripts/latitude/live.sh` runs the cases that cost nothing (projects, SSH keys, user data, tags, firewalls no machine
is assigned to, private networks no server is in, and the reads) against Latitude.sh with `LATITUDESH_AUTH_TOKEN`, and
sweeps what is named `thermite-test-*` before and after. What costs money (a server, a virtual machine, an address,
storage, a cluster, an endpoint, an assignment to a machine) runs only with `--costly`, and `tests/test.json` keeps
those cases to the fake for `thermite plugin test --live` otherwise. It has not been run: no API key has been given.
