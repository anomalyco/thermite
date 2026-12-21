# thermite: the program reference

What an infrastructure program's author needs, and nothing else, and the doc an agent reads before it writes a
program: `thermite reference` prints it from the binary. It says what a program can call, the rules it runs under,
the forms each call and option takes, the commands that run it, and the errors it can get with their fixes. The whole
API, with the status of each part, the plan JSON and the plugin format, is [`design/v3/api.md`](design/v3/api.md),
and the reasons are in [`design/v3/design.md`](design/v3/design.md). Where this page and api.md differ, api.md is
right and this page gets fixed.

## A program

State uses the native backend in `thermite.lock`: local, S3 with KMS, or Cloudflare R2. See [backend setup](backends.md).

A stack is a directory with a `thermite.js`, or a `thermite.ts` whose types are erased before it runs and never
checked. The entry file’s named exports are the stack’s outputs. Older programs can return an object instead, but cannot combine both forms. The project is the nearest directory at or above it that holds `thermite.lock`, which only commands write.
A program is plain JavaScript that declares what should exist. Running it changes nothing, and it runs many times per
plan, so it gives the same result every time.

```js
// core/thermite.js, in a project whose plugins/aws folder is at the root
const aws = thermite.plugin("../plugins/aws", { account: "111111111111", region: "us-east-1" })   // an instance
const zones = aws.ec2.findAvailabilityZones({ state: "available" })   // a read: plain data, known at plan
const network = thermite.outputs("../network", { stage: thermite.stage })   // another stack's outputs: plain data

const bucket = aws.s3.Bucket("assets", { versioning: true })          // a resource: Type(id, props, options?)
const api = aws.lambda.Function("api", {
  code: thermite.asset("./api/dist"),                                  // a content-hashed file or folder
  subnetIds: network.privateSubnetIds,
  environment: { BUCKET: bucket.bucket },                              // pending on the first deploy: it flows
}, { retry: { attempts: 3 } })

export const bucketName = bucket.bucket
export const apiArn = api.arn
```

`thermite` is the only global: `plugin`, `stage`, `component`, `outputs`, `secret` and `asset`. There is
nothing else on it.

## The rules

1. **Nothing is awaited and nothing is caught.** Every call is synchronous. A resource call declares and returns a
   record at once. A failure happens at apply and is a typed error in apply's output, never an exception: no
   `await`, no promise, no `try` around a resource.
2. **Every instance is a `thermite.plugin(source, config?)` call.** No global but `thermite`, no default instance,
   no `.with()`. Another region or account is another call, and settings are shared with an object and a spread.
3. **A logical ID is an explicit string known at plan:** a literal, a constant, `thermite.stage`, an item of plain
   data or of a read. Never anything built from a resource output, pending or known (`E_ID_DERIVED`).
4. **A value that doesn't exist until apply flows through data and can't decide structure.** Deciding on one is a
   cut (section "Values that are known after apply").
5. **Secrets are handles.** No call returns a secret's value, and a program never needs one.
6. **The same result every time.** `Date.now()`, `new Date()`, `Math.random()` and `crypto` are
   `E_NONDETERMINISTIC`. A date the program writes, `new Date(2026, 0, 1)`, is no clock read, and is UTC.
7. **Relative paths.** A plugin source and an `import` are read from the directory of the file that names them. A
   `thermite.asset` path and a `thermite.outputs` path are read from the stack's directory, in every file.
8. **Names come from `thermite schema`, without the plugin's name.** A type it prints as `fake.lambda.Function` is
   `aws.lambda.Function(…)` on an instance `aws` of that plugin, and `github.github.App(…)` on one named
   `github`. The type names on this page are examples.

## Files and paths

Put an empty `.thermiteignore` file inside a directory to keep it separate from its parent project.
The parent lock skips that subtree, and commands inside it do not search above it for a lock.
`target` and `node_modules` have the same boundary. A nested project’s lock also stops the parent scan.

```text
shop/                    the project: the directory with thermite.lock
  thermite.lock          written by thermite lock; committed; never edited
  plugins/aws/           a plugin folder of the project
  shared/plugins.js      a file the stacks import
  network/thermite.js    a stack
  app/thermite.js        another stack
```

