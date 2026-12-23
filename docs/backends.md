# State backends

Thermite ships three native backends. `local` keeps a project's state on one
machine. `s3` and `r2` share it between checkouts. None is an infrastructure
plugin: the backend has to work before the program and its plugins load.

`thermite.lock` records the project's default `backend` (set with `thermite
backend set`). Set `THERMITE_BACKEND` in the environment to override it for a
single command or CI stage (for example, pointing `dev` at a separate account's
bucket without changing `thermite.lock`).

## Cloudflare R2

Thermite talks directly to `api.cloudflare.com/client/v4` using the R2
Objects REST API. Use a private, default-jurisdiction bucket with public
access disabled. No Worker or AWS infrastructure is required.

### Provision once

Create an enabled R2 Bucket Lock rule for **exactly `thermite-v1/`** with
**indefinite** retention, before writing anything under the prefix. In the
Cloudflare dashboard, open the bucket's Settings → Bucket Lock Rules.
Check with `cf r2 buckets locks get thermite-state` (select the account with
`CLOUDFLARE_ACCOUNT_ID`). The matching rule must look like this:

```json
{
  "id": "thermite-state-revisions",
  "prefix": "thermite-v1/",
  "enabled": true,
  "condition": { "type": "Indefinite" }
}
```

To bootstrap the bucket and verify or apply the lock rule from the CLI:

```sh
export CLOUDFLARE_ACCOUNT_ID='<account-id>'
cf r2 buckets get thermite-state || cf r2 buckets create --name thermite-state --location-hint enam --storage-class Standard
cf r2 buckets locks get thermite-state
```

Keep the state bucket itself out of the stacks whose state it stores: if you manage
it with Thermite, put it in a separate local-state bootstrap stack with
`{ adopt: "thermite-state", protect: true }`. `plugins/cloudflare` currently manages
`cloudflare.r2.Bucket` properties only and does not expose R2 Bucket Lock rules
(`/lock`), so the indefinite `thermite-v1/` lock rule is managed out-of-band via
`cf r2 buckets locks` or the Cloudflare dashboard.

The rule name is arbitrary. Thermite checks the exact prefix, enabled flag
and retention type once when opening the store, not on every checkpoint.
**Keep the policy active continuously.** Policy administration and object
writes are separate API calls. A runner can't protect against a concurrent
administrator disabling retention. Restrict policy changes, never reuse
this namespace with a gap in protection, and stop all writers and audit
history if protection is interrupted.

### Runner setup

Use `CLOUDFLARE_API_TOKEN` or the default Linux `cf` OAuth login
(`~/.config/cloudflare/config/default.json`). An explicit token takes
precedence. Set `THERMITE_R2_TOKEN` instead when the state bucket lives
in a different Cloudflare account (or uses a separate token) than the
Cloudflare plugin. The identity needs account-scoped `Workers R2 Storage Read`
and `Workers R2 Storage Write`: the R2 REST API rejects bucket-scoped
`Workers R2 Storage Bucket Item` tokens with HTTP 403 (those only work with
the S3-compatible API). Check `cf auth whoami`
before starting; Thermite doesn't refresh OAuth during commands.

Like `local` and `s3://`, the R2 backend uses **per-value secret encryption**
with **lazy key loading**. State JSON (resource names, structure, plain
inputs/outputs, locks and plans) is stored in plaintext inside R2 (relying on
R2's built-in encryption at rest and bucket ACLs), so `status`, `stage ls`,
`inspect` and `abort` work without an encryption key. Thermite never stores
an encryption key inside the R2 bucket.

For a project with **no stored secrets** (including projects that only read
versioned secrets from an external manager such as AWS Secrets Manager):

```sh
export CLOUDFLARE_ACCOUNT_ID='<account-id>'
thermite init
thermite backend set "r2://$CLOUDFLARE_ACCOUNT_ID/thermite-state"
thermite stage new prod
thermite plan --stage prod
```

Bare `r2://` URLs refuse to store secrets (`thermite secret set`, generated
secret outputs, secret stack outputs) or fingerprint unversioned secret reads
(`E_STATE_KEY`).

#### Storing secrets in R2 (`?keyId=`)

To store named secrets or generated secret outputs in R2, generate a 32-byte
random key out of band and pin its fingerprint in the URL with `?keyId=`.
Supply the key only when a command needs to seal, open or fingerprint a secret,
via `THERMITE_ENCRYPTION_KEY` (64 hex characters in the environment) or a
private mode-0600 file at `THERMITE_ENCRYPTION_KEY_FILE` (or
`THERMITE_R2_KEY_FILE`). Back it up separately: losing the key loses access
to sealed secret values.

```sh
export THERMITE_ENCRYPTION_KEY_FILE="$HOME/.config/thermite/r2.key"
mkdir -p "$(dirname "$THERMITE_ENCRYPTION_KEY_FILE")"
# Once only. Never replace an existing key.
(umask 077; set -C; openssl rand -hex 32 > "$THERMITE_ENCRYPTION_KEY_FILE") || exit 1
# Public fingerprint: first 32 hex characters of SHA-256 of the raw bytes.
key_id=$(python3 -c 'import hashlib,os; print(hashlib.sha256(bytes.fromhex(open(os.environ["THERMITE_ENCRYPTION_KEY_FILE"]).read())).hexdigest()[:32])')
thermite backend set "r2://$CLOUDFLARE_ACCOUNT_ID/thermite-state?keyId=$key_id"
```

Commit `thermite.lock`, which pins the URL and project ID. Other checkouts
only need Cloudflare authentication for keyless operations, plus the key
when sealing or decrypting stored secrets. Use explicit stages for
named secrets. Backend selection doesn't migrate state. The REST store
uses a new namespace; the same URL can have state in an earlier backend
outside `thermite-v1/`. Do not mix clients or assume an empty stage
means there are no deployed resources.

### Ordering and retention

The REST upload endpoint ignores HTTP preconditions. Instead, each logical
object is an append-only sequence under
`thermite-v1/<project>/<path>!<slot>`. Revision `n` starts at 1 and is
stored as the 16-digit decimal complement `9999999999999999 - n`. A
strongly consistent prefix list with `per_page=1` finds the newest revision
first. Listing paths uses `!` as a delimiter to group all revisions.

A writer holding revision `n` can only publish `n+1`. Two writers therefore
target the same immutable key. The lock rejects the loser (HTTP 409, R2
code 10069); only that error is treated as a definite conflict. On a 5xx
the client can retry the identical nonce-prefixed bytes at the same slot. If
that conflicts, it checks whether those exact bytes already committed.
The journal rechecks ownership and serial before publishing against a
new revision. Deletion appends an authenticated tombstone, and recreation
continues the sequence.

A normal inline checkpoint costs three requests: one bounded LIST, one
GET of the current head, then one PUT. Additional journal pieces require
separate requests. A stage listing groups paths and resolves each current
revision to filter tombstones. The lock rule is not fetched on this hot path.

Every revision, including lease renewals, plans, secrets and tombstones,
is retained indefinitely. Monitor storage and API quotas. A named secret
removed today still exists encrypted in older revisions. Each revision body is wrapped in a plaintext envelope (`plain:v1:<32-hex-nonce>:`)
so an ambiguous 5xx retry can prove via byte equality whether its own PUT won.
When `?keyId=` is configured, only secret values are encrypted inside the state
using ChaCha20-Poly1305 and stage keys derived with HMAC-SHA256 over the
account, bucket, project, stack, stage and generation. Paths, sizes and access
patterns are visible. Separate keys and buckets for different trust
boundaries. Preserve the entire prefix in backups and trust all writers.

To run the live two-checkout test, set `THERMITE_TEST_R2` to a configured
URL and run `node --test blood/acceptance/backend-r2.test.mjs` with a
built CLI. The test uses a new project and leaves immutable test history.

## Amazon S3

On a new project, before deploying anything:

```sh
thermite init
thermite backend set 's3://team-state/platform?region=us-east-1'
thermite stage new dev
thermite plan --stage dev
```

If the S3 bucket does not exist yet, `thermite stage new` (or the first write)
automatically creates it in the configured region and hardens it with public
access blocked, versioning enabled, `BucketOwnerEnforced` ownership controls,
and default `AES256` bucket encryption. Read-only commands (`plan`, `status`,
`refresh`) never create a bucket. Existing buckets are used as-is and do not
require `s3:CreateBucket` or `s3:PutBucket*` permissions.

When `kms` is omitted, Thermite lazily creates a symmetric KMS key per project
and stage at `alias/thermite/<project>/<stage>` in the same region the first
time a secret is written (all stacks in that stage share the CMK while keeping
separate wrapped data keys in S3). Pass `&kms=<id-alias-or-arn>` to pin an
existing KMS key instead.

Commit `thermite.lock` and the source files. The lock pins the project ID,
backend URL and plugin hashes. Don't copy `.thermite/` to teammates or CI.
Each runner uses its own AWS identity. Use an AWS profile with static
credentials or an active IAM Identity Center login
(`aws sso login --profile <profile>`), or supply `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and,
for temporary credentials, `AWS_SESSION_TOKEN`. An explicit `AWS_PROFILE`
selects the profile instead of environment credentials. `backend set` selects storage; it does
not upload local state, move resources, create buckets or provision KMS keys.
The local `dev` created by `init` is distinct from the remote `dev`.

S3 object keys begin with the configured prefix and project ID. The
stage's current checkpoint, lock and abort flag share one small **head**
object. A conditional write checks its ETag, so a stale writer can't publish
a checkpoint after a takeover. Saved plans belong to a specific incarnation
of a stage. The local plugin pack cache is not shared.

## Checkpoints and backups

All backends store pending operations before dispatch and record results
before dependent changes run. They can save independent operations together.
A crash can still leave an operation whose cloud outcome needs to be
observed. Run the command again to recover.

Small local stages stay in a single JSON file. Larger stages and shared stages use
a snapshot plus a bounded set of changes. The head names immutable pieces
and holds the most recent small changes. Each successful write is durable;
folding changes into a snapshot later does not determine what is committed.
Existing full state is readable. Use the same or a newer CLI across a team
once a writer has switched a stage to the new format.

Large inline values, such as a Worker's source, can share one copy across
a saved plan, the resource and its recovery records. When a plugin accepts
`thermite.asset(...)`, prefer that for an existing file or build directory:
the asset already records a path and digest. Keep build artifacts available
through apply.

- **Local:** back up all of `.thermite/` with the corresponding lockfile.
  The stage file and its `.bak` may be pointers into `.thermite/journal/`;
  neither pointer is sufficient on its own.
- **S3:** keep bucket versioning enabled. Preserve the head, referenced
  snapshots, changes, blobs, saved plans, named secrets and wrapped keys.
  Don't expire objects by age under the journal prefix: an old blob can
  still be live. Compaction bounds replay, not total storage. There is no
  automatic garbage collection within a live stage.
- Restore a consistent set while writers are stopped. Keep the original
  project identity and key context. Never publish a previous lease as a
  new one. A missing or damaged object requires recovery, not another apply
  against empty state.

See the [storage research](design/v3/state-storage.md) for measurements,
format tradeoffs and recovery invariants.

## Who can read a secret?

On S3, each **project + stack path + stage** has its own data key. The key used by
`app/dev` is not the one used by `app/prod` or `db/dev`. KMS wraps those keys
with the configured wrapping key. Thermite binds each operation to the scope
using the KMS encryption context (`thermite:project`, `thermite:stack`, `thermite:stage` and `thermite:generation`) and stores only the wrapped data key in S3.
The host decrypts secret values in memory. Secret outputs and named secrets
are encrypted before upload. Resource names, ordinary inputs and outputs,
dependencies and other state metadata can still be visible to S3 readers.

Different data keys alone do not separate people. Restrict the KMS policy
by encryption context and IAM principal to control who may unwrap which
stack's keys. A principal with unrestricted decrypt access to the wrapping
key and read access to the bucket can read secrets across its stacks.
Plan for `kms:GenerateDataKey` and `kms:Decrypt` permissions (plus
`kms:CreateKey`, `kms:CreateAlias`, and `kms:ScheduleKeyDeletion` when letting
Thermite create the default per-stage key) and S3 list, read, write and delete
access. Consumer discovery reads the project's other
state objects. Bucket-side encryption may require additional permissions.

A consumer reading a secret through `thermite.outputs` needs access to the
producer's key. If it exports the value again, Thermite seals it with the
consumer's key. A later reader of the consumer's output needs access to the
consumer's key; consider this when deciding which outputs to export.

Destroying resources leaves the stage and its named secrets intact.
Removing the stage also removes its named secrets and data key. Recreating
the same stage starts a new vault. S3 binds the key to the stage generation
so even a delayed write from the old stage cannot populate the new one.

## Named secrets

Run `thermite secret set token --dir app --stage dev` with the value on
stdin. In `app/thermite.js`, `thermite.secret("token")` returns a handle
for the current stage only. A missing name never falls back to another
stage, another stack or an environment variable. With shared storage always supply
`--stage`; local projects default to `dev` for this command. Keep secrets
that already live in an external manager there and reference them via a
plugin read.

The local backend uses private files, not a cloud key service. The root
stack's `dev` stage retains `.thermite/key` and `.thermite/secrets.json`.
Other stack/stage vaults have separate directories under `.thermite/keys/`.
File permissions do not isolate users who can read the entire project
directory. Protect backups of `.thermite/` accordingly. Do not delete a
key as a way to rotate it. Losing the key loses access to sealed values.
