# Examples

Start with `hello/` for a local run. `aws/`, `cloudflare/` and `dns-cloudflare-latitude/` use cloud APIs. See the [plugin guide](../plugins/README.md).

| Example | What it shows |
|---|---|
| `hello/` | The smallest program: a value that is known after apply flowing into another resource, and the stack's outputs |
| `services/` | Several files. A read at plan decides what is declared, a component per item, passwords as secret handles, a command as an effect, and stages |
| `probe/` | A cut: a decision on a value that is known after apply, with a preview of each answer, and an apply that goes on past it |
| `stacks/` | Two stacks in one project. One reads the other's outputs, a secret among them |
| `site/` | A build as part of a deploy: it runs in apply when its key changes, never in a plan, and what is deployed takes the hash of its output |
| `plugin/` | A plugin of the project's own: a folder with schemas, a `plan()` that can refuse and a driver, pinned by hash |
| `aws/` | A Lambda function with a public URL serving an object from a private S3 bucket.|
| `cloudflare/` | A small real app on `plugins/cloudflare`: a Worker with an R2 bucket and a KV namespace, on its workers.dev address and on a hostname of a zone. A read at plan, names thermite chooses, values that are known after apply flowing into the Worker's bindings |
| `dns-cloudflare-latitude/` | Two clouds in one program: a bare-metal server on `plugins/latitude`, and on `plugins/cloudflare` the records that point at its addresses, a proxied hostname, and a tunnel whose token reaches the server as a secret. Its `README.md` has the plan |

Build the Blood binary from the repository root, then run the example from its directory:

```sh
./scripts/build.sh
export PATH="$PWD/blood/out:$PATH"
cd examples/hello
thermite lock                      # once: pins the plugins and makes thermite.lock
thermite stage new dev             # once: the stage, as a Terraform workspace or a Pulumi stack
thermite plan --stage dev          # what an apply would do. --json prints the plan an agent reads
thermite apply --stage dev
thermite status --stage dev        # the stack's state and its outputs
thermite schema file.File          # what a type takes and returns
thermite reference                 # what a program can say, on one page
thermite refresh --stage dev       # what differs between state and what is really there
thermite destroy --stage dev
```

A project commits its `thermite.lock`. The examples don't: whoever runs one locks it first, and the lockfile, the local state in `.thermite/` and what the programs write to `out/` are ignored by git.

`cloudflare/` needs a token in `CLOUDFLARE_API_TOKEN`, and it deploys to the account and the zone its first two constants name: the example account. `scripts/cloudflare/live.sh` runs it through plan, apply, an update, drift and destroy against the real API.

`dns-cloudflare-latitude/` needs that token and an API key of a Latitude.sh team in `LATITUDESH_AUTH_TOKEN`. A plan of it costs nothing, and an apply deploys a server that is billed by the hour. For a plan without keys, use [both plugins' fakes](dns-cloudflare-latitude/README.md#without-keys).