| Path | Read from | In `app/thermite.js` |
|---|---|---|
| A local plugin source | The directory of the file that names it | `thermite.plugin("../plugins/aws", …)`; in `shared/plugins.js` also `"../plugins/aws"` |
| `import` | The importing file's directory | `import { aws } from "../shared/plugins.js"` |
| `thermite.asset(path)` | The stack's directory, also in an imported file | `thermite.asset("./dist")` is `app/dist` |
| `thermite.outputs(path, …)` | The stack's directory | `thermite.outputs("../network", …)` is the stack in `network/` |

A program is `.js` (or `.ts`) files that import each other with relative `import` and `export`. There are no
packages and no Node built-ins: code from outside the project comes as a plugin.

## `thermite.*`

| Call | Returns | Notes |
|---|---|---|
| `thermite.plugin(source, config)` | An instance: its types and reads are `instance.service.Name` | `config` follows the plugin's config schema (`thermite schema <plugin>`). A field left `undefined` is left out. `account` may be left out: the first deploy of a stage pins the one the credentials reach |
| `thermite.plugin(source)` | An instance when the plugin has types and no required fields; otherwise components only | Same as `{}` for an instance. Config on a components-only plugin is `E_PLUGIN_NO_CONFIG` |
| `thermite.stage` | The stage's name, from `--stage`: a stage the stack has (`thermite stage new`) | The same in every pass. Map stages by name: `{ prod: "1111", staging: "3333" }[thermite.stage]` |
| `thermite.component(id, fn, options?)` | What `fn` returns | Keys declared in `fn` start with `id/`. `options`: `{ renamedFrom: "old-path" }` moves every key under the old path |
| `thermite.outputs(path, { stage })` | The other stack's outputs at its last apply: plain data, a handle for a secret output | `stage` is always written: `{ stage: thermite.stage }` for this stage, `{ stage: "prod" }` for another. `"."` is this stack, for another stage of it |
| `thermite.secret(name)` | Handle scoped to this stack and stage | `thermite secret set <name> --stage <stage>` reads from stdin |
| `thermite.asset(path)` | An asset, for a prop that takes files | Hashed at plan. `.hash` is plain data: `triggers: [thermite.asset("./migrations").hash]` |

```js
const aws = thermite.plugin("aws")
aws.s3.Bucket("photos", {})
```

The AWS plugin defaults to `us-east-1`. Pass `{ region: "eu-west-1" }` as the second argument to override it.

**A plugin source** is one of these, written as a string literal in the call, as a conditional between literals
(`thermite.stage === "prod" ? "github.com/anomalyco/thermite/plugins/aws@dev" : "../plugins/aws"`), or as a `const` at the top of the
same file bound to one of those, so that `thermite lock` finds it without running the program:

| Source | Is |
|---|---|
| `"aws"`, `"aws@dev"` | The `plugins/aws` folder in `anomalyco/thermite`, on its default branch or at the named ref |
| `"./plugins/x"`, `"../plugins/x"` | A plugin folder, from the directory of the file that names it. Always starts with `./` or `../` |
| `"thermite:command"`, `"thermite:http"`, `"thermite:build"`, `"thermite:random"`, `"thermite:file"` | A plugin the binary ships. No version |
| `"github.com/anomalyco/thermite/plugins/aws@dev"` | GitHub: `github.com/owner/repo/path@ref`. Omit the path for the repository root, the ref for its default branch. |
| `"https://host/plugin.tgz"` | An archive of a plugin's folder |

Run `thermite lock` after adding or changing a source, and after editing a local plugin's files: plan and apply load
plugins by the hash the lock pinned, and never fetch. Commit `thermite.lock`. A branch stays at its pinned commit
until `thermite lock --update`. One plugin has one version in a program, and many instances.

For large plugins, `thermite lock` validates the full package and pins a catalog index. Later commands load
individual types on demand. Run `thermite lock` once to index a project that already has an older lockfile.

## Resources

```js
const record = instance.service.Type(id, props, options)
```

