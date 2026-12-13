# State backends

Thermite ships two native backends. `local` keeps a project's state on one
machine. `s3` shares it between checkouts. Neither is an infrastructure
plugin: the backend has to work before the program and its plugins load.

## Set up a shared project

Use an existing S3 bucket with versioning enabled and an existing symmetric
AWS KMS key in the same region. On a new project, before deploying anything:

```sh
thermite init
thermite backend set 's3://team-state/platform?region=us-east-1&kms=alias/thermite'
thermite stage new dev
thermite plan --stage dev
```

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

Both backends store pending operations before dispatch and record results
before dependent changes run. They can save independent operations together.
A crash can still leave an operation whose cloud outcome needs to be
observed. Run the command again to recover.

Small local stages stay in a single JSON file. Larger stages and S3 use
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

Each **project + stack path + stage** has its own data key. The key used by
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
Plan for `kms:GenerateDataKey` and `kms:Decrypt` permissions and S3 list,
read, write and delete access. Consumer discovery reads the project's other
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
stage, another stack or an environment variable. With S3 always supply
`--stage`; local projects default to `dev` for this command. Keep secrets
that already live in an external manager there and reference them via a
plugin read.

The local backend uses private files, not a cloud key service. The root
stack's `dev` stage retains `.thermite/key` and `.thermite/secrets.json`.
Other stack/stage vaults have separate directories under `.thermite/keys/`.
File permissions do not isolate users who can read the entire project
directory. Protect backups of `.thermite/` accordingly. Do not delete a
key as a way to rotate it. Losing the key loses access to sealed values.