- `props` follow the type's schema (`thermite schema <type> --json`): `{}` when there's nothing to set. An unknown
  prop, a missing required one or one of the wrong type stops the plan, with the nearest names.
- The key is the type, the component path and the ID: `fake.s3.Bucket:media/files`. The instance is no part of it,
  so the same type and ID under two instances is `E_DUPLICATE_KEY`: put the region or account in the ID.
- The record holds the type's outputs. An output is known when the resource is unchanged, when it echoes a prop or
  when the type says it stays the same across an update; otherwise it is pending. Reading a name the type doesn't
  have is `E_NO_SUCH_ATTR` at that line.
- Order and parallelism at apply come from the values that flow into props and plugin config, known or pending.
  `dependsOn` is for an order no value expresses.

**Options**, the third argument, in the only forms they take:

```js
aws.lambda.Function("api", { /* props */ }, {
  dependsOn: [migrate],                         // records this program's resource calls returned, or one record. Never a key
  protect: true,                                // a plan or a destroy that would delete or replace it fails (E_PROTECTED)
  retain: true,                                 // leaving the program, or a destroy, forgets it and leaves it in the cloud
  renamedFrom: "aws.lambda.Function:handler",   // its old key: the same resource, moved, with no plugin call
  adopt: "api-prod",                            // take over what exists, by physical ID; may be a value known after apply
  retry: { attempts: 5 },                       // tries, 1 to 50, of an error the type declares transient. 5 means the same
  timeouts: { create: "30m", delete: "10m" },   // the longest each of create, update, delete may take; one left out is the type's
})
```

- `protect` is thermite's own guard. A protection the resource has in the cloud (`deletionProtection`) is a prop,
  and the plugin refuses the delete itself. Taking `protect` off is a deploy of its own. It is checked before
  `retain`: a resource that is both is neither deleted nor forgotten while it is protected.
- `retain`: after the row is dropped thermite knows nothing of the resource. The plan's delete and a destroy's
  `left` name its physical ID, which an `adopt` takes it back by.
- `adopt` changes nothing in the cloud. The plan shows what differs from the declaration as an update in the same
  plan, and a replace prop that differs as a replace after the adoption. A prop the platform never gives back (a
  private key, a password: `writeOnly` in `thermite schema`) can't be compared: the adoption takes the program's value,
  and the plan names it under `uncompared`. A later change of it updates or replaces as usual (D46).
- `timeouts` is Terraform's `timeouts` block and Pulumi's `customTimeouts`: a duration is numbers with units, `h`,
  `m`, `s` or `ms` (`"1h30m"`). `thermite schema <type>` shows the type's own. Past it the call fails with
  `E_TIMEOUT`, and running the command again picks up what it started.
- There is no other option: `timeout`, `maxAttempts` or `dependencies` is `E_OPTION`.

## Reads

```js
const zone = cloudflare.zones.getZone({ name: "anoma.ly" })     // the thing; E_NOT_FOUND when there is none
const maybe = cloudflare.zones.findZone({ name: "anoma.ly" })   // the thing, or null
const all = aws.ec2.findAvailabilityZones({})                    // a find* of many: a list, maybe empty
```

- A read runs during plan, under the instance's credentials, and the plan pins its result: apply uses the pin. Its
  result is plain data, so a program may branch on it, loop over it and build IDs from it.
- A read whose arguments are pending can't run before apply: its result is pending.
- A read changes nothing. A handle can't be a read argument (`E_SECRET_LEAK`).
- A secret read's secret fields are handles: `aws.secrets.getSecret({ id }).fields.apiKey`. `get*` is
  `E_SECRET_MISSING` when there is none; never invent or paste a value. `find*` gives `null`, so `??` falls back:

```js
const stripe = thermite.stage === "prod"
  ? aws.secrets.getSecret({ id: "shop/prod/stripe" })                       // prod has its own, or the plan fails
  : aws.secrets.findSecret({ id: `shop/${thermite.stage}/stripe` }) ?? aws.secrets.getSecret({ id: "shop/dev/stripe" })
```

## Values that are known after apply

An output of a resource this deploy creates or replaces, and a read whose arguments are such outputs, are **pending**:
the plan shows them as known after apply. Another stack's outputs and a read with known arguments are never pending.

| The program does | What happens |
|---|---|
| Passes it as a prop or as plugin config, puts it in an array or an object, spreads it, returns it as an output | It flows. What takes it waits for its producer |
| A template, `+` with text, `JSON.stringify` | It flows: the text keeps its pending parts |
| A field with a literal name, a literal index or key into a list or map the type declares: `cert.validation[0].name` | It flows |
| `if`, `?:`, `&&`, `\|\|`, `??`, `?.`, a comparison, on it | A **boolean cut**, with a preview of each answer |
| `typeof` of it, or a comparison with `null` of a value its type says is never null | Answered from the type: no cut |
| A branch on text that has text around its pending part | No cut: such text is never empty |
| A loop over it, `.map()`, `.length`, a spread into an array, a computed key, a `switch`, a `Map` key | A **plain cut**, where it is done |
| Arithmetic, a string method, a built-in that computes from it | A **plain cut** at that line |
| An ID built from it | `E_ID_DERIVED` |

- **A cut ends the plan there.** Everything declared before it is planned. Nothing after it is, and the plan's
  `complete` is `false`. A `try` can't catch a cut.
- **A boolean cut's previews** are the rest of the program run with each answer assumed, at most four combinations.
  One question about one value is one assumption: `if (installation)`, a later `installation !== null` and
  `installation ? "yes" : "no"` all follow from whether the read found it, so they make two previews, not more. Two
  different values, or two different questions of one value (whether text is empty, and whether it is `"prod"`),
  are an assumption each. Past four combinations the cut is plain.
- **At apply,** what the approved plan showed is applied, the values land, and the program runs again. When what it
  does past the cut equals an approved preview exactly, the apply goes on. Otherwise it ends `incomplete` with the
  next plan in `next`: run `thermite apply` again. A plain cut always costs that second plan on a first deploy.
- **Fewer cuts:** branch on what is known at plan (`thermite.stage`, a constant, a read) rather than on a created
  value, and declare what depends on created values as late in the program as it can go.

## Secret handles

| A program may | A program may not |
|---|---|
| Keep it in a variable, an array or an object; pass it to a function; return it from a component | Compare it, index it, slice it, call a method of it, read a field of it: `E_SECRET_OP` |
| Pass it to a prop or a config field the schema marks secret | Branch or loop on it: `E_SECRET_BRANCH` |
| Put it in a template, `+` it with text, `JSON.stringify` it: the result is a handle | Put it in a prop that isn't secret, in an ID or in a read argument: `E_SECRET_LEAK` |
| Return it as a stack output: consumers get a handle | Write a literal where a handle belongs: `E_SECRET_LITERAL` |

The plan shows a handle as a reference with a fingerprint, never its value. A secret that changed shows as an update
of everything that takes it.

## Components

```js
// site.js
export function staticSite(id, { aws, domain }) {          // the ID first, one object of arguments second
  return thermite.component(id, () => {                     // keys inside are site/bucket, site/cdn
    const bucket = aws.s3.Bucket("bucket", {})
    const cdn = aws.cloudfront.Distribution("cdn", { aliases: [domain], origin: bucket.regionalDomainName })
    return { bucket: bucket.name, host: cdn.domainName }   // plain data for the caller
  })
}
```

A component takes the instances it uses as arguments: there are no globals to reach for. A plugin's components are
called on the plugin: `thermite.plugin("github.com/org/site/plugin@v1").StaticSite("blog", { aws, domain })`, and they
load no plugin of their own. A plugin's component gets the instance it was called on as a third argument
(`export function StaticSite(id, args, site)`), so it can declare its own plugin's types, and `components.js` can import
the plugin's other files relative to itself (`import { x } from "./lib/x.js"`), never files outside the plugin's folder.

## Other stacks

`thermite.outputs("../core", { stage: thermite.stage })` reads what that stack exported at its last apply, from
state, at plan.

- The plan pins each output the program uses. One that changed before the apply makes the plan stale.
- `E_STACK_GONE`: that stack doesn't have the stage, or has nothing deployed in it; deploy it first. `E_OUTPUT_MISSING`: it returns no output
  of that name. `E_STACK_CYCLE`: two stacks read each other; move what they share into a third.
- A stack can't drop an output another one uses, or be destroyed while one does: `E_HAS_CONSUMERS`.
- Nothing else coordinates stacks: deploying them in order, and never two at once, is CI's job.

## Effects: commands, requests, builds

```js
const command = thermite.plugin("thermite:command", {})
const migrate = command.Command("migrate", {
  run: ["bunx", "prisma", "migrate", "deploy"], cwd: "./db",
  env: { DATABASE_URL: databaseUrl },                        // a handle is fine here
  triggers: [thermite.asset("./db/migrations").hash],        // runs again when the migrations change
})
```

- `command.Command` (`run`, `cwd`, `env`, `inherit`, `stdin`, `triggers`, `destroy`), `http.Request`
  (`url`, `method`, `headers`, `body` or `json`, `expect`, `timeoutMs`, `triggers`, `destroy`) and
  `build.Build` (`command`, `cwd`, `env`, `inherit`, `inputs`, `output`, `timeoutMs`; outputs `key`, `path`,
  `hash`) ship with the binary. `thermite schema command.Command` prints each one.
- An effect runs when it is created and when its props change, never in a plan and never on a deploy that changes
  nothing. A crash can interrupt one, and the next apply runs it again: an effect has to be safe to run twice.
- A child process gets `PATH`, the variables `inherit` names and what `env` declares. Nothing else.

## Commands

| Command | What it does |
|---|---|
| `thermite init [--ts]` | Makes a project, or a stack in one, with a program that runs and its stage `dev` |
| `thermite lock` | Pins every plugin source of every program file. The only command that fetches |
| `thermite stage new <s>` | Makes a stage of the stack. Every command below takes a stage the stack has; `stage ls` lists them |
| `thermite stage rm <s> [--force]` | Removes a stage and thermite's records of it. One that still holds resources is `E_STAGE_NOT_EMPTY`; `--force` forgets them, deletes nothing in the cloud, and lists them under `left` |
| `thermite plan --stage <s> --json` | The plan. Changes nothing, and reads only what the program reads |
| `thermite apply --stage <s> --json [--plan <id>]` | Applies a plan: the one `--plan` names, or one made on the spot. Safe to run again |
| `thermite destroy --stage <s> --json` | Deletes what the stage's state holds, from state alone. The stage stays, empty |
| `thermite refresh --stage <s> [--check] [--write]` | Reads every resource and reports drift. `--write` records it in state, and only there |
| `thermite status --stage <s> --json` | The stack's state, its outputs and the commands that are legal next |
| `thermite schema [<plugin or type>] --json` | The pinned plugins and their names; with a name, its schema |
| `thermite reference` | This page |

**After a crash or a failure, run the same command again.** A create that was in flight is found again by its
name, or by the nonce its plugin sent as a client token (D45), and never made twice, and an effect that was in flight
runs again. The program does nothing for it: no
`adopt`, no `try`, no flag.

Every command takes `--json` and `--dir <stack>`, and runs in a stack's directory by default. Exit codes: 0 done or
converged, 1 failed, 2 a usage error (and drift, for `refresh --check`), 3 incomplete: run `thermite apply` again.
At a terminal, `apply` and `destroy` show what they will do and ask first; with `--json`, `--yes`, no terminal or
in CI nothing asks, and they just run.

**The loop.** Edit, run `thermite plan --json`, read `diagnostics` first (each is `{ code, at, message, fix }`:
apply the `fix`), then `complete`, `changes` and `cuts`. Apply, and read `outcome`: `converged`, `incomplete`
with the next plan in `next`, or `failed` with each failure's typed `tag` or `code` and the keys `blocked` by it.

## Errors

Every error is `{ code, at, message, fix }`, located at the program's file and line, and there are no warnings. These
are the ones a program's author meets.

| Code | When | Fix |
|---|---|---|
| `E_SYNTAX`, `E_PROGRAM` | The file doesn't parse; JavaScript's own error | Fix the line |
| `E_NONDETERMINISTIC` | A clock read or a random number | Take times and random values from a resource or a read |
| `E_IMPORT` | An import that isn't a relative file of the project | Import by relative path; a package is a plugin |
| `E_PLUGIN_SOURCE` | A source that isn't a literal or a constant bound to one, or an invalid path | Write the path the fix names |
| `E_PLUGIN_LOAD` | A local source that names no plugin folder from its file's directory | Write the path the fix names |
| `E_PROVIDER_UNLOCKED` | A source with no pin | `thermite lock` |
| `E_PROVIDER_VERSION_CONFLICT` | Two versions of one plugin | Name one version everywhere |
| `E_PROVIDER_CONFIG` | An unknown, missing or mistyped config field | One of the names listed |
| `E_PLUGIN_NO_CONFIG`, `E_PLUGIN_NEEDS_CONFIG` | Config on a components-only plugin; a type of a plugin loaded without required config | Drop the config; add one |
| `E_UNKNOWN_TYPE` | A name the plugin doesn't have, often one without its service | The call the fix names: `instance.<service>.<Type>(…)` |
| `E_UNKNOWN_PROP`, `E_MISSING_PROP`, `E_PROP_TYPE` | Props that don't fit the schema | The names and types listed |
| `E_NO_SUCH_ATTR` | An output or a field the type doesn't have | One of the names listed |
| `E_ID_DERIVED` | An ID built from a resource output | Key by an index or a value known at plan |
| `E_DUPLICATE_KEY` | One type and ID declared twice | Change one ID |
| `E_STAGE_UNKNOWN` | A `--stage` the stack doesn't have | The command in the fix: `thermite stage new <s>` |
| `E_STAGE_NOT_EMPTY` | `stage rm` of a stage that holds resources | `thermite destroy` first; `--force` only to forget them on purpose |
| `E_OPTION` | An option that doesn't exist or isn't in its form; `thermite.outputs` without a stage | The forms above |
| `E_PROTECTED` | A plan or a destroy would delete or replace a protected resource | Take `protect` off in a deploy of its own |
| `E_PLUGIN_REFUSED` | The plugin refuses the change | The plugin's own fix |
| `E_RECREATE_AMBIGUOUS` | A stateful resource disappears while an identical one appears under another key | `renamedFrom`, or deploy the delete and the create apart |
| `E_SECRET_OP`, `E_SECRET_BRANCH`, `E_SECRET_LEAK`, `E_SECRET_LITERAL` | A handle used as a value, or a literal for one | Pass the handle through unchanged |
| `E_SECRET_MISSING` | A secret that doesn't exist | Ask the user to create it. Never invent a value |
| `E_STACK_GONE`, `E_OUTPUT_MISSING`, `E_STACK_CYCLE`, `E_HAS_CONSUMERS` | Other stacks: section "Other stacks" | As listed there |
| `E_PENDING_MANGLED`, `E_OBJECT_AS_TEXT` | Text made from a placeholder; `[object Object]` in text | Keep the value whole; `JSON.stringify` the object |
| `E_ASSET_MISSING` | No such file under the stack's directory | Fix the path, from the stack's directory |
| `E_WRONG_ACCOUNT` | No credential on the machine reaches the instance's target | Ask the user to log in. Never change the declared account |
| `E_PLAN_STALE`, `E_SECRET_ROTATED` | At apply: the source, state, a pin or a secret moved since the plan | Plan again |
| `E_APPLY_IN_PROGRESS` | Another run holds the stack's lock | Wait, or `thermite abort` |
| `E_OWNED` (apply) | A create found a resource of that name this stack doesn't own | `adopt` it by the ID in the message, or change the ID |
| `E_RESOURCE_GONE` (apply) | An update found its resource gone | `thermite refresh --write`, then plan again |
| `E_TIMEOUT` (apply) | An operation ran past its timeout | Run the command again; to wait longer, raise `timeouts` as the fix says |

A failure of a resource at apply is a typed `tag` from the plugin's error set, with the plugin's message: the fix is
an edit and a new plan, or another apply when the failure is transient.
