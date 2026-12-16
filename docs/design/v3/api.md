# thermite: API reference (v3)

Dec 6, 2026. This is the reference an agent writes thermite programs against. The model and the reasons are in [`design.md`](design.md). Nothing here is released. The host is Blood (D48); programs and plugins run as JavaScript on psychoscript. [`executable-model.md`](executable-model.md) records the original implementation.

## How to read this

- **Decided** means a decision fixes it. Decisions are cited like this: (D14). A decision without a number is cited by name: the entry-file decision, the account-pin decision, the standard-library decision. All of them are listed in `design.md`, Appendix A.
- **Proposed** means it comes from the review synthesis or the provider-config design, or was written here to make a decision concrete. It fits the decisions and hasn't been confirmed. Error codes, JSON field names, flags and file names are proposed unless a decision names them. The provider-config round's documents aren't in this repo (`design.md`, Appendix A).
- **Open** means no decision covers it. Open items are numbered O1–O42 in `design.md`, section 16.
- Type names in examples (`aws.s3.Bucket`, `command.Command`) and their props are illustrative. Plugin catalogs own the real ones.

## Contents

0. The surface on one page
1. Program files
2. `thermite.*`
3. Using plugins: instances, resources, options, reads, secrets, effects, rollouts
4. Components
5. The CLI
6. The plan JSON
7. Apply output
8. The error catalog
9. The plugin package format, and the standard library a driver gets
10. Example programs

## 0. The surface on one page

```js
// Plugins are values, never globals. The source is a literal, or a constant at the top of the file bound to one,
// and thermite lock pins it.
const account = "111111111111"
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account, region: "us-west-2" })
const use1 = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account, region: "us-east-1" })   // another instance is another call

// Reads are get*/find*. Synchronous. They run during plan and the plan pins them.
const zones = aws.ec2.findAvailabilityZones({ state: "available" })
const core = thermite.outputs("../core", { stage: thermite.stage })  // another stack's outputs

// Resources are Type(id, props, options). Synchronous. They return a record of outputs.
const data = thermite.component("data", () => {                      // keys declared in here start with data/
  const db = aws.rds.Instance("main", {
    engine: "postgres",
    subnetIds: core.privateSubnetIds,
    availabilityZone: zones[0].name,
    masterUserPassword: aws.secretsmanager.getSecret({ id: "app/db" }).fields.password,   // a handle, never the value
  }, { protect: true })                                              // options: dependsOn, protect, retain, renamedFrom, adopt, retry, timeouts
  return { db }
})
use1.acm.Certificate("cdn", { domainName: "anoma.ly" })

// Entry exports are stack outputs. A value may be pending or a handle.
export const dbHost = data.db.endpoint
```

The whole `thermite` object: `plugin`, `stage`, `component`, `outputs`, `secret`, `asset`. There is nothing else.

Seven rules that differ from other tools:

1. **Nothing is awaited and nothing is caught.** Every call is synchronous. A resource call declares; it doesn't execute (D2, D5).
2. **Logical IDs are explicit, and they can't be built from resource outputs** (D16).
3. **There are no globals except `thermite`, no default plugin instance and no `.with()`** (D14, D22). Every instance comes from its own `thermite.plugin` call.
4. **A value that doesn't exist yet can flow through data. It can't decide structure.** If it does, the plan stops there and says so: a cut (D3, D17).
5. **Secrets are handles.** No call returns a secret's value (D11).
6. **Relative paths are read from two places** (D32). A local plugin source and an `import` are read from the
   directory of the file that names them: `thermite.plugin("../plugins/fake", …)` in `core/thermite.js` for the
   folder `plugins/fake` at the project's root, as an import of `../shared/x.js` would be written. A
   `thermite.asset` path and a `thermite.outputs` path are read from the stack's directory (section 1.1).
7. **Names come from `thermite schema`, called without the plugin's name.** A type that `thermite schema` prints as
   `fake.lambda.Function` is `aws.lambda.Function(…)` on an instance `aws` of that plugin: the service stays even
   when the variable is named after it (`github.github.App(…)`). The type names in this document are illustrative
   (section 3.1).

## 1. Program files

### 1.1 Layout

```text
shop/
  thermite.lock        generated and managed by commands; committed (section 5)
  thermite.js          the stack's entry file
  plugins.js           shared plugin instances, by convention
  site.js              any other file the entry imports
  plugins/stripe/      a local plugin (section 9)
```

| Rule | Status |
|---|---|
| A directory with a `thermite.js` is a stack | Decided (the entry-file decision) |
| `thermite.ts` is accepted as the entry file. thermite erases its types, and a stack with both entry files is `E_ENTRY_AMBIGUOUS` | Decided (the entry-file decision; D38, O2) |
| `thermite.lock` is the only other file thermite needs. There is no JSON config | Decided (D12, D15) |
| A project can hold several stacks, each in its own directory. One stack refers to another by path: `thermite.outputs("../core", …)` | Decided (D15) |
| `thermite.lock` sits at the project's root, and a command run in a stack's directory finds it by walking up. `thermite lock` scans every program file of the project, and no plugin folder's | Decided (D38, O1) |

A project with two stacks:

```text
shop/
  thermite.lock
  core/thermite.js
  app/thermite.js      reads thermite.outputs("../core", { stage })
```

**Decided** (D32, D38): the project is the directory that holds `thermite.lock`, and a stack is any directory under
it with an entry file. A command runs in a stack's directory, or names one with `--dir`. A relative path in a
program is read from one of two places, depending on what takes it:

| Path | Read from | In `app/thermite.js` of the layout above |
|---|---|---|
| A local plugin source | The directory of the file that names it, as Terraform reads a module's source | `thermite.plugin("../plugins/stripe", …)` is `shop/plugins/stripe/`. `"./plugins/stripe"` is `E_PLUGIN_LOAD`, with the fix |
| `import … from "./x.js"` | The importing file's directory | `import { site } from "../shared/site.js"` is `shop/shared/site.js` |
| `thermite.asset(path)` | The stack's directory, also in a file the entry imports | `thermite.asset("./dist")` is `shop/app/dist/` |
| `thermite.outputs(path, …)` | The stack's directory | `thermite.outputs("../core", …)` is the stack in `shop/core/` |

A plugin folder that two files name by two strings, `"../plugins/stripe"` in `app/thermite.js` and
`"./plugins/stripe"` in `plugins.js` at the root, is one pin: `thermite.lock` keys a local source by the folder's
path from the root, `./plugins/stripe`.

An empty `.thermiteignore` file in a directory stops project discovery above it. The parent lock scan skips that directory, `target`, `node_modules`, and subprojects with their own locks.

### 1.2 The entry file

- **It runs top to bottom, and it runs many times:** several passes per plan and more during apply (D1, D2). It must give the same result every time. **Proposed:** it runs in plan mode, where there is no clock and there are no random numbers, and local time is UTC (section 1.4).
- **Its only effects are calls on `thermite` and on plugin instances.** There is no network, file system, process, timer or package (psychoscript). The standard library is for plugin drivers only (section 9.8).
- **Entry exports are stack outputs.** Each exported name is an output key, including aliases and re-exports. Values may be plain data, pending values or secret handles. An entry file with no exports can still return an object for compatibility. Mixing exports with a top-level `return` is `E_OUTPUTS`. With neither, outputs are empty.
- **`thermite.ts` has its types erased, and nothing is compiled** (D38, O2). The entry file is `thermite.js` or `thermite.ts`, and a stack with both is `E_ENTRY_AMBIGUOUS`. A `.ts` file, the entry or one it imports, is parsed as TypeScript, and every annotation, interface, type alias, type argument, `as`, `satisfies`, `!`, `declare`, overload and type-only import becomes spaces: what runs has every line and column where the file has it, so a plan's `at` is the file's own line. Syntax that would need code to be made for it is `E_TYPESCRIPT`, at its line, with what to write instead: an enum, a namespace with values, a constructor parameter that is also a field, `import x = require()`, `export =`. The types are not checked: run `tsc --noEmit` for that, with `declare const thermite: any` for the one global. `thermite lock` reads `.ts` files for plugin sources, and `thermite init --ts` writes one. A plugin's files stay JavaScript.

### 1.3 Other files

- **Files import each other with relative `import` and `export`** (D14), read from the importing file's directory. thermite rewrites both before the VM sees a file, keeping every line (D38, O37).
- **There are no packages.** No npm, no Node built-ins. Reusable code from outside the repo is a plugin that exports components (section 4).
- **Larger programs create their plugin instances once in a shared file and import them** (D14). D14 called the file `providers.js`, and this doc writes `plugins.js`. The name is only a convention.

### 1.4 The language

Programs are modern strict-mode JavaScript as psychoscript implements it: `let`/`const`, destructuring, spread, arrow functions, classes, template literals, `Map`, `Set`, `JSON`, top-level `return`.

| Not available | Why |
|---|---|
| `fetch`, `fs`, `process`, `setTimeout`, `require` of packages | psychoscript has no ambient access. A plugin's driver gets a standard library (section 9.8), and a program doesn't |
| `eval`, `new Function()`, `Proxy`, `Reflect`, prototype mutation, `#private` members, `Symbol()` | psychoscript doesn't support them |
| TypeScript syntax in `.js` files | psychoscript runs plain JavaScript. A `.ts` file has its types erased first (section 1.2) |
| `Date.now()`, `new Date()`, `Math.random()`, `crypto` | `E_NONDETERMINISTIC` (D38, O27). They break "the same result every time". A call the source shows is reported with its line before the program runs. One it doesn't show, as in `const { random } = Math`, is refused where it is made, and the error has that line. A date the program gives is fine, and its local time is UTC: `new Date(2026, 0, 1)`, `new Date(0)`, `Date.parse("2026-01-01T12:00:00")` |

- **`await`:** nothing in the API returns a promise (D2). An `await` in front of a call does nothing.
- **`try`/`catch`:** it can't catch a resource failure, because a declaration doesn't execute (D5). It works as plain JS around the program's own code.
- **`console.log`:** available for debugging. **Proposed:** a handle prints as its ID, such as `[secret read:…]`, never as its value.

### 1.5 The kinds of value

| Kind | Where it comes from | What a program may do with it |
|---|---|---|
| Plain data | literals, reads, outputs of resources this deploy doesn't change, another stack's outputs | Anything, with one exception: a resource output can't be used to build a logical ID, even when it's known (D16) |
| Pending value | outputs of resources this deploy creates or replaces, reads whose arguments are pending | Data positions only (below). Forcing it is a cut |
| Handle | secret reads, secret outputs, `thermite.secret`, another stack's secret outputs | Pass it, interpolate it, return it (section 3.6). Anything else is an `E_SECRET_*` error |
| Asset | `thermite.asset` | Pass it to a prop that takes files |
| Plugin instance | `thermite.plugin` | Call its types and reads. Pass it to components. Export it |

A pending value in a **data position** flows through, and the plan shows it as known after apply:

- a template literal or `+`;
- property access with a literal key (`vpc.id`, `cert.validation.name`), and a literal index or key into a list or map (`domain.verification[0]`);
- an element of an array or a field of an object;
- a resource prop or a plugin config field;
- a stack output.

A pending value at a **force site** is a cut (`design.md`, section 1.5):

- `if`, `?:`, `&&`, `||`, `??` on it: a boolean cut, with previews for up to 4 combinations and a plain cut past that (D3);
- a loop test, `switch`, `for..of`, `.map()`, `.forEach()`, spread, `.length`, a computed key: a plain cut.

**One question about one value is one assumption** (D34). Sites that ask the same thing of the same pending value share the assumption the first one took, and a question an earlier answer settles is answered without one: a truthy value is there, a value that isn't there is falsy and `null` (never `undefined`), and a record, a list or a map is truthy exactly when it is there. So `if (installation) { … }`, a later `installation !== null && installation !== undefined` and `installation ? "yes" : "no"` make two previews, and in each the comparisons used as data are plain answers. Two pending values, or two questions of one value that differ (whether text is empty and whether it is `"prod"`), are an assumption each, and their combinations count toward the four.

Using one in a logical ID is an error (D16). The matrix of operations is the engine's (D38, O28). Whatever the VM has no rule for is a cut, never a wrong value. Tracking pending values is what the VM's labels are for (D31): `executable-model.md`, section 3.2, records the original matrix. The cases in `scenarios/00-model/2-pending-values` exercise it.

A plain cut costs one extra stage on the first deploy: the first apply creates what the plan showed, and the rest is a second plan. A type can't declare at plan how long a pending list will be or which keys a pending map will have. v1 has no plan-time output shapes (D30).

### 1.6 `thermite.lock`

`thermite.lock` holds the project-level values. It's committed, managed only by commands and never edited by hand (D15). An agent reads it and never writes it.

| Value | Written by |
|---|---|
| The project ID, generated. It's the project's real identity | The first `thermite lock` |
| The project name, used for display and as the prefix of physical names | The first `thermite lock`, from the directory. Then `thermite rename` |
| The plugin pins: for each literal source, the content hash and, when applicable, the version, commit and catalog digest | `thermite lock` |
| The thermite version the project requires | `thermite lock`: the version of the binary that ran it (D38, O18) |
| The backend URL, local by default | `thermite backend set` |

A pin may include `catalog`, the digest of a local index built by `thermite lock`.
For large plugins the CLI uses this index to read and verify individual type definitions on demand.
The package still downloads as a whole. A prior lock without this field still works; run `thermite lock`
again to enable indexed loading. Only the lockfile goes in version control.

The format is the engine's (D38, O18):

```jsonc
{ "id": "prj_8f3k2m",
  "name": "shop",
  "thermite": "0.1.0",
  "backend": "local",
  "plugins": {
    "github.com/anomalyco/thermite/plugins/aws@dev": { "name": "aws", "commit": "23dcfa6…", "hash": "sha256:51ab…" },
    "./plugins/stripe":     { "name": "stripe", "hash": "sha256:0c9e…" },
    "github.com/anomalyco/thermite-web/site@v3": { "name": "web", "hash": "sha256:be41…", "commit": "9f2c1e7" }
  } }
```

## 2. `thermite.*`

`thermite` is the only global (D14).

### 2.1 `thermite.plugin(source, config?)`

Loads a plugin and returns an immutable value.

| | |
|---|---|
| Status | Decided (D14, D21). It was `thermite.provider` before D21 |
| `source` | Found without running the program, because `thermite lock` reads it (D14, D33): a string literal in the call, a conditional on `thermite.stage` between literals, or a `const` at the top of the same file bound to one of those. One of `thermite:<name>@<version>` (the registry), a local path, `github.com/org/repo/subdir@ref`, or a URL. A local path is read from the directory of the file that names it and starts with `./` or `../` (D32, section 1.1): the folder `plugins/stripe` at the root is `"./plugins/stripe"` in a file at the root and `"../plugins/stripe"` in `app/thermite.js`. A bare `name` or `name@ref` loads `plugins/name` from `anomalyco/thermite`, using the default branch if the ref is omitted |
| `config` | An object that follows the plugin's config schema (section 9.2). Optional when no fields are required. Not allowed for a plugin that only has components |
| Returns | With `config`: a configured instance (section 3.1). Without: equivalent to `{}` for plugins with types and no required fields; otherwise only components are usable |

Semantics:

1. **It's a synchronous host function.** It can be called anywhere, at any time, any number of times. There are no ordering rules beyond JavaScript's own.
2. **It never fetches.** The plugin is loaded by the hash pinned in `thermite.lock`. Only `thermite lock` fetches.
3. **One version per plugin name per program.** Many instances of one plugin, with different config, are fine.
4. **Another instance is another call** (D22). There is no `.with()`. For another region, account or role, call `thermite.plugin` again with the same source and a different config, and share settings with plain JS: an object plus spread (section 3.1).
5. **A config field may hold** a plain value; a handle, in a field the schema marks secret; or a pending value, which makes the instance pending (section 3.1). `undefined` means the field is omitted.
6. **`account` may be omitted** for a plugin whose target can be read from credentials. The first deploy of a stage pins it from the credentials in use (D12), and the plan shows the pin at the top (the account-pin decision).
7. **Proposed:** creating an instance contacts nothing. Its credentials are resolved the first time it's used.

```js
const aws = thermite.plugin("aws")
const stripe = thermite.plugin(
  thermite.stage === "prod" ? "github.com/org/stripe@v1" : "./plugins/stripe",   // a stage conditional between literals
  { mode: thermite.stage === "prod" ? "live" : "test", apiKey: stripeKey },
)
const web = thermite.plugin("github.com/anomalyco/thermite-web/site@v3")            // components only: no config
```

| Error | Status | When |
|---|---|---|
| `E_PROVIDER_UNLOCKED` | Decided | The source has no pin in `thermite.lock`. Fix: run `thermite lock` |
| `E_PROVIDER_VERSION_CONFLICT` | Decided | The program loads two versions of one plugin name |
| `E_PLUGIN_SOURCE` | Decided (D14, D33, D38) | The source isn't a literal, a conditional between literals or a constant bound to one, or is none of the forms, such as a local path missing `./` |
| `E_PLUGIN_LOAD` | Decided (D32, D38) | A local source names no plugin folder from its file's directory. The fix is the path that does |
| `E_PLUGIN_NO_CONFIG` | Decided (D21, D38) | `config` was passed to a components-only plugin |
| code open (O9) | Rule decided (D14) | The pinned plugin is older than the one state was written with. Downgrades are refused. The engine doesn't check it yet |
| `E_PROVIDER_CONFIG` | Proposed | An unknown config field (the nearest names are listed), a wrong type, or a machine-class field set in code |
| `E_SECRET_LITERAL` | Proposed | A literal in a config field that's marked secret |

To use one plugin's source in several places, bind it once at the top of the file, `const source = "./plugins/aws"`, and pass `source` (D33). A `let`, a name the file binds twice, an imported constant and a value computed at run time are `E_PLUGIN_SOURCE`: the lock can't read them. Making the instances in one file and importing them works too (section 10.3), and so does a helper function with the literal in its call.

A type or a read of a plugin loaded without required config is `E_PLUGIN_NEEDS_CONFIG` (D38). The shipped plugins are `thermite:command`, `thermite:http`, `thermite:build`, `thermite:random` and `thermite:file`, with no version: the pin records the binary's (D38, O6, `plugins/README.md`). A GitHub ref can be a tag, branch or commit: `github.com/anomalyco/thermite/plugins/aws@dev` pins the current commit of the `dev` branch (D38, O9). The `E_PROVIDER_*` codes keep the names D14 gave them (D38, O10).

### 2.2 `thermite.stage`

The stage name, as a string.

| | |
|---|---|
| Status | Decided (D14). It's a plain global, not a callback argument |
| Value | A string such as `"prod"`, `"dev"` or `"pr-482"`. It's known before the program runs and is the same on every pass |
| Set by | The command line: `--stage <name>`, which has no default (D38, O3). The stage has to exist, as a Terraform workspace or a Pulumi stack does: `thermite stage new <name>` makes it, and `thermite init` makes `dev` (D41). Any other name is `E_STAGE_UNKNOWN`, whose fix is the command that makes it. A new stage's first plan shows the target it pins |

Use it for anything that differs by stage: names, sizes, accounts, plugin sources. All plain config is constants in code (D12, D20).

A stage is any name `thermite stage new` was given, so a conditional with an `else` decides where the ones a map doesn't name go. Map the stages that matter by name:

```js
const account = { prod: "111111111111", staging: "333333333333" }[thermite.stage]   // undefined elsewhere: pinned on the first deploy
```

### 2.3 `thermite.component(id, fn)`

Runs `fn` with `id` added to the component path, and returns what `fn` returns.

| | |
|---|---|
| Status | Decided (D21) |
| `id` | A string known at plan. It can't derive from a resource output, like any logical ID (D16) |
| `fn` | A function of no arguments. It's called once, synchronously, during the call. It isn't kept, so it doesn't break the rule against closures in the API (D6) |
| Returns | Whatever `fn` returns |

Semantics:

1. **Namespacing.** A resource declared inside `fn` has the component path in its key: `aws.s3.Bucket:marketing/bucket`. Components nest, and the path is joined with `/`.
2. **Plan grouping.** The plan groups changes by component path.
3. **Group renames.** A component is the unit for renaming or moving a group of resources: a third argument, `thermite.component(id, fn, { renamedFrom: "old/path" })`, moves every key under the old path (D35).
4. **Nothing else changes.** `fn` is plain JS and closes over whatever is in scope. In v1 a component isn't a boundary for cuts (D17).

```js
const net = thermite.component("net", () => {
  const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })        // aws.ec2.Vpc:net/main
  return { vpcId: vpc.id }
})
```

Section 4 has the conventions for reusable components.

### 2.4 `thermite.outputs(path, { stage })`

Returns another stack's outputs.

| | |
|---|---|
| Status | Decided (D15, D18). It replaced `stackRef` |
| `path` | The path to the other stack's directory, such as `"../core"`, read from the stack's directory (D32, section 1.1). A string literal or a constant at the top of the file bound to one, as a plugin source is (D33): the check for cycles reads it without running anything. `"."` is this stack, for reading another stage of it |
| `stage` | Always written (D36): `{ stage: thermite.stage }` for the stage being planned, or a stage's name such as `{ stage: "prod" }`, as Pulumi names a stack in full and Terraform's remote state names its workspace. Left out, it is `E_OPTION` |
| Returns | A plain object: what that stack's entry file exported at its last apply. A secret output is a handle |

Semantics:

1. **It reads state, synchronously.** Every stack and stage of a project is in one store (D8). The values are known at plan.
2. **Pins are per output** (D18). The plan pins each output the program used. A change to an output it didn't use doesn't make its plan stale.
3. **The producer is protected while it has consumers.** Its plan fails with `E_HAS_CONSUMERS` if it removes an output a consumer uses, and so does destroying it (D18). The consumer records it needs are a file beside the producer's state (D38, O30).
4. **Outputs carry data, never credentials.** To work in the producer's account, create an instance for it.
5. **Nothing else coordinates stacks** (D25). A producer's plan doesn't name the consumers a change affects. A consumer sees a changed output as ordinary changes at its own next plan, and an output that isn't there as `E_OUTPUT_MISSING`. Ordering stacks and keeping two of them from deploying at once is CI's job.

| Error | Status | When |
|---|---|---|
| `E_STACK_CYCLE` | Decided | Two stacks reference each other |
| `E_HAS_CONSUMERS` | Decided | Raised for the producer: it removes an output in use, or is destroyed while consumers exist |
| `E_PLAN_STALE` | Decided | At apply: an output the plan pinned has changed |
| `E_OUTPUT_MISSING` | Decided (D25) | The program reads an output the other stack doesn't have: it was removed or renamed, or never existed |
| `E_STACK_GONE` | Decided (D36) | The stack and stage have no state: never deployed, or destroyed |
| `E_OPTION` | Decided (D36) | `stage` is left out, or isn't a stage's name |

### 2.5 `thermite.secret(name)`

Returns a handle to a named secret of the current stack and stage.

| | |
|---|---|
| Status | Decided (D49): encrypted by the native backend, scoped to project, stack and stage |
| `name` | A string |
| Returns | A handle (section 3.6). Never the value |

Secrets already held by another service can be referenced by plugin reads such as `aws.secretsmanager.getSecret` (section 3.5).

A missing name is `E_SECRET_MISSING`. No environment or cross-stage fallback. See [backend setup](../../backends.md).

### 2.6 `thermite.asset(path)`

A content-hashed file or directory.

| | |
|---|---|
| Status | Decided as a member of `thermite` (D14). Its semantics carry over from v2 |
| `path` | A file or a directory, read from the stack's directory, also in a file the entry imports (D32, section 1.1). A path that isn't there is `E_ASSET_MISSING` |
| Returns | An asset value for props that take files, such as a function's code: pass the value itself, `code: thermite.asset("./src")`. **Proposed:** it has a `hash` field, the content hash, which is plain data: `triggers: [thermite.asset("./migrations").hash]` |

- The host hashes the content during plan, so a changed file shows as an update. Nothing is uploaded until apply.
- An asset is read at plan. For files that a build produces, use the build resource's output, because builds run in apply (section 3.7).

### 2.7 What isn't in `thermite`

Older docs and v2 have names that don't exist in v3.

| Not in v3 | Use instead |
|---|---|
| `thermite.provider(…)`, `thermite.providers({…})`, `import "aws"`, plugin globals | `thermite.plugin(source, config)` (D14, D21) |
| `instance.with({…})`, `provider.for(…)`, a per-resource `host:` or provider option | Another `thermite.plugin(source, config)` call, with shared settings spread in (D22) |
| `thermite.config(key)`, `thermite.config({…})`, the `thermite.json` file, `--config` | Constants in code, and `thermite.stage` (D12, D20) |
| `thermite.app({…})` | Nothing. Project values are in `thermite.lock` (D15) |
| `thermite.stackRef(stack, { stage })` | `thermite.outputs(path, { stage })` (D15) |
| `thermite.approve(…)`, `thermite.prompt(…)` | Nothing. There are no approvals in code |
| `thermite.Action(…)`, `thermite.http.*`, `thermite.build(…)` | Resource types of the `command`, `http` and `build` plugins (D6) |
| `thermite.Resource.define(…)` | A plugin folder in the repo (D6) |
| `thermite.cidr(…)`, `thermite.json(…)` | Plain JS |
| `thermite.when/either/some` | Plain `if` |
| `await` on reads | Nothing. Reads are synchronous (D2) |

## 3. Using plugins

### 3.1 Instances

A configured instance is what `thermite.plugin(source, config)` returns.

| Member | Status | Meaning |
|---|---|---|
| `instance.service.Type(id, props, options?)` | Decided | Declares a resource (3.2) |
| `instance.service.getThing(args)`, `findThing(args)` | Decided | A read (3.4) |
| `instance.target` | Proposed | A frozen object of the instance's target fields: `aws.target.account` |

**Names.** `thermite schema` prints each type and read by its full name: the plugin's name, then the service when the plugin has services, then the type: `fake.lambda.Function`, `fake.secrets.getSecret`. On an instance, leave the plugin's name out and keep the rest, whatever the variable is called: `const aws = thermite.plugin("./plugins/fake", …)` declares `aws.lambda.Function(…)` and reads `aws.secrets.getSecret({ … })`, and an instance named `github` of the same plugin declares `github.github.App(…)`, not `github.App(…)`. The names in this document's examples, such as `aws.secretsmanager.getSecret`, are illustrative: a plugin's real names are the ones `thermite schema` prints. A name the plugin doesn't have is `E_UNKNOWN_TYPE`, with the nearest names.

There is no `instance.with()` (D22).

**More than one instance**

Another region, account or role is another instance, and another instance is another `thermite.plugin(source, config)` call (D22). Settings that instances share are plain JS: an object plus spread.

```js
const base = { account: "111111111111", role: "arn:aws:iam::111111111111:role/deploy" }
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { ...base, region: "us-east-2" })
const use1 = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { ...base, region: "us-east-1" })
const shared = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", {
  account: "999999999999",
  role: "arn:aws:iam::999999999999:role/thermite-deploy",
  region: "us-east-2",
})
```

- Nothing is inherited. Each instance has exactly the fields its call gave it.
- The source is found without running the program (section 2.1), and every call for one plugin names the same version. To write it once, bind it at the top of the file, `const source = "./plugins/aws"`, and call `thermite.plugin(source, …)` (D33), or put the call in a function, as below.
- Because the call is an ordinary function call, a helper around it is plain JS too: `const awsIn = (region) => thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { ...base, region })`.

**Rules for instances**

1. An instance is an ordinary value. Assign it, export it, pass it to a component.
2. Each call runs under exactly one instance. Wiring across accounts and regions is data passed between calls under different instances.
3. The instance is not part of a resource's key (3.2).
4. Every resource declared under an instance carries the instance's `ctx` in the plan and in state, such as `aws:111111111111/us-east-1` (D16, D18).
5. Two instances with the same fields are the same instance.

**Pending instances**

A config field may hold an output of a resource that this deploy creates (D14). The instance is then pending.

- Resources under it "land in the next stage": they are applied once the producer exists.
- The config is recorded in state, so destroy can rebuild the instance.
- **The next stage is a later round of the same apply, and a pending instance isn't a cut** (D38, O7). Everything declared under it is a create, shown with a `ctx` that is known after apply. A read under it returns a pending value.

### 3.2 Resources

```js
const record = instance.service.Type(id, props, options)
```

| | |
|---|---|
| Status | Decided |
| `id` | The logical ID. An explicit string, known at plan |
| `props` | An object that follows the type's schema. Pass `{}` when there's nothing to set |
| `options` | Optional. Section 3.3 |
| Returns | A record of the type's outputs |

Rules:

1. **Type names are PascalCase.** Reads are lowercase. Types usually sit under a service: `aws.s3.Bucket`.
2. **The call declares. It doesn't execute** (D5). It's synchronous and returns at once, on every pass.
3. **The key is component path + type + logical ID** (D16). Proposed written form: `aws.s3.Bucket:marketing/bucket`. Because the type is in the key, a subnet and its route table association can share an ID.
4. **An ID can't derive from a resource output,** whether the output is pending or known (D16). It can come from literals, constants, `thermite.stage`, loops over plain data, and reads.
5. **The instance isn't in the key.** The same type and ID under two instances is a duplicate. Put the region or the account in the ID.
6. **The record.** A field is a known value when the plan knows it: the resource is unchanged, so the value comes from state, or the output echoes a prop. Otherwise it's a pending value. An output of a resource that this deploy updates in place is pending too, unless the type says it's stable for that change (O24).
7. **Dependencies are recorded from the values that flow in:** into props, and into the config of the instance. Order and parallelism at apply come from them. Use `dependsOn` only for ordering that no value expresses.
8. **Props take** plain data, pending values, handles where the prop accepts secrets, and assets where the prop takes files.
9. **Every prop and every output is in the type's schema** (D30). An unknown prop, a missing required prop or a prop of the wrong type stops the plan, and reading an output the type doesn't have is `E_NO_SUCH_ATTR`. `thermite schema` prints a type's schema.
10. **A plugin can refuse a declaration** (D29). Its `plan()` returns an error for the resource, which the plan reports as `E_PLUGIN_REFUSED` with the plugin's message and fix.

| Error | Status | When |
|---|---|---|
| `E_ID_DERIVED` | Rule decided (D16), code proposed | The ID was built from a resource output |
| `E_DUPLICATE_KEY` | Proposed | The same type and ID is declared twice under one component path |
| `E_PLUGIN_NEEDS_CONFIG` | Decided (D21, D38) | A resource type or a read is used on a plugin that was loaded without required config |
| `E_UNKNOWN_TYPE`, `E_UNKNOWN_PROP`, `E_MISSING_PROP`, `E_PROP_TYPE` | Checks decided (D30), codes proposed | An unknown type or prop, a missing required prop, or a prop of the wrong type. The nearest names are listed |
| `E_NO_SUCH_ATTR` | Decided (D30) | The program reads an output the type doesn't have |
| `E_SECRET_LEAK` | Proposed (v2's name, with the provider-config design's scope) | A handle in a prop that doesn't accept secrets |
| `E_SECRET_LITERAL` | Proposed | A literal in a prop that requires a handle |
| `E_PLUGIN_REFUSED` | Decided (D29) | The plugin's `plan()` refused the change |
| `E_PROTECTED` | Rule decided (D27), code proposed | The plan would delete or replace a resource marked `protect` |

A failure at apply (the API refused, capacity ran out) is never an exception in the program. It's a typed error in the apply output (section 7).

### 3.3 Resource options

The third argument. `protect`, `retain`, `renamedFrom` and `adopt` are decided by name (D16). Retries are a resource option by D5. `dependsOn` and the name `retry` carry over from v2. `timeouts` is Terraform's `timeouts` block and Pulumi's `customTimeouts` (D40). The forms every option takes are decided (D35, D40).

| Option | Meaning | Status |
|---|---|---|
| `dependsOn` | Ordering that isn't a data edge. The resource is applied after the ones listed and destroyed before them. A resource record or an array of them | Decided (D35) |
| `protect` | A plan that would delete or replace the resource fails, and so does a destroy. Taking the flag off is a deploy of its own, as in Pulumi. It's stored in the row (D16). It is thermite's own guard and has nothing to do with a protection the resource has in the cloud: a prop such as `deletionProtection` is the plugin's, which refuses the delete itself (`E_PLUGIN_REFUSED`). Set `protect` only when the program's author asks thermite to guard the resource. It is checked before `retain`: a resource that is both is neither deleted nor forgotten while it is protected, as Pulumi checks `protect` before `retainOnDelete` (D39) | Decided (D16, D27). The code is proposed: `E_PROTECTED` |
| `retain` | When the resource leaves the program, or the stack is destroyed, its row is dropped and the physical resource is left alone, like Terraform's `removed` block and Pulumi's `retainOnDelete`. After that thermite knows nothing about the resource. The plan's delete and a destroy's `left` name its physical ID, and managing it again is an `adopt` by that ID (D37) | Decided (D16, D26) |
| `renamedFrom` | The resource used to have another key. The row moves to the new key. It's the same physical resource: no plugin call is made, outputs carry over, and the plan shows a rename instead of a delete and a create. This is aliases/moved (D16). The old key, as a string | Decided (D16, D18, D35) |
| `adopt` | Take over a resource that already exists instead of creating one. This is import (D16). **Proposed** (findings, M5): the adoption itself changes nothing. The row is written from a read of the live resource, and any difference from the declared props shows in the plan as an ordinary update, or as a replace when a prop that replaces differs: the plan shows `["adopt", "replace"]`, and the apply takes the resource over and then replaces it, as Terraform plans an import whose configuration forces a replacement. Such an adoption deletes what it takes over, so it is refused under `protect` (`E_PROTECTED`) and when the live resource has the prop the type's `delete.refuse` names on (`E_PLUGIN_REFUSED`). `plan()` is told the live resource as `prior`. **Proposed:** the ID can come from a read, so a loop over a read adopts many resources at once (a zone's records). What a pass adopts is read between passes, sixteen resources at a time, like the reads it asked for. A secret output of what is adopted is a handle in the program and ciphertext in the row, as for a resource thermite made | Decided (D16, D18, D35): the physical ID |
| `retry` | Tries of this resource's operations, for the errors its type declares transient: `{ attempts: n }` or `n`, 1 to 50 | Decided (D5, D35) |
| `timeouts` | How long each operation of the resource may take: `{ create, update, delete }`, each a duration such as `"30m"` or `"1h30m"`, as Terraform and Pulumi write one. One left out is the type's own (section 9.3), and with neither there is only the engine's limit of 2h on one call. A replace is a create and a delete, each bounded by its own. A call that runs past its timeout fails with `E_TIMEOUT` and keeps its intent, as a crash does, so running the command again picks up what it started. The row keeps the option, for a delete after the program drops the resource, and a change of it is planned as `$options.timeouts` with no plugin call | Decided (D40) |

v2 listed one `timeout`, and D35 left it out. Terraform and Pulumi both bound each operation on its own, with the provider's default under it, so `timeouts` does (D40).

The forms each option takes (D35):

```js
// Each line is the form one option takes. A resource passes the options it needs as its third argument.
aws.lambda.Function("api", { /* props */ }, {
  dependsOn: [migrate],                    // records of resources this program declares, or one record. Never a key string
  protect: true,                           // true or false
  retain: true,                            // true or false
  renamedFrom: "aws.lambda.Function:handler", // the old key, as a plan writes keys: the type, then the component path and the ID
  adopt: "api-prod",                       // the physical ID of the resource that already exists. It may be a value known after apply
  timeouts: { create: "30m", delete: "10m" }, // the longest each operation may take: create, update, delete. One left out is the type's
  retry: { attempts: 5 },                  // how many times an apply tries the resource when it fails with an error its type
})                                         // declares transient: 1 to 50, and 1 when it's left out. A bare number means the same
```

- **`retry` is the only retry setting.** It counts tries, not retries: `{ attempts: 5 }` is the first try and four more, with a growing pause between them. An error the type doesn't declare transient is never tried again.
- **`dependsOn` takes what the call returned**, never a key: it orders this resource after resources this program declares. A resource this program no longer declares can't be named. Data that flows into props orders apply by itself, so `dependsOn` is only for ordering no value expresses.
- **A component moves as a group:** `thermite.component("media", fn, { renamedFrom: "uploads" })` moves every key under the old component path to the new one, as `renamedFrom` does for one resource.
- Any other option, such as `timeout`, `maxAttempts` or `dependencies`, is `E_OPTION`, which lists the nearest options.

### 3.4 Reads

```js
const zones = aws.ec2.findAvailabilityZones({ state: "available" })   // a list, possibly empty
const zone = cloudflare.zones.getZone({ name: "anoma.ly" })           // a record; an error when there's none
const maybe = cloudflare.zones.findZone({ name: "anoma.ly" })         // a record, or null
```

| | |
|---|---|
| Status | Decided: reads are synchronous (D2) and named `get*` or `find*`. The missing-value rule is decided for secret reads (D14) and applied here to every read |
| Names | Lowercase, starting with `get` or `find` |
| `get*` | Returns the thing. When nothing matches it's an error |
| `find*` | Returns the thing, or `null` when nothing matches. A read of many returns a list |
| Returns | Plain data, or a pending value when the arguments are pending |

Rules:

1. **Reads are synchronous** (D2). No `await`, no promise.
2. **They run for real during plan,** under the instance's credentials, and the plan pins the result. Apply uses the pin.
3. **The result is plain data.** A program can branch on it, loop over it and build IDs from it. That is the difference from a resource output.
4. **A read whose arguments are pending can't run at plan.** Its result is a pending value, and forcing it is a cut.
5. **A read changes nothing.** Anything that writes is a resource type.
6. **Secret fields in a result are handles** (3.5).
7. **Proposed:** a handle can't be a read argument (`E_SECRET_LEAK`), because reads run before anyone has reviewed the plan.
8. **Proposed:** `null` means "it isn't there". A read that fails (denied, unreachable) is an error, never a `null`.

The engine fetches reads in internal passes, in parallel and batched (D2). A program never sees the passes. It sees data.

| Error | Status | When |
|---|---|---|
| `E_SECRET_MISSING` | Decided | A `get*` secret read found nothing. It lists what it tried |
| `E_NOT_FOUND` | Decided (D38, O11), by D14's rule for secret reads | Any other `get*` read found nothing |
| `E_WRONG_ACCOUNT` | Decided | No credential on this machine reaches the instance's target |
| `E_NO_CREDENTIALS`, `E_CREDENTIALS_REJECTED`, `E_CREDENTIALS_AMBIGUOUS`, `E_LOGIN_REQUIRED` | Proposed | The other ways resolving a credential fails (section 8) |

### 3.5 Secret reads

Secrets come from plugin reads (D12, D14). There is no secret-source concept: no chain and no mapping file.

```js
const record = aws.secretsmanager.getSecret({ id: "shop/prod/stripe" })   // E_SECRET_MISSING when it doesn't exist
record.fields.apiKey                                                     // a handle to one key of a JSON secret

// ?? works on a find*, because null is known at plan. Here prod must have its own secret, and other stages may use dev's.
const stripe = thermite.stage === "prod"
  ? aws.secretsmanager.getSecret({ id: "shop/prod/stripe" })
  : aws.secretsmanager.findSecret({ id: `shop/${thermite.stage}/stripe` })       // null when this stage has none
    ?? aws.secretsmanager.getSecret({ id: "shop/dev/stripe" })
```

- **`getSecret`** throws a structured `E_SECRET_MISSING` that lists what it tried (D14).
- **`findSecret`** returns `null` when the secret is missing. That's known at plan, so a `??` fallback works (D14).
- **The record's secret fields are handles.** Its other fields, such as a name or a version, are plain data.
- **`??` works on the record, not on a handle.** A handle is never `null`.
- **The plan pins the secret:** by version where the store has versions, otherwise by fingerprint (D11, D14). **Proposed:** plan reads a secret's value only when it has to, for a store without versions or when a version moved (O16).
- A fallback written once applies to every stage. Write it so prod can't fall through to another stage's secret.
- The record's shape (`.fields.apiKey`) and the read's name (`secretsmanager.getSecret`) are the aws plugin's, as the provider-config decision writes them. Another plugin's secret read has its own name and shape: `thermite schema` prints them, such as a read `fake.secrets.getSecret` whose result has `fields`.

**Proposed** (provider-config design, section 4.3): a read can be marked ephemeral, for a short-lived credential such as `aws.eks.getToken({ cluster }).token`. Its handle is accepted only in an access field of plugin config (`E_SECRET_EPHEMERAL` in a resource prop), and it's never pinned or stored.

### 3.6 Handles

A handle is the only form a secret takes in a program (D11). It comes from a secret read, a resource output the schema marks secret, another stack's secret output, or `thermite.secret`.

**Proposed** (provider-config design, section 2.2):

| A program may | Result |
|---|---|
| Keep it in a variable, an array or an object; pass it to a function; return it from a component | The same handle |
| Pass it to a resource prop or a config field that accepts secrets | The host renders the bytes inside that plugin call |
| Put it in a template literal, concatenate it with `+`, embed it with `JSON.stringify` | A new, derived handle. Secrecy is a VM label (D31) |
| Return it as a stack output | Stored encrypted. Consumers get a handle (D11) |

| A program may not | Error |
|---|---|
| Compare it, index it, slice it, encode it, read a property, call a string method | `E_SECRET_OP` |
| Branch or loop on it | `E_SECRET_BRANCH` |
| Put it in a prop that doesn't accept secrets, in a logical ID, or in a read argument | `E_SECRET_LEAK` |
| Write a literal where a handle is required | `E_SECRET_LITERAL` |

No API returns a secret's value. A plan shows a handle as a reference with a fingerprint (section 6.3).

### 3.7 Effects: `command`, `http`, `build`

| | |
|---|---|
| Status | Decided (D6): the three are plugins shipped with the binary, and their types are ordinary resource types. Decided (D28): an effect that a crash interrupted runs again. The capability manifests D6 gave them went with the no-sandbox decision |
| Decided (D38, O6, O33) | The plugins are `thermite:command`, `thermite:http` and `thermite:build`, and their types and props are below and in `plugins/README.md` |

```js
const command = thermite.plugin("thermite:command", {})
const build = thermite.plugin("thermite:build", {})
const http = thermite.plugin("thermite:http", {})

const migrate = command.Command("migrate", {
  run: ["bunx", "prisma", "migrate", "deploy"], cwd: "./db",
  env: { DATABASE_URL: db.url },
  triggers: [thermite.asset("./db/migrations").hash],
})
const web = build.Build("web", {
  cwd: "./web", command: ["bun", "run", "build"],
  inputs: ["src/**", "package.json"], env: { PUBLIC_API_URL: api.url }, output: "dist",
})
http.Request("warm", { method: "POST", url: `${api.url}/warm`, expect: { status: 200 } }, { dependsOn: [migrate] })
```

Decided rules:

1. **An effect is a keyed resource.** It's declared, planned and recorded like any other, and takes the same options.
2. **Nothing runs during plan.** Builds run in apply, never in plan, and no separate build step is required (D6).
3. **No closures.** An effect is described with data.
4. **A resource type needs config** (D21), so each plugin is loaded with a config object, empty when it has no fields.
5. **An interrupted effect runs again** (D28). A crash can leave an effect in flight, and nobody knows whether it ran. The next apply runs it again, as Terraform's provisioners and Pulumi's command provider do. So an effect must be safe to run twice. There is no resolve command.
6. **They are ordinary plugins:** psychoscript source over the standard library's `process.exec` and `fetch` (section 9.8). The engine has no special case for them.

**Proposed** (review synthesis, change 7; provider-config design, section 4.4):

- **The three are in the binary, with these types** (the engine in this repo, documented in `plugins/README.md`): `command.Command` (`run`, `cwd`, `env`, `inherit`, `stdin`, `triggers`, `destroy`), `http.Request` (`url`, `method`, `headers`, `body` or `json`, `expect`, `timeoutMs`, `triggers`, `destroy`) with the reads `http.get` and `http.find`, and `build.Build` (`command`, `cwd`, `env`, `inherit`, `inputs`, `output`, `timeoutMs`) with the outputs `key`, `path` and `hash`.
- An effect runs when it's created and again when its props change. A `triggers` prop exists to force that. A no-op deploy runs nothing.
- Effects get no engine retries unless `retry` asks for them.
- A child process gets `PATH`, the variables of the machine the resource names (`inherit: ["HOME"]`) and what the resource declares. Nothing else is inherited, so the machine's cloud credentials never are.
- A build has a cache key computed at plan from its inputs, command and environment. On a hit its outputs are known at plan. On a miss the plan shows the build, and its outputs are pending. In this repo's `build` plugin the key is an output that `plan()` computes, the inputs are assets (`thermite.asset`, hashed at plan), and the output's content hash is the output that is known after the build. A note beside the output lets a second build with the same key be skipped. A cache that several machines share is not built (O33).

### 3.8 Rollouts

| | |
|---|---|
| Status | Decided (D9, D24) |

- **The platform runs a rollout.** A Lambda alias's weights, an ECS or CodeDeploy deployment configuration and a Workers gradual deployment are resource props.
- **thermite never waits for a rollout to finish** (D24). The change is done when the platform has accepted it.
- **Ramping is another deploy** (D24): edit the weights, plan, apply. So is a manual promotion (D9). There is no engine-run ladder, bake or gate.
- **Serialization is CI's job** (D24). Nothing records that a rollout is in progress, and nothing refuses a deploy over one. A status check can be added later without changing the API.
- **There are no approvals in code.**
- A rollout that the platform rolls back after the apply leaves the live resource different from state. It shows up as drift at the next `thermite refresh` (section 5.10).

```js
aws.ecs.Service("api", {
  cluster: cluster.arn,
  taskDefinition: task.arn,
  deployment: { minimumHealthyPercent: 100, circuitBreaker: { enable: true, rollback: true } },   // the platform runs it
})
```

## 4. Components

A component is a function that declares resources, wrapped in `thermite.component(id, fn)` (D21, section 2.3).

Conventions for a reusable component:

1. **Take the ID first and one object of arguments second,** and wrap the whole body in `thermite.component(id, …)`.
2. **Take plugin instances as arguments** (D21). There are no globals, so a component acts only where its caller points it.
3. **Use short, fixed logical IDs inside** (`"bucket"`, `"cdn"`). The component path makes them unique.
4. **Return plain data:** the records or fields the caller needs.
5. **Don't depend on call order.** In v1 a cut inside a component ends the whole evaluation (D17).

```js
// queue.js
export function workerQueue(id, { aws, handler }) {
  return thermite.component(id, () => {
    const dead = aws.sqs.Queue("dead", {})
    const queue = aws.sqs.Queue("queue", { redrivePolicy: { deadLetterTargetArn: dead.arn, maxReceiveCount: 5 } })
    aws.lambda.EventSourceMapping("source", { eventSourceArn: queue.arn, functionName: handler.name })
    return { url: queue.url, arn: queue.arn }
  })
}
```

```js
import { workerQueue } from "./queue.js"
const emails = workerQueue("emails", { aws, handler: mailer })     // aws.sqs.Queue:emails/queue, aws.sqs.Queue:emails/dead
```

**Components from a plugin** (D21). A plugin can export components. A plugin that only has components is loaded without config, and passing config to it is an error.

```js
const web = thermite.plugin("github.com/anomalyco/thermite-web/site@v3")
const blog = web.StaticSite("blog", { aws, domain: "blog.anoma.ly" })
```

A component of a plugin is called on the plugin, as shown here, and loads no plugin itself: a `thermite.plugin` call in a plugin's components is `E_PLUGIN_SOURCE` (D38, O8). A component is renamed or moved with `thermite.component(id, fn, { renamedFrom })` (D35).

## 5. The CLI

| Command | Status |
|---|---|
| `thermite init` | Decided (D18, D38) |
| `thermite lock` | Decided (D14, D15) |
| `thermite plan` | Decided |
| `thermite apply` | Decided |
| `thermite destroy` | Decided |
| `thermite refresh` | Decided (D23) |
| `thermite status` | Decided (D38, O35) |
| `thermite rename <name>` | Decided (D15) |
| `thermite backend set <url>` | Decided (D15) |
| `thermite stage new <name>`, `thermite stage ls`, `thermite stage rm <name>` | Decided (D41, D44) |
| `thermite reference` | Decided (D43) |

### 5.1 Common rules

- **Every command takes `--json`** and then prints JSON only.
- **`--stage <name>`** selects the stage for `plan`, `apply`, `destroy`, `refresh`, `status` and `abort`. It has no default (D38, O3), and it is a stage the stack has (D41): any other is `E_STAGE_UNKNOWN`, whose fix is `thermite stage new <name>` with the command's `--dir` (section 5.12).
- **A command runs in a stack's directory**, or names one with `--dir`, and finds `thermite.lock` by walking up (D38, O1).
- **An apply and a destroy ask a person at a terminal** (D42), as `terraform apply` and `pulumi up` do. With stdin and stdout a terminal, without `--json` and outside CI (`CI` set), they show what they will do and go on only on `yes`. `--yes` (`-y`) doesn't ask. Nothing asks anywhere else, so agents and CI just run, and nothing else ever prompts: needing a human is an exit code and a field in the output.
- **Exit codes** (D38, O19): 0 done or converged, 1 failed, 2 a usage error, 3 incomplete: run the command again. `refresh --check` has its own (section 5.10).

### 5.2 `thermite init`

Sets a project up for local use (D18). The first `thermite lock` is what generates the project ID and takes the name from the directory (D15), and `init` adds a program that runs (D38, O4):

- In a directory that is no project it writes `thermite.js`, a program that runs as it is on plugins the binary ships, locks it, which makes `thermite.lock` with the project's ID and its name from the directory, and adds `.thermite/` to the directory's `.gitignore`: the state is local, and its folder holds the stack and stage keys.
- In a directory under a project it writes `thermite.js` only, and locks: the directory is a new stack of that project.
- Either way it makes the stack's stage `dev` (D41), as `pulumi new` makes a stack.
- It never overwrites a program: a directory with an entry file is `E_INIT_EXISTS`.
- `--json` prints `{ project, stack, backend, plugins, wrote, stages, next, reference }`: the files it wrote, the stage it made, the commands that are legal next, and where to read what a program can say: `thermite reference` (D43).

### 5.3 `thermite lock`

Pins every plugin the project uses. It's the only command that fetches plugin code.

1. Scans every file for `thermite.plugin("…")` literals. Both arms of a stage conditional count.
2. Resolves every source, for every stage. It runs no program.
3. Fetches each one and writes its pin to `thermite.lock`: the version, the content hash and the commit.
4. On its first run in a project, generates the project ID and takes the project name from the directory (D15).

Run it again when a source string changes. A local plugin is loaded by its pinned hash like any other, so run it after editing one too.

**Proposed** `--json` output: the plugins with their source, version, hash and commit, and which pins were added or removed.

**Proposed**, as the engine in this repo does it (`design.md`, section 5.3):

- A source that is fetched is a gzipped tar file over HTTPS: a `github.com/` repository at a ref, an archive at a URL, or a registry name, which is `plugins/<name>` of thermite's own repository at the tag `v<version>`.
- **A source that is fetched keeps its pin.** A lock pins what is new, hashes a folder of the project again, and leaves a pinned remote source as it is. When the pack store doesn't hold a pinned pack, the lock fetches it at the pinned commit and checks it against the pinned hash.
- **`thermite lock --update`** resolves every fetched source again: a branch or a tag that moved gets its new commit and hash, listed under `added`.

| Code | When | Fix |
|---|---|---|
| `E_PLUGIN_SOURCE` | The source is none of the forms, a registry name has no version, or a URL is plain HTTP to another machine | Write one of the forms |
| `E_LOCK_FETCH` | Nothing at the source (404), a refusal, a download that failed, or an archive without the folder | Check the repository, the ref and the path. `GITHUB_TOKEN` for a private repository |
| `E_LOCK_MISMATCH` | A pinned source gives other content than its pin | `thermite lock --update` if the change was meant |
| `E_PLUGIN_LOAD` | What was fetched, or the folder, is not a plugin | Name the plugin's folder |

### 5.4 `thermite plan`

Evaluates the program for a stage and prints the plan (section 6).

- It loads plugins by hash, runs reads for real, resolves targets and credentials, and compares the declarations with state.
- It changes nothing: no state write, no resource call, no build, no command (D6).
- It doesn't read the resources that state holds. Finding drift is `thermite refresh`'s job (D23).
- It checks every declaration against its type's schema (D30) and reports every plugin refusal in the same run (D29).
- A plan with diagnostics can't be applied.
- A plan with a cut has `"complete": false` and can be applied. Apply continues past the cut as section 6.5 describes.

### 5.5 `thermite apply`

Applies a plan. There is never an apply without a plan.

- With no plan given, it makes one first. At a terminal it shows that plan and asks before it applies it, and what it applies is that plan (D7, D42). `--yes` doesn't ask.
- It takes the stack's lock, which expires (D18), and runs the loop in `design.md`, section 3.2.
- It's safe to run again: after a crash, after a failure, and after an `incomplete` outcome (D18).
- Every change observes the live resource and then ensures it, so deploying a resource corrects its own drift (D23). A change that expects a resource that's gone fails with `E_RESOURCE_GONE`, and the fix is `thermite refresh`.
- An effect that a crash interrupted runs again (D28).
- Its output is in section 7.

**`--plan <id>`** applies exactly a plan made earlier, as `terraform apply` applies a saved plan without asking (D38, O19). Every plan is saved by its ID in `.thermite/plans/` (O29). Without `--plan` and with nobody to ask, apply plans and applies at once.

**Abort** is `thermite abort` (D18, D38, O26): it asks the run that holds the stack's lock to stop dispatching, and calls in flight finish. The lock is a lease its holder renews, 60 seconds by default, and a run takes over one that ran out.

### 5.6 `thermite destroy`

Deletes what a stage's state holds for the stack.

- It works from state alone. The program can be gone.
- It deletes in reverse dependency order. A `retain` row is dropped and its resource is left alone.
- Plugin code comes from the packs stored by hash with state (D14). Credentials are resolved again and verified against the target recorded in each row.
- It's planned first, like any change.
- The plan shows every row as a delete and a retained row as left alone, as Terraform and Pulumi do (D27).
- A row marked `protect` fails the plan before anything is deleted (D27).
- It fails with `E_HAS_CONSUMERS` while another stack uses this stack's outputs (D18).
- Its output lists what it left alone under `left`, each retained row's key, physical ID and `ctx`: what an `adopt` takes the resource back by, once thermite has forgotten it (D37).
- At a terminal it lists what it deletes and asks first, as `terraform destroy` does (D42). `--yes` doesn't ask.
- When it leaves nothing, the stage stays, empty, as a Terraform workspace and a Pulumi stack stay after a destroy (D41). The next apply needs no `stage new`, and the stage's serial goes on.

### 5.7 `thermite status`

For an agent arriving cold: one call gives the stack's state and the commands that are legal next.

The output (D38, O35):

```jsonc
{ "project": { "id": "prj_8f3k2m", "name": "shop" }, "stack": "app", "stage": "prod",
  "backend": "local", "serial": 42, "resources": 17,
  "lock": null,                                  // or { "holder": "…", "expires": "…" }
  "pending": [],                                 // keys whose rows carry a write-ahead intent
  "deferred": [],                                // { key, fields }: what the platform accepted and hasn't applied (D23)
  "outputs": { "url": "https://…" },             // what the stack returned at its last apply. A secret is a handle
  "lastRun": { "outcome": "incomplete", "next": "sha256:77e0…" },
  "next": ["thermite apply"] }                   // what is legal now
```

### 5.8 `thermite rename <name>`

Changes the project name in `thermite.lock` (D15). Existing resources aren't recreated, because their physical names are recorded per resource. The name is used for display and as the prefix of new physical names. A physical name is `<project>-<stage>-<component path>-<id>-<6 hex>`, cut to the type's limit (D38, O32).

### 5.9 `thermite backend set <url>`

Writes `local` (default) or a URL such as `s3://team-state/platform?region=us-east-1&kms=alias/thermite` to `thermite.lock`. This selects a native backend without migrating state. Unsupported configurations fail with `E_BACKEND`. See [backend setup](../../backends.md).

### 5.10 `thermite refresh`

Reads every resource in a stage's state and reports what differs from state. This is how drift is found (D23).

| | |
|---|---|
| Status | Decided (D23, D38) |

- **It reads each resource through its plugin's `read`,** under credentials resolved for the target the row records.
- **By default it reports and changes nothing:** each resource that differs, with the fields that differ, and each resource that's gone.
- **`--check` is for scheduled runs.** The report is the same, and the exit code says what was found.

| Exit code | Meaning |
|---|---|
| 0 | Clean: nothing differs |
| 1 | A read failed |
| 2 | Drift found |
| 3 | Not checked: a deploy was interrupted. Run it again first |

- **Writing is explicit.** With `--write`, refresh shows what it will record and then records it in state. It changes state only, never a resource.
- **The next plan does the rest.** It compares the program with the refreshed state, so drift shows as ordinary changes: an update that puts a declared value back, or a create for a resource that's gone.
- **Only fields the program declares are compared.** A field the program doesn't set isn't managed, and a change to it isn't drift.
- **A deferred change is recorded as one** (D23). **Proposed:** a value the platform accepted and hasn't applied yet sits on the row as deferred, and refresh lists it apart from drift.
- **Proposed: an output that changed is reported with whether a deploy puts it back.** A drift entry lists outputs under `"outputs"`, each with `"restore"`. With `--write`, an output the type marks `restore` keeps its value in the row and the live one is recorded beside it: the next plan shows an update whose diff is `$outputs.<name>`, from what is live to what the deploy makes it again. An output without the mark is recorded as it is live, and the report carries `E_DRIFT_UNMANAGED` for it under `"diagnostics"`: no prop decides it, so no plan will ever show it.

**Proposed** `--json` output:

```jsonc
{ "stack": "app", "stage": "prod", "serial": 44, "checked": 17,
  "drift": [
    { "key": "aws.ec2.SecurityGroup:web/app", "status": "changed",              // changed | gone
      "diff": { "ingress.0.cidr": { "state": "10.0.0.0/8", "live": "0.0.0.0/0" } } },
    { "key": "aws.sqs.Queue:jobs/dead", "status": "gone" },
    { "key": "cloudflare.kv.Namespace:cache", "status": "changed", "diff": {},        // only an output differs
      "outputs": { "title": { "state": "shop-prod-cache-1a2b3c", "live": "renamed", "restore": true } } } ],
  "failed": [],                                         // reads that failed, each with a typed error
  "deferred": [ { "key": "aws.rds.Instance:data/main", "fields": ["engineVersion"] } ],
  "wrote": false }                                      // true when --write recorded the result
```

### 5.11 Commands named elsewhere

These appear in the decisions or in older docs. They aren't in the v1 list above.

| Command | Where it comes from | Status |
|---|---|---|
| `thermite backend migrate` | Moving deployed state | Not implemented |
| `thermite plugin new <name> --from <spec>`, `thermite plugin test` | D10: generate a plugin from a spec, and check it | Decided (D10; named after D21 by D38, O10), section 9.7 |
| `thermite plugin fake <folder>` | The engine in this repo: serves a plugin's own fake of its API until the command is stopped | Proposed (section 9.7) |
| `thermite abort` | D18 | Decided (D18, D38, O26) |
| `thermite schema [<name>]` | D30: prints the pinned plugins with the names of their types, reads and components, and with a name, its schema. It's how an agent looks a type up | Decided (D30, D38) |
| `thermite secret set <NAME> [--stage <stage>]` | Read from stdin; write to this stack and stage. Stage required on S3, defaults to dev locally | D49 |
| `thermite login`, `whoami` | The provider-config design | Not in v1 (D38, O13): a login is the cloud's own command, as Terraform and Pulumi leave it |
| `thermite search`, `check`, `test` | v2 | Not in v1 (D38, O34): the plan is the check |
| `thermite resolve` | The first executable model: it settled an effect that a crash interrupted | Not in the design, and gone from the engine. An interrupted effect runs again (D28) |

### 5.12 `thermite stage new <name>`, `stage ls` and `stage rm <name>`

A stage exists once it is made (D41), as a Terraform workspace exists once `terraform workspace new` makes it and a Pulumi stack once `pulumi stack init` does.

- `thermite stage new <name>` makes a stage of the stack in the current directory (or `--dir`), with nothing in it. A name is letters, digits, `-` and `_`. Its first plan pins its targets (D12).
- A stage is a stack's: each stack of a project makes its own, as each Pulumi project has its own stacks.
- `thermite init` makes `dev`. A destroy empties a stage and leaves it.
- `--json` prints `{ stack, stage, stages, next }`. `thermite stage ls` prints `{ stack, stages }`; `stage list` is the same command.
- `thermite stage rm <name>` removes a stage and every record thermite keeps of it (D44), as `terraform workspace delete` and `pulumi stack rm` do: its state and the backup beside it, its lock, its consumer records, its saved plans, its named secrets and key, and its record in the stacks it read, so they can be destroyed. It needs no program.
- A stage that still holds resources is `E_STAGE_NOT_EMPTY`. `--force` removes it anyway and deletes nothing in the cloud: the resources stay where they are, with nothing to manage them, and the output says so in `note` and lists them under `left`, each with its key, physical ID and `ctx`, the ID an `adopt` takes it back by. `--json` prints `{ stack, stage, removed, stages }`, and `left` and `note` when there were resources.
- A stage a run holds the lock of is `E_APPLY_IN_PROGRESS`, with `--force` too.

| Code | When | Fix |
|---|---|---|
| `E_STAGE_UNKNOWN` | A command names a stage the stack doesn't have. The message lists the ones it has | `thermite stage new <name>`, with the command's `--dir` |
| `E_STAGE_EXISTS` | `thermite stage new` names a stage the stack has, as `terraform workspace new` and `pulumi stack init` refuse one | Use it: `thermite plan --stage <name>` |
| `E_STAGE_NOT_EMPTY` | `thermite stage rm` names a stage that still holds resources, as Terraform and Pulumi refuse a workspace or a stack that isn't empty | `thermite destroy --stage <name>` first, or `thermite stage rm <name> --force` to forget them and leave them in the cloud |

### 5.13 `thermite reference`

Prints [`docs/reference.md`](../../reference.md), which the binary carries: what a program can say, on one page (D43). It's the doc an agent reads before it writes a program, and the one the API benchmark gives models. `thermite init` and `thermite schema` point at it, and `--json` prints `{ reference }`.

## 6. The plan JSON

| | |
|---|---|
| Status | What a plan contains is decided where a decision is cited, and the field names and the layout are the engine's (D38, O18) |

A plan is one JSON document. It's the primary interface for agents. It's deterministic: the same source, state, plugin packs and pins give the same plan.

### 6.1 Top level

```jsonc
{
  "plan": "sha256:9f3c…",                               // the plan's ID: a digest of its content
  "thermite": "0.1.0",                                  // the binary that made it
  "project": { "id": "prj_8f3k2m", "name": "shop" },    // from thermite.lock
  "stack": "app",
  "stage": "prod",
  "complete": true,                                     // false when the evaluation ended at a cut. Check it first
  "pinning": [],                                        // targets this plan pins for the first time
  "base": { "source": "sha256:41d7…", "serial": 41 },   // what the plan is bound to
  "plugins": {},                                        // 6.2
  "instances": {},                                      // 6.2
  "pins": { "reads": {}, "secrets": {}, "outputs": {} },   // 6.2
  "summary": { "create": 2, "update": 1, "replace": 0, "delete": 0, "cuts": 0 },
  "changes": [],                                        // 6.4
  "cuts": [],                                           // 6.5
  "outputs": {},                                        // the stack's outputs as planned, with values as in 6.3
  "diagnostics": []                                     // 6.6. Not empty means the plan can't be applied
}
```

| Field | What decides its content |
|---|---|
| `complete` | Proposed. A plan with a cut says so first |
| `pinning` | The account-pin decision: the plan shows a newly pinned target prominently |
| `base` | D16 and D18: the state serial. A plan is bound to what it was computed from (`E_PLAN_STALE`) |
| `plugins` | D10: the plan shows each plugin's resolved source |
| `instances`, and `ctx` on every change | D16 and D18: an account and region on every resource |
| `pins` | D18: plan pins and per-output pins. D11: secret pins |
| `changes` | D10: the plan shows every change. D21: grouped by component. D27: each one says create, update, replace or delete |
| `cuts` | D3 and D17 |

`summary` counts the changes by action. `rename` and `adopt` appear in it when the plan has them. An adoption that updates or replaces what it takes over counts as the update or the replace.

### 6.2 Plugins, instances and pins

```jsonc
"plugins": {
  "aws":    { "source": "github.com/anomalyco/thermite/plugins/aws@dev", "commit": "23dcfa6…", "hash": "sha256:51ab…" },
  "stripe": { "source": "./plugins/stripe", "hash": "sha256:0c9e…" }
},

"instances": {
  "aws~7c1e02": {                                       // an instance ID: the plugin name and a hash of its config
    "plugin": "aws", "at": "plugins.js:3",
    "ctx": "aws:111111111111/us-east-1",                // the target, as every change and row shows it
    "target": { "account": "111111111111", "region": "us-east-1" },
    "identity": { "verified": true, "via": "sso",
                  "principal": "arn:aws:sts::111111111111:assumed-role/deploy/dax" }
  }
},

"pinning": [                                            // only on a stage's first deploy, for an instance that leaves
  { "instance": "aws~51d2c8", "field": "account",       // out its account. This entry is example 10.1's
    "value": "222222222222", "from": "credentials: AWS profile example-dev" }
],

"pins": {
  "reads": {
    "aws.ec2.findAvailabilityZones#a41f": { "instance": "aws~7c1e02", "at": "thermite.js:4",
      "args": { "state": "available" }, "hash": "sha256:77e0…" }
  },
  "secrets": {
    "read:aws.secretsmanager.getSecret:shop/prod/stripe#apiKey": {
      "status": "rotated",                              // new | unchanged | rotated
      "pin": { "by": "version", "version": "b7c1d0e2", "fingerprint": "fp:4c9a1e" },
      "was": { "by": "version", "version": "a41f9c07", "fingerprint": "fp:0be2aa" },
      "uses": [ { "key": "aws.lambda.Function:api/handler", "path": "environment.STRIPE_KEY" },
                { "credential": "stripe~0c9e11" } ] }
  },
  "outputs": {
    "../core@prod": { "privateSubnetIds": "sha256:1d0b…", "dbPassword": "fp:d02b7a" }
  }
}
```

- **`plugins`** has one entry per plugin name: the source as written, what it resolved to, and the pinned hash.
- **`instances`** has one entry per configured instance the program used. `identity` is information: a plan doesn't bind the principal, so a person can plan and CI can apply.
- **`pinning`** is the newly pinned target, shown prominently (the account-pin decision). The provider-config decision writes it as `new stage dev: pinning aws account 222222222222`.
- **`pins.reads`** has one entry per read that ran. `hash` is the digest of its result. The result is kept with the plan, so apply evaluates the program with the same data.
- **`pins.secrets`** has one entry per handle the program used: its pin, the previous pin when it moved, and everywhere it goes. A reviewer can answer "where does this key end up" from one entry. A credential-only use is informational. A resource input or a named secret returned by the stack binds the plan. For example, `{ "output": "auth" }` identifies the output even when the secret is part of a longer string.
- **`pins.outputs`** has one entry per stack and stage read with `thermite.outputs`, holding only the outputs the program used (D18).

### 6.3 Values

Inside `props`, `diff`, `outputs` and instance fields, a value is plain JSON or one of these forms.

| Form | Meaning |
|---|---|
| `{ "$pending": "<key>.<path>" }` | Known after apply. It names the resource and the attribute that produce it |
| `{ "$secret": "<handle id>", "fingerprint": "fp:…" }` | A secret handle. A secret's value is never in a plan (D11) |
| `{ "$join": [ … ] }` | A string built from parts: literal strings, `$pending` values and `$secret` handles |
| `{ "$asset": "<path>", "hash": "sha256:…" }` | An asset |

A handle's ID says where it came from: `read:` a read in the program, `out:` a resource output, `stack:` another stack's output, `local:` the local store, `mint:` an ephemeral read.

### 6.4 Changes

```jsonc
{ "key": "aws.lambda.Function:api/handler",
  "type": "aws.lambda.Function", "component": "api", "id": "handler",
  "actions": ["update"],
  "instance": "aws~7c1e02", "ctx": "aws:111111111111/us-east-1",
  "at": "thermite.js:19",
  "cause": "secret read:aws.secretsmanager.getSecret:shop/prod/stripe#apiKey rotated (version a41f9c07 → b7c1d0e2)",
  "diff": { "environment.STRIPE_KEY": {
    "from": { "$secret": "read:aws.secretsmanager.getSecret:shop/prod/stripe#apiKey", "fingerprint": "fp:0be2aa" },
    "to":   { "$secret": "read:aws.secretsmanager.getSecret:shop/prod/stripe#apiKey", "fingerprint": "fp:4c9a1e" } } },
  "deps": ["aws.iam.Role:api/fn"] }
```

| Field | Meaning |
|---|---|
| `key` | The type, then the component path and the ID |
| `type`, `component`, `id` | The key's parts. `component` is `""` at the top level. Renderings group by it |
| `actions` | `["create"]`, `["update"]`, `["replace"]`, `["delete"]`, `["rename"]` or `["adopt"]`. Two entries when the plan can't decide yet: `["update", "replace"]` shows the worst case. An adoption that changes what it takes over is `["adopt", "update"]` or `["adopt", "replace"]` |
| `instance`, `ctx` | Which instance the change runs under and where it lands. For a pending instance the `ctx` names the producer |
| `at` | The declaration's file and line. A delete has none, because its declaration is gone |
| `cause` | Why it changed: a source line, a rotated secret, a changed target, a rename |
| `props` | For a create: every prop |
| `diff` | For an update or a replace: each changed path, with `from` and `to` |
| `replace` | For a replace: `{ "order": "create-first", "because": ["hashKey"] }`. `because` names the props that force it, as Terraform's "forces replacement" does (D27). The order is `create-first` by default and `destroy-first` where the type requires it (D18) |
| `renamedFrom` | The old key, when the row is moving |
| `adopt` | The physical ID being adopted |
| `uncompared` | For an adoption: the props it couldn't compare with what is live, because the type marks them `writeOnly` and the platform never gives them back. The adoption takes the program's value for them and plans nothing because of them (D46) |
| `physical` | For a delete: the physical ID of what it deletes, or of what it leaves alone when the row is retained (D37) |
| `deps` | The keys this change waits for |
| `options` | `protect` and `retain`, when set |

A row marked `retain` that leaves the program is a `delete` whose `options.retain` is true. The row is dropped, no plugin is called and the resource is left alone (D26). A delete or a replace of a row marked `protect` isn't a change at all: the plan fails (D27).

### 6.5 Cuts and previews

```jsonc
"cuts": [
  { "at": "thermite.js:28",
    "kind": "boolean",                                    // or "plain"
    "why": "if on a value that is known after apply",
    "needs": ["aws.dynamodb.Table:api/hits.streamArn"],   // what the force site needs
    "producers": ["aws.dynamodb.Table:api/hits"],         // the changes that produce it
    "undetermined": [],                                   // rows in state that the evaluation didn't reach
    "previews": [
      { "assume": [ { "at": "thermite.js:28", "value": true } ], "complete": true,
        "changes": [ { "key": "aws.lambda.EventSourceMapping:api/stream", "actions": ["create"] } ],
        "outputs": { "url": { "$pending": "aws.lambda.FunctionUrl:api/url.url" } } },
      { "assume": [ { "at": "thermite.js:28", "value": false } ], "complete": true,
        "changes": [],
        "outputs": { "url": { "$pending": "aws.lambda.FunctionUrl:api/url.url" } } }
    ] }
]
```

- **In v1 a plan has at most one cut,** because a cut ends the evaluation (D17). The field is a list so that component-scoped cuts need no format change.
- **The top-level `changes` hold everything declared before the cut.** Nothing after it is in them, and the top-level `outputs` are empty when the `return` comes after the cut.
- **`undetermined`** lists the rows that exist in state and that the evaluation didn't reach. This plan neither deletes nor changes them (proposed).
- **A boolean cut has previews** (D3): one per combination of assumptions, at most 4. Past 4 combinations it's a plain cut. A preview holds what the rest of the program adds under its assumptions: the changes, deletes included, and the outputs. A preview has its own `complete`, since it can end at a plain cut.
- **A plain cut has no previews.**

What apply does with a cut:

1. It applies the changes before the cut. The values in `needs` land.
2. It evaluates the program again. This pass gets past the force site.
3. If the cut had previews, and what the pass produced equals an approved preview exactly, apply continues (D3). That's the default in CI and it's configurable per stage.
4. Otherwise the continuation needs approval like any plan (D7). **Proposed:** apply ends `incomplete` and names the next plan (section 7). Running apply again continues.

Step 4 and step 3 are decided (D38, O20): a run never asks, and an approved preview counts as approval in every stage, since v1 has no config system to make it a setting (D20).

### 6.6 Diagnostics

```jsonc
{ "code": "E_ID_DERIVED", "at": "thermite.js:31",
  "message": "the logical ID of this aws.ec2.Subnet is built from aws.ec2.Vpc:net/main.cidrBlocks",
  "fix": "key the resource by its index, or by a value that is known at plan" }
```

- **Every diagnostic is an error.** There are no warnings and no severity levels. v2 carried a constant `severity: "error"`, which the review synthesis proposed to drop.
- **`at`** is a file and line in the program. **`fix`** is a concrete change.
- **Some codes add fields:** `key`, `instance`, and `tried`, an ordered list of what was attempted.
- **A diagnostic never contains a secret's value.**

A refusal from a plugin (D29):

```jsonc
{ "code": "E_PLUGIN_REFUSED", "key": "cloudflare.workers.DurableNamespace:chat/rooms", "at": "thermite.js:22",
  "message": "the class Room holds data and was removed from the list. Deleting a class deletes its data",
  "fix": "keep the class and mark it { state: \"retired\" }. Deploy that, then remove it in a later deploy" }
```

- `message` and `fix` are the plugin's. `fix` is absent when the plugin gave none. This is the one diagnostic where it's optional.
- Every refusal in a plan is reported in the same run, one diagnostic per resource.

**Proposed** shape for a failed lookup (provider-config design, section 5.2):

```jsonc
{ "code": "E_WRONG_ACCOUNT", "at": "plugins.js:3", "instance": "aws~7c1e02",
  "message": "no aws credential on this machine lands in account 111111111111",
  "tried": [
    { "step": "env",          "outcome": "elsewhere", "detail": "AWS_ACCESS_KEY_ID is account 222222222222" },
    { "step": "sharedConfig", "outcome": "elsewhere", "detail": "profiles example-dev, sandbox: neither is account 111111111111" } ],
  "fix": "ask the user to log in to account 111111111111. Do not change the declared account to make this pass." }
```

### 6.7 The human view

The human view is a rendering of the same JSON. Destroy and replace are shown the way Terraform and Pulumi show them (D27): every change is marked as a create, an update, a replace or a delete, a replace says which props force it and in which order it runs, and the last line counts the changes by action. Nothing is marked irreversible.

**Proposed** rendering, with Terraform's symbols. `+/-` is a replace that creates first, and `-/+` one that destroys first.

```text
plan sha256:9f3c… for stage prod

  -    delete   aws.s3.Bucket:legacy                 aws:111111111111/us-east-1
  +/-  replace  aws.dynamodb.Table:api/hits          aws:111111111111/us-east-1   thermite.js:5
         hashKey: "id" → "pk"    forces replacement; the new table is created first
  ~    update   aws.lambda.Function:api/handler      aws:111111111111/us-east-1   thermite.js:19
  +    create   aws.sqs.Queue:jobs/dead              aws:111111111111/us-east-1   thermite.js:31

1 to create, 1 to update, 1 to replace, 1 to delete
```

A retained row that leaves the program is printed as left alone, not as a delete, the way Terraform prints a `removed` block.

**Proposed** order, after v2: targets pinned for the first time, then deletes and replaces, then updates, then creates, then cuts with their previews and what they wait on.

## 7. Apply output

| | |
|---|---|
| Status | D5 decides that a failure is a typed error in apply output. The shape here is proposed |

With `--json`, apply prints events as it goes and one result at the end.

```jsonc
{ "outcome": "failed",                            // converged | incomplete | failed
  "plan": "sha256:9f3c…",
  "serial": 44,                                   // the state serial after this run
  "applied": [ { "key": "aws.iam.Role:web/app", "actions": ["create"] } ],
  "failed": [
    { "key": "aws.ec2.Instance:web/app", "at": "thermite.js:14",
      "tag": "aws.ec2.InsufficientInstanceCapacity",      // from the plugin's declared error set
      "message": "no c7g.large capacity in us-east-1a",
      "transient": true, "attempts": 3 } ],
  "blocked": [ { "key": "aws.ec2.EIPAssociation:web/app", "by": ["aws.ec2.Instance:web/app"] } ],
  "next": null }                                  // when incomplete: { "plan": "sha256:…", "why": "cut at thermite.js:24" }
```

| Outcome | Meaning | What an agent does |
|---|---|---|
| `converged` | Everything the program declares is applied, and no cut is left open | Nothing |
| `incomplete` | A cut's continuation needs approval, or a human is needed, for instance because a login expired | Read `next`, then run apply again |
| `failed` | One or more resources failed. Their dependents are in `blocked`. Independent resources were still applied | Read `failed`. Edit the program or fix the cause and plan again, or run apply again when the failure was transient |

- A failed resource is never an exception in the program (D5).
- A tag the plugin didn't declare is a plugin bug. The fix is a patch to the plugin's data.
- Running apply again is always safe (D18).
- A failure the engine raises itself carries a code in place of a tag, and a fix. `E_RESOURCE_GONE` is one: the change expected a resource that isn't there (D23).

```jsonc
{ "key": "aws.sqs.Queue:jobs/dead", "at": "thermite.js:31", "code": "E_RESOURCE_GONE",
  "message": "the queue this update expects no longer exists",
  "fix": "run thermite refresh, then plan again" }
```

## 8. The error catalog

Every error has one shape: `{ code, at, message, fix }`, plus the extra fields in section 6.6. Thirteen names are fixed by a decision: `E_PLAN_STALE`, `E_DIVERGED`, `E_WRONG_ACCOUNT`, `E_SECRET_MISSING`, `E_SECRET_ROTATED`, `E_PROVIDER_UNLOCKED`, `E_PROVIDER_VERSION_CONFLICT`, `E_HAS_CONSUMERS`, `E_STACK_CYCLE`, `E_RESOURCE_GONE`, `E_OUTPUT_MISSING`, `E_PLUGIN_REFUSED` and `E_NO_SUCH_ATTR`. The rest are proposed, and each row says where it comes from: RS is the review synthesis, PC is the provider-config design.

### 8.1 Plan and apply

| Code | Status | When | Fix |
|---|---|---|---|
| `E_PLAN_STALE` | Decided | At apply, something the plan binds has changed: the source, the state serial, a plugin hash, a read pin or a cross-stack output pin | Plan again |
| `E_DIVERGED` | Decided name, from before D1. Not kept (D38, O21) | Before D1: a call the program made during apply that the approved plan didn't contain. Under D1 the program never makes a call for real, and a later pass that shows what the approved plan didn't ends the run `incomplete` with the next plan | - |
| `E_NONMONOTONE` | Proposed (RS) | An approved change with known inputs that a later pass no longer contains | Report it: a determinism or plugin bug |
| `E_PROVIDER_INCONSISTENT` | Check decided (D10), code proposed (RS) | An apply result contradicts what the plugin's `plan()` promised | Patch the plugin |
| `E_APPLY_IN_PROGRESS` | Proposed (RS) | Another run holds the stack's lock | Wait, or abort that run |
| `E_RESOURCE_GONE` | Decided (D23) | At apply, a change expects a resource that no longer exists. Beside it, `E_OWNED` at a create, and `E_DRIFT_UNMANAGED` from a refresh (D38, O38) | Run `thermite refresh`, then plan again |
| `E_STAGE_UNKNOWN` | Decided (D41) | A command names a stage the stack doesn't have | `thermite stage new <name>` (section 5.12) |
| `E_STAGE_NOT_EMPTY` | Decided (D44) | `thermite stage rm` names a stage that still holds resources | Destroy it first, or `--force`, which deletes nothing in the cloud (section 5.12) |
| `E_TIMEOUT` | Decided (D40) | A create, an update or a delete ran past its timeout. Its intent stays, as after a crash | Run the command again. To wait longer, raise the option `timeouts` |
| `E_NONDETERMINISTIC` | Decided (D38, O27) | The program asked for the time or for a random number: `Date.now()`, `new Date()`, `console.time()`, `Math.random()` or `crypto` | Remove the call. Take times and random values from a resource output or a read |

The review synthesis proposed `E_DRIFTED`: a check before every change that stops on a mismatch. D23 didn't adopt it. Drift is found by `thermite refresh`, and a change corrects the drift of the resource it touches.

### 8.2 Keys and resources

| Code | Status | When | Fix |
|---|---|---|---|
| `E_ID_DERIVED` | Rule decided (D16), code proposed (RS) | A logical ID or a component ID is built from a resource output. The engine finds one by its labels, pending or known, and searches no ID for the values of rows: a read's result is no output, and names repeat (`executable-model.md`, sections 3.1 and 9) | Key by an index or by a value known at plan |
| `E_DUPLICATE_KEY` | Proposed (RS) | The same type and ID is declared twice under one component path | Change one ID |
| `E_NO_SUCH_ATTR` | Decided (D30) | The program reads an output the type's schema doesn't have | Use one of the names listed |
| `E_UNKNOWN_TYPE`, `E_UNKNOWN_PROP`, `E_MISSING_PROP`, `E_PROP_TYPE` | Checks decided (D30), codes proposed | A declaration doesn't fit its type's schema: an unknown type or prop, a missing required prop, a prop of the wrong type | Use one of the names listed, or the type the schema gives. A type called without its service gets the call with it: `instance.<service>.<Type>` (section 3.1) |
| `E_OPTION` | Decided (D35, D36) | A resource option thermite doesn't have, or an option's value in a form it doesn't take (section 3.3), and a `thermite.outputs` without its stage (section 2.4) | Use one of the options listed, in the form section 3.3 gives, and write the stage |
| `E_PROTECTED` | Rule decided (D27), code proposed | A plan or a destroy would delete or replace a resource marked `protect` | Take the flag off in a deploy of its own, then delete |
| `E_RECREATE_AMBIGUOUS` | Proposed (RS) | A stateful key disappears while an identical resource appears under another key | Add `renamedFrom`, or state that a new resource is intended |
| `E_OWNED` | Proposed (findings, M5) | Create recovery found a resource with the planned physical name that this stack doesn't own | Adopt it, or change the ID |

### 8.3 Plugins

| Code | Status | When | Fix |
|---|---|---|---|
| `E_PROVIDER_UNLOCKED` | Decided | A `thermite.plugin` source has no pin in `thermite.lock` | Run `thermite lock` |
| `E_PROVIDER_VERSION_CONFLICT` | Decided | The program loads two versions of one plugin name | Use one version |
| `E_PROVIDER_CONFIG` | Proposed (PC) | An unknown config field, a wrong type, or a machine-class field set in code | Use one of the names listed |
| `E_PLUGIN_SOURCE` | Decided (D33, D38) | A source the lock can't read (not a literal, a conditional between literals or a constant at the top of the file bound to one), or one that isn't one of the forms in section 2.1, such as a local path missing `./` | Write the literal, or bind it to a constant at the top of the file. A plugin folder is a path from the file's directory: the fix names it |
| `E_PLUGIN_LOAD` | Decided (D32, D38) | A local source that names no plugin folder from its file's directory, as when a stack in a subdirectory writes the path from the project's root | Write the path from the file's directory, which the error names (section 1.1) |
| `E_PLUGIN_REFUSED` | Decided (D29) | A plugin's `plan()` refused a change. There is one diagnostic per refused resource, and all of them come in one pass | The plugin's own fix, when it gave one |

The three `E_PROVIDER_*` codes keep the names D14 gave them (D38, O10).

### 8.4 Targets and credentials

| Code | Status | When | Fix |
|---|---|---|---|
| `E_WRONG_ACCOUNT` | Decided | No credential on this machine reaches the instance's target, or at apply the credentials don't land where the plan and state say. **Proposed:** it's the one code for every target mismatch: an account, a cluster, a mode | Log in to the right account. Never change the declared account to make it pass |
| `E_NO_CREDENTIALS` | Proposed (PC) | No step of the plugin's chain found a credential | Log in, or set the variables the error lists |
| `E_CREDENTIALS_REJECTED` | Proposed (PC) | A credential declared in config was refused | Fix the secret it comes from |
| `E_CREDENTIALS_AMBIGUOUS` | Proposed (PC) | Two logins fit the target and end as different principals | Declare a `role`, or set the plugin's machine field |
| `E_LOGIN_REQUIRED` | Proposed (PC) | A login expired and only a human can renew it | Ask the user to run the command in the error |

### 8.5 Secrets

| Code | Status | When | Fix |
|---|---|---|---|
| `E_SECRET_MISSING` | Decided | A `get*` secret read found nothing. It lists what it tried. Also a `thermite.secret(name)` whose name isn't in the local store | Ask the user to create the secret. Never invent or paste a value |
| `E_SECRET_ROTATED` | Decided | A secret's pin moved between plan and apply | Plan again |
| `E_SECRET_LEAK` | Proposed: v2's name, PC's scope | A handle in a prop that doesn't accept secrets, in a logical ID or in a read argument | Use a prop that accepts secrets |
| `E_SECRET_OP` | Proposed (PC) | A handle was compared, indexed, sliced, encoded, or had a property or a method used | Pass the handle through unchanged |
| `E_SECRET_BRANCH` | Proposed (PC) | The program branched or looped on a handle | Branch on something else |
| `E_SECRET_LITERAL` | Proposed (PC) | A literal where a handle is required | Read the value from a store |
| `E_SECRET_EPHEMERAL` | Proposed (PC) | A short-lived handle in a resource prop | Use it only as plugin config |
| `E_SECRET_SOURCE` | Proposed (PC) | A secret read failed (denied, unreachable) instead of finding nothing, or the value can't be fetched at apply | Fix access to the store |
| `E_STATE_KEY` | Proposed (PC) | An encrypted value can't be decrypted: the key is missing or wrong | Restore the key |

v2 made a secret that reached a stack's outputs `E_SECRET_LEAK`. That's gone: a handle can be an output (D11).

### 8.6 Cross-stack

| Code | Status | When | Fix |
|---|---|---|---|
| `E_HAS_CONSUMERS` | Decided | A stack removes an output another stack uses, or is destroyed while it has consumers | Change the consumers first |
| `E_STACK_CYCLE` | Decided | Two stacks reference each other | Move the shared part into a third stack |
| `E_OUTPUT_MISSING` | Decided (D25) | A stack reads an output that the other stack doesn't have | Read an output the producer returns, or deploy the producer's change first |
| `E_STACK_GONE` | Proposed (RS) | `thermite.outputs` names a stack and stage with no state | Deploy the producer first |

### 8.7 Errors the decisions require

Each of these is an error by a decision, and D38 named them (O11).

| When | Decision | Code |
|---|---|---|
| A `thermite.plugin` source the lock can't read without running the program | D14, D33 | `E_PLUGIN_SOURCE` |
| Config is passed to a components-only plugin | D21 | `E_PLUGIN_NO_CONFIG` |
| A resource type or a read is used on a plugin loaded without required config | D21 | `E_PLUGIN_NEEDS_CONFIG` |
| The pinned plugin is older than the one state was written with | D14: downgrades are refused | open (O9); the engine doesn't check it yet |
| A command would use a different backend than the one in `thermite.lock` | D15 | `E_BACKEND` |
| The binary doesn't satisfy the thermite version in `thermite.lock` | D15 | `E_THERMITE_VERSION` |
| A `get*` read that isn't a secret read finds nothing | D14's rule for secret reads, applied to every read | `E_NOT_FOUND` |

### 8.8 Resource errors at apply

A resource that fails at apply is reported with a tag, not a code: `aws.ec2.InsufficientInstanceCapacity`, `aws.lambda.ResourceConflict`. Tags come from the error set the plugin declares for the type (D18). They appear in the apply output (section 7), never as exceptions in the program (D5). The exception is a failure the engine raises itself, such as `E_RESOURCE_GONE`, which carries a code and a fix.

## 9. The plugin package format

| | |
|---|---|
| Decided | A plugin is a folder of psychoscript source and data: a manifest, schemas for its resource types and reads, a pure `plan()` and a driver (D10, the plugin-source decision). It can export resource types, reads and components (D21). Prop and output schemas are required and complete (D30). `plan()` can refuse a change (D29). The engine checks apply results against `plan()` (D10). The contract covers waiters, error sets, delete behaviour, adopt and create recovery (D18), plus a read for refresh and a record of deferred changes (D23). Schemas mark secret outputs (D11). A driver gets a small generic standard library from the host, and the binary knows nothing about any cloud (the standard-library and cloud-free binary decisions). There is no sandbox, no capability enforcement and no trust tier (D10, the no-sandbox decision) |
| Proposed | Everything else in this section: file names, keys and function signatures. The sources are the review synthesis (change 4), the provider-config design (section 4) and, for the driver and the standard library, this doc's reading of the plugin-runtime decisions |

All plugins are psychoscript JavaScript and data. None is native code, and none wraps a Terraform provider.

### 9.1 The folder

```text
plugins/stripe/
  manifest.json      the name, the contract version, the config schema
  types.json         the schemas: every resource type and read, with its props and outputs
  plan.js            the pure plan() hook: what the schemas can't express, and refusals
  driver.js          the code that talks to the API, written against the standard library
  components.js      exported components, if the plugin has any
  lib/               the plugin's other JavaScript: signing, parsing, retries, pagination
```

A program refers to the folder by a source string (section 2.1). `thermite lock` pins its content hash, and the pack is stored by hash with state (D14).

### 9.2 The manifest

```jsonc
// plugins/aws/manifest.json
{
  "name": "aws",                                   // one version of a name per program
  "contract": 1,                                   // the version of this format
  "config": {                                      // what thermite.plugin(source, config) accepts
    "account":         { "type": "string", "class": "target", "verify": "account" },
    "region":          { "type": "string", "class": "target", "default": "us-east-1" },
    "role":            { "type": "string", "class": "access" },
    "accessKeyId":     { "type": "string", "class": "access", "secret": true },
    "secretAccessKey": { "type": "string", "class": "access", "secret": true },
    "profile":         { "type": "string", "class": "machine", "env": "AWS_PROFILE" }
  },
  "ctx": "aws:{account}/{region}",                 // how the target is printed on every change and row
  "auth": { "whoami": "callerIdentity" }           // the driver function that says who the credentials are
}
```

**What isn't in it.**

- **No capabilities.** The manifest doesn't list the hosts, environment names, files or commands a plugin touches. Nothing would enforce the list (the no-sandbox decision), and a plan claims nothing about a plugin that the engine can't check. A plugin is a trusted dependency, like a Terraform provider: the lock pins its hash, the plan shows its source, and its code can be read.
- **No wire description.** The manifest doesn't describe an API's operations, how a request is signed or where credentials are found. All of that is driver code (9.5), because the binary knows nothing about any cloud.

An optional, non-secret string target can specify a `default`. Missing fields receive their defaults before instance hashing, target resolution and driver calls. Explicit values take precedence.

**Config field classes.**

| Class | What it says | Rules |
|---|---|---|
| `target` | Where calls land: an account, a region, a cluster, a mode | Never secret. Set in code. It makes the `ctx`. `verify` names a field of the plugin's identity document that the value must equal, which is how a credential is checked against a target (`E_WRONG_ACCOUNT`) and how an omitted `account` can be read from credentials (D12) |
| `access` | How to authenticate: a role, a token, a key | Set in code. A secret one takes a handle, never a literal. Changing one never changes a resource |
| `machine` | Which of this machine's logins to try first | Set only by the environment variable the field names. Rejected in code, because a name that exists on one laptop breaks on the next one and in CI |

**`auth.whoami`** names the driver function that returns the identity document of the credentials in use. The engine compares the fields that `verify` names with the instance's target. Everything else about authentication is driver code: the chain of sources, token exchange and signing (9.5). The chain produces candidate credentials. The first that verifiably reaches the instance's target is used, one that lands elsewhere is skipped, and one that is broken stops the run (`design.md`, section 7).

Open (O12): which targets may be omitted and pinned from credentials. The engine never asks a driver for credentials: a driver resolves them through its own chain on every call, and the identity check is the function the manifest's `auth` names (D38, O42).

### 9.3 The schemas

**Every resource type and every read declares its props and its outputs in full** (D30): each field's name and its type. A type without them doesn't load.

```jsonc
// plugins/stripe/types.json
{
  "stripe.webhooks.Endpoint": {
    "kind": "resource",
    "props": {
      "url":     { "type": "string", "required": true },
      "events":  { "type": "string[]", "required": true },
      "connect": { "type": "boolean", "replace": true },           // changing it forces a replace
      "signingKey": { "type": "string", "secret": true, "writeOnly": true }  // never read back: an adoption takes the program's (D46)
    },
    "outputs": {
      "id":     { "type": "string" },                              // pending until the resource exists
      "url":    { "type": "string", "echo": "url" },               // known at plan: it equals the prop
      "secret": { "type": "string", "secret": true },              // a handle in the program, ciphertext in state
      "label":  { "type": "string", "restore": true }              // proposed: an update puts it back when it was changed
    },                                                             // outside thermite (section 5.10)
    "replace":  "create-first",                                    // or "destroy-first", which the plan labels
    "waiter":   null,                                              // how "done" is known
    "errors":   ["stripe.InvalidRequest", "stripe.RateLimited"],   // the typed errors this type can return
    "delete":   { "kind": "delete" },                              // what deleting means
    "recovery": "read-by-query",                                   // how a crashed create is found again
    "timeouts": { "create": "20m", "delete": "20m" }               // how long each operation may take unless the program says (D40)
  },

  "stripe.webhooks.findEndpoint": {
    "kind": "read",
    "args":   { "url": "string" },
    "result": { "id": "string", "url": "string", "status": "string" }
  }
}
```

A field that holds structure declares it: `{ "list": { "object": { "name": "string", "value": "string" } } }` is a list of records, and `{ "map": … }` a map.

**Proposed: one type language for props, arguments, outputs and results.** The engine in this repo reads it, and `thermite schema` prints it.

| A type | What it is |
|---|---|
| `"string"`, `"number"`, `"boolean"`, `"any"` | A scalar, or anything |
| `{ "enum": ["a", "b"] }` | A string with one of these values |
| `{ "list": type }` | A list. `"string[]"` is short for a list of strings, and `"list"` for a list of anything |
| `{ "map": type }` | Values under names the program chooses, such as an environment. `"object"` is short for a map of anything |
| `{ "object": { field: type } }` | A record with these fields and no others. A field that says more than its type is written `{ "type": type, "required": true, "secret": true }` |
| `{ "union": { name: type }, "by": field }` | One of several records, told apart by a field of their own: a Worker binding by its `type`. The forms don't declare that field |
| `{ "union": { name: type }, "on": field }` | One of several forms, told apart by a field beside the value: a DNS record's `data` by the record's `type` |
| `{ "union": { name: type } }` | One of several forms. A value has to fit one |

- A declaration is checked at every depth, and an error names the place: `prop bindings.CACHE of cloudflare.workers.Script has no field namespace_id` (`E_UNKNOWN_PROP`), `prop ports[0].port … takes a number` (`E_PROP_TYPE`), `… needs the field port` (`E_MISSING_PROP`). A read's arguments are checked the same way.
- A value that isn't known yet fits any type, and is checked by the pass that knows it. A union whose deciding field isn't known yet is not checked until it is.
- `secret` is per field. A field that says nothing takes what the value around it takes, so a handle goes anywhere under `"secret": "allowed"`, and a field can require one inside a prop that otherwise takes none: the `text` of a `secret_text` binding.
- A record is strict at every depth. Reading a field that a nested record of an output or a read's result doesn't declare is `E_NO_SUCH_ATTR`, whether the value exists yet or not. A declared field that a value doesn't have is `undefined`, as in plain JavaScript.
- A pending value has the shape its type declares, so `cert.validation[0].name` flows. The form of a pending union isn't known, so a field of it is read with a literal key, like a value of type `"any"`.
- `replace` stays a property of a prop, not of a field inside it.

The engine uses a schema to:

- check a declaration at plan. An unknown prop, a missing required prop or a prop of the wrong type is an error that lists the nearest names;
- make reading an output the type doesn't have an error, `E_NO_SUCH_ATTR`, where plain JavaScript gives `undefined`;
- answer `thermite schema`, which is how an agent looks a type up;
- **proposed:** check what a driver returns. An output of the wrong type is a plugin bug (`E_PROVIDER_INCONSISTENT`).

**A schema carries no plan-time shape** (D30). It says that a certificate's `validationRecords` is a list of records with a `name`, a `type` and a `value`. It doesn't say how many there will be before the certificate exists, and a type can't declare that in v1. So a field of a pending record flows, a literal index into a pending list flows, and a loop over the list is a plain cut that costs one extra stage on the first deploy (example 10.6). Shapes could come later as an optional plugin feature.

What the v1 contract asks of a type (D18, D23, D24, D28):

| Contract item | In the data |
|---|---|
| Waiters | `waiter`: what to poll, which states mean done, and which states are terminal failures. Each terminal state maps to a typed error. A waiter is for an operation that has to finish before the deploy can go on, such as a database becoming available. It doesn't wait for a rollout (D24) |
| Error sets | `errors`: every tag the type can return. An error that isn't declared is a plugin bug |
| Delete behaviour | `delete`: the kind (a delete, an archive, a scheduled deletion) and what the plan should refuse on, such as deletion protection being on |
| Adopt and refresh | The driver's `read`. Given a physical ID it returns the live outputs. Adopt writes the row from it (D16), and `thermite refresh` compares it with the row (D23) |
| Create recovery | `recovery`: `idempotency-key`, `read-by-identity`, `read-by-query` or `upsert` (findings, M5). A create observes first and then ensures, so a create that crashed before its row was committed isn't repeated |
| Deferred changes | What the driver's `apply` reports when the platform accepted a change and hasn't applied it yet (D23). `deferred`, the names of those props, in what `apply` and `read` resolve with (D38, O38) |
| Effects | A type that runs something, such as a command or a request, is safe to run twice. An effect that a crash interrupted runs again (D28) |
| Timeouts | `timeouts`: `{ create, update, delete }`, each a duration such as `"30m"`, how long the operation may take unless the program's option says otherwise, as a Terraform provider declares a resource's default timeouts (D40). An operation left out has only the engine's limit of 2h on one call. A value that isn't a duration fails the plugin's load |

**Secret marks.** Three kinds, all data (provider-config design, section 4.3).

1. **On a read result:** `"value": { "secret": true }`. The field is a handle in the program. With `"version"` (the name of a sibling field holding an immutable version ID) and `"fetch"` (the driver function the engine calls when the bytes are needed), the plan can pin by version without reading the value. With `"ttl"` the read is ephemeral: its handle is short-lived and never pinned.
2. **On a prop:** `"secret": true` requires a handle and rejects a literal. `"secret": "allowed"` takes either, for environment maps and headers. A prop with no mark rejects handles.
3. **On an output:** `"secret": true` (D11).

The provider-config design had a fourth kind: a table of wire operations in the manifest, saying where the host may put secret bytes into a request and where it takes them out of a response. It went with the host-side transport. Section 9.8 says how a driver handles secrets now.

### 9.4 `plan()`

```js
// plan.js: pure. No standard library, no I/O, no clock. It runs in its own short run.
export function plan({ type, prior, props }) {
  // prior: the row's inputs and outputs, or null when there is no row. For an adoption, what is live of the
  // resource it takes over: its props as far as the program declares them, and its outputs
  // props: the declared props. A prop may be pending
  if (prior !== null && dropsAClassWithData(prior, props)) {
    return { refuse: {                   // D29: the plan reports E_PLUGIN_REFUSED for this resource
      message: "the class Room holds data and was removed from the list. Deleting a class deletes its data",
      fix: "keep the class and mark it { state: \"retired\" }. Deploy that, then remove it in a later deploy",   // optional
    } }
  }
  return {
    action: "update",                    // create | update | replace | none
    outputs: { url: props.url },         // the outputs that are known now. The rest are pending
  }
}
```

**Proposed: what `plan()` returns,** as the engine in this repo reads it. Every field is optional.

| Field | What it says |
|---|---|
| `refuse: { message, fix? }` | The plugin refuses the change (D29) |
| `action` | `"update"` or `"replace"`, where the data's answer is wrong |
| `replace: [prop, …]` | Props whose change forces a replace, beside the ones the data marks |
| `order` | For this replace, which resource goes first: `"create-first"` or `"destroy-first"`. Without it the order is the type's `replace`, and that is create-first unless the type says otherwise. A bucket under a name the program fixes can't exist twice, so its plugin answers `"destroy-first"` for that replace, and the same type under a name thermite chooses is replaced create-first. The plan shows the order with the change (section 6.4) |
| `outputs: { name: value }` | Outputs that are known now |

- **Data first.** For most types the engine derives the plan from the schemas: which props force a replace, which outputs echo a prop. `plan()` is for what data can't say.
- **The module syntax here and in the driver** is rewritten by thermite until psychoscript has `export` (D38, O37).
- **If it needs a pending prop to decide,** the change is unresolved: the plan shows the worst case and the outputs are pending.
- **The program never sees a guess.** An output is known or pending. **Proposed:** an output `plan()` gives as a value that isn't known yet, such as a pending prop it hands on, is pending, and it is pending on its own resource: what reads it waits for that resource and not for whatever the value comes from.
- **The engine checks every apply result against it** (D10). An output the plan showed as known has to be equal. A mismatch is `E_PROVIDER_INCONSISTENT`, and the fix is a patch to the plugin.
- **It can refuse a change** (D29). The plan then carries `E_PLUGIN_REFUSED` for the resource, with the plugin's message and its fix when it gave one (section 6.6), and can't be applied. Every refusal in a plan is reported in the same run. **Proposed:** a refusal that comes from the type data, such as a delete while deletion protection is on, is reported the same way.
- **It never silently converts a change** (D29). When a plugin can't do what the program declares, it refuses. It doesn't plan something else in its place.

### 9.5 The driver

```js
// driver.js: runs in its own VM, with the standard library (9.8). Reads and identity checks run during plan;
// apply, read and destroy run during apply; read also runs during adopt and refresh. A driver sees concrete
// inputs only, never a pending value.

// op is "create" or "update". prior is the row before the change ({ inputs, outputs }) or null. planned is what
// plan() said is known of the outputs, for a driver to hand back as it is. physical is the name the engine chose,
// which is also in the write-ahead intent. recovering says an earlier run may already have made the resource.
// nonce is a create's (D45): random, kept in the intent, the same for the run after a crash and new for the next
// create. Send it as a client token, and a create sent again answers what the first one made. null for an update.
export async function apply({ type, op, key, props, prior, planned, physical, recovering, nonce, config }) {
  /* observe, then ensure */
  return { outputs, physical, deferred }   // physical: when the platform chose the ID. deferred: props not applied yet
}
// What is live, in the shape of the type's props and outputs, or null when the resource is gone. A refresh
// passes the row, and an adopt the declared props when all of them are known: what a read compares with, so that
// a value the platform spells its own way comes back as the program wrote it.
export async function read({ type, physical, row, props, config }) { return { props, outputs } }
export async function destroy({ type, physical, row, config }) {}
export async function findEndpoint({ args, config }) { return record }             // one function per read; null when absent
export async function callerIdentity({ config }) { return { principal, account } } // the manifest's auth.whoami
```

The review synthesis calls the third function `delete`. That's a reserved word in JavaScript, so this sketch writes `destroy`. The shapes above are the ones the engine in this repo calls. Every call also carries the type's own data (`def`), so a driver can be generic over its types.

- **A driver is ordinary asynchronous JavaScript.** The rule against `await` (D2) is about programs. A driver waits for the network.
- **All cloud logic is here or in the plugin's libraries** (the cloud-free binary decision): the credential chain, token exchange, request signing, the wire protocol, pagination, retries and waiters. The binary has none of it. An AWS plugin carries its own SigV4, written in JavaScript over `crypto.subtle`.
- **A driver gets its input and the standard library, and nothing else.** There is no transport, no signing service and no list of operations it may call.
- **It holds handles, never secret bytes** (D11). Section 9.8 says how a handle goes out in a request and how `crypto` signs with one.
- **`apply` observes, then ensures** (D23). It reads the live resource and then makes it match the props. So applying a resource corrects that resource's drift, and a create that already happened isn't repeated.
- **A failure is a typed error.** **Proposed:** the driver throws an `Error` with a `tag` from the type's error set, and `transient: true` when trying again may help. Anything else it throws is a plugin bug.
- **What contradicts state is the engine's error.** **Proposed:** the driver throws an `Error` with `code: "E_RESOURCE_GONE"` when an update finds its resource gone (D23), and `code: "E_OWNED"` when a create finds a resource this stack didn't make. With `E_OWNED` it can give the `fix`, because only the driver knows the ID its type is adopted by.
- The driver is stored by hash with state (D14), so destroy never needs the working tree.

A plugin carries a copy of a library it shares with others, and its imports stay inside its folder (D38, O41). A driver resolves an instance's credentials through its own chain, on every call (D38, O42).

### 9.6 Components

A plugin can export components (D21): pure functions that wrap their body in `thermite.component(id, fn)` and take plugin instances as arguments. A plugin with only components has no config schema, no driver and no credentials, and is loaded without config.

They live in `components.js`. A program calls them on the plugin, `plugin.Name(id, args)`, and they load no plugin themselves (D38, O8).

### 9.7 Making and checking a plugin

- `thermite provider new <name> --from <spec>` generates a plugin from an API spec (D10).
- `thermite provider test` checks it (D10).
- Promoting a plugin from a local folder to git or the registry is only a change of source string (D10).

**Proposed** checks for `provider test`:

1. Every config field has a class, and no target is secret.
2. Every type and read has a full schema, and every output a driver returns fits it (D30).
3. The lifecycle works against a sandbox account: create, update, replace, delete, adopt, refresh, and a crash in the middle of a create.
4. An effect leaves the same result when it runs twice (D28).
5. Planted secret values never appear in a VM, a plan, a log, an error or state.

There are no trust tiers (D10). The test is a tool for whoever writes the plugin. It doesn't rank plugins, and the plan showing every change is the safety net.

**Proposed**, as the engine in this repo does it. The commands say plugin, after D21 (D38, O10).

`thermite plugin new <name> --from <file or URL> [--only <text>]` writes the folder `plugins/<name>` from an OpenAPI 3 description, as JSON:

- **What makes a type.** A collection with a `POST` and an item path under it with a `GET` (`/widgets`, `/widgets/{id}`), or an item path with a `PUT` and a `GET` that the client names. The item's `PATCH` or `PUT` is its update and its `DELETE` its delete. `--only` keeps the paths that hold a text.
- **The schemas are the description's,** in the type language of section 9.3 at every depth. A create's body gives the props, and the parameters of the path are props that say where the resource is. A prop the update doesn't take is marked `replace`. What the API reports beside the props is the outputs, out of the field that wraps an answer when the API has one. A field the description calls a password is `secret`. A field that the forms of a `oneOf` or an `anyOf` declare differently takes what any of them takes, so a generated schema never refuses what the API accepts. Each type gets a `get…` and a `find…` read of one item.
- **The driver is one driver for every type.** A type's operations are data in `types.json` under `driver`, and `driver.js` creates, reads, updates and deletes from them: observe, then ensure. `lib/api.js` is where the API is, the credential and what an answer means. `plan.js` says nothing yet.
- **It comes with its tests:** a program per type under `tests/`, with props made up from the description, and `tests/fake.js`, a fake that keeps every resource in memory. A prop's value is the description's example when that is of its own schema, and made up from the type when it isn't.
- What a description can't say is the author's to add, and the folder's `README.md` lists where to look: what really replaces, what is secret, the errors worth a tag of their own.

`thermite plugin test <folder> [--live] [--only <text>] [--quick]` runs a plugin's own tests:

| In the folder | What it is |
|---|---|
| `tests/<case>.js` | A case: a program that uses the plugin at `./plugins/<name>` |
| `tests/<case>.update.js` | The same program after an edit, when the case has one |
| `tests/fake.js` | A fake of the API: `export function handle(request, state)` returning `{ status, headers, body, state }`. The request is `{ method, path, query, headers, body }`. Pure, and in one file: it runs in plan mode, so the same requests always get the same answers |
| `tests/test.json` | `{ "base", "token", "fakeOnly", "local", "unrecoverable", "history" }`: the variables the driver reads the API's address and its credential from, the cases that never run against the API itself, `true` for a plugin with no API whose cases run on this machine, the types whose interrupted create can't be found again, with why, and the outputs only the run that made a resource knows, by type, with why |

- **The checks of the folder:** it loads, with full schemas (D30). No config field that is secret is anything but access. A plugin with types has a driver. `plan.js` and the files it imports reach for nothing only a driver has: the standard library, `Date.now()`, `Math.random()`.
- **Every case goes through a resource's whole life,** in a project of its own named `thermite-test`: plan, apply, a second plan that has to be empty, a refresh that has to find nothing, the update with the same again, and a destroy, which runs whatever a step found.
- **Beside its life, a case is held to what a plugin owes the engine in production.** Each check is a step of the case. A step that fails says what it found, with the key and the values, and a `fix`:

| Step | What has to hold |
|---|---|
| `schema` | Every output the driver returned, what each read of the plan returned, and what the driver's read of each resource says is live, its props and its outputs, fit `types.json` (D30). Again after the update |
| `plan purity` | Of the first resource of each type, `plan()` answers the same input the same way, and answers for a prop that isn't known yet (`{ $pending }`) or is a secret (`{ $secret }`) without failing and without refusing: the pass that knows the value checks it |
| `replace` | A change of each prop of the first resource of each type plans what `types.json` says: a replace for a prop marked `replace`, an update for any other. `plan()` may refuse a change, and may not turn one into the other. Against the fake and on this machine, an in-place change the program can take back is applied, and has to land: the next plan is empty and a refresh finds the new value |
| `adopt` | The same stack with its state lost adopts what the case made, by the physical IDs: the plan shows adoptions and nothing else, save the secrets it sets again, since a secret can't be read back; the rows are of the same resources with the same outputs, save those an update doesn't keep (`stable`) of a resource whose secrets were set again, and the plan after them is empty (D16). Then, of one resource of each type, the program declares another value of a prop that replaces it: adopting it plans the adoption and then the replace, and where nothing real is touched and the program doesn't read the resource, the apply finishes, what was taken over is gone, the plan after it is empty and a refresh finds nothing. Adopting what lives in state alone, a random value or an effect, is refused as not found, never by an error of the plugin |
| `drift` | What the update changes in place of what the program declares is changed from outside the stack: a refresh reports each resource that changed and nothing else, and after `refresh --write` the next plan updates exactly those, and its apply puts them back (D23). A change a plugin can't take back, such as billing that only goes up, is left out, and so is one that leaves what is live as both programs declare it. A program that declares what a read of the API gives takes the change instead |
| `crash` | Against the fake, the first apply is killed right after each write the API carried out for the first three resources of each type, one write a run, and the next apply converges on the resources a run without a crash makes: it finds what the killed run made and makes nothing twice (D18) |
| `twice` | Every create, update and delete of the case, of up to three resources of each type, is made twice in a row, as the run after a crash that came right after the call makes it again: the second call has to succeed or do nothing (D28) |

- **A crash is the journal's own**. Every plugin call is bracketed by the intent before it and the row after it, and a killed run writes nothing more: the next run finds the intent and gives the driver the resource with `recovering`. Against the fake the harness kills the run the moment the API has carried out the write, and keeps what the API held then; with `--live` and on this machine a run is killed right after a call returned, and `crash` is left to `twice`. A case's runs make one call at a time, so that a run that is killed is compared with one that isn't. A resource that a run after a crash made again because what it is under was made again is not its own finding: it is the finding of what it is under, or known, when that one is `unrecoverable`.
- **An interrupted create a plugin can't find again is said, not hidden.** `unrecoverable` in `tests/test.json` names a type whose API gives no way to tell what an interrupted create made from anything else, and why: `crash` and `twice` report what they found of it and don't fail. `plugins/latitude` names its elastic IPs, which have no name and are answered without an ID.
- **What only the run that made a resource knows is said, not compared.** `history` in `tests/test.json` names, by type, the outputs no read can give back, and why: what a setting was before the stack took it over. An adoption, and a create that recovers from a crash, record what is live in their place, so `adopt` and `crash` don't hold them to what the case's run made. `plugins/cloudflare` names its settings' `initialValue`.
- **Against the fake** the binary serves `fake.js` on a port of this machine and points the driver at it. The driver gets a planted credential, and the run fails when that credential is in anything a run of the case wrote to state or to a plan. The harness around the fake is also a proxy: a driver that sends everything through `HTTP_PROXY`, as the http plugin's does, reaches the fake whatever host a request names (`"base": "HTTP_PROXY"`).
- **On this machine,** for a plugin whose `tests/test.json` says `"local": true`, there is nothing to fake: `random`, `file`, `command` and `build` run their cases as they are, with or without `--live`.
- **`--live`** fakes nothing: the cases run against the API with the credentials of this machine. What thermite names there starts with `thermite-test-`. **Proposed:** a case that `fakeOnly` names is passed over there, and the report lists it under `skipped`: what it makes costs money, or can't be undone. Asked for by name with `--only`, it is refused (`E_PLUGIN_TEST`). `plugins/latitude` keeps the cases that deploy a server or a virtual machine to its fake.
- **`--only <text>`** keeps the cases whose names hold the text, and can be given more than once: one type of a plugin with hundreds is tested in seconds.
- **`--quick`** runs each case's life and nothing beside it, as fast as it goes: what this repository's tests run for the hundreds of generated Cloudflare cases.
- `--json` prints `{ plugin, mode, checks, cases: [{ case, ok, steps: [{ step, ok, detail, fix }] }], skipped, ok }`, and the exit code is 1 when anything failed. `mode` is `fake`, `live` or `local`.
- **The projects the cases run in are scratch,** in a folder of the command's own under `TMPDIR` (the system's temporary directory when it isn't set). It is removed when the command ends, whether the cases passed or failed, and when SIGINT or SIGTERM stops it, which ends the command as a signal does (128 and its number).

A case is a program that has to work, so what a plugin refuses and how it fails are tested elsewhere: `plugins/github` has its cases in the folder, and its refusals in a test of this repository.

`thermite plugin fake <folder>` serves the folder's `tests/fake.js` on a port of this machine until the command is stopped. Its first line is `{ plugin, address, base, token }`: where the fake answers, and the variables of `tests/test.json` that point the plugin's driver at it. A program is tried against a fake that way, command by command, with the fake remembering in between. It is also how what a case can't show is tested from outside the plugin's folder: a failure, a refusal, a resource that is somebody else's. A fake can answer paths of its own for that, such as one that hands out what it holds. `plugins/latitude` is tested this way. **Proposed:** the harness answers on paths of its own, for every fake alike: `GET /__thermite/state` gives what the fake holds, `PUT /__thermite/state` replaces it, a change made outside the API, `GET /__thermite/log` lists the requests it answered, and `POST /__thermite/lose` with `{ "write": n }` carries out the n-th write from then on and loses its answer, as when the caller died after the API did the work.

### 9.8 The standard library

| | |
|---|---|
| Decided | The parts, that only drivers get them, the web-standard shapes, handles in `crypto`, and separation from the engine (the standard-library decision) |
| Proposed | Every signature below that isn't a web standard, and how secrets pass through (O39, O40) |

A driver gets a small, generic standard library from the host. A program doesn't get it, and neither does `plan()`.

| Part | Shape | Notes |
|---|---|---|
| `fetch` | The web's `fetch(input, init)`, with `Request`, `Response`, `Headers`, `URL`, `URLSearchParams`, `FormData`, `Blob`, `File` and `AbortSignal` | HTTPS. Request and response bodies are streams (`ReadableStream`), so an upload or a download never has to fit in VM memory. A `FormData` body goes out as `multipart/form-data`, which is how an API takes a file with its metadata. A redirect is followed as the fetch standard says: a 307 or a 308 sends the same request on, with its method and its body. With `redirect: "manual"` the driver gets the redirect itself |
| `crypto` | `crypto.subtle.digest`, `importKey` and `sign` with HMAC, RSA and ECDSA keys; `crypto.getRandomValues` and `crypto.randomUUID` | A subset of Web Crypto. It works on handles (below) |
| `env` | `env.get(name)` | The machine's environment. `undefined` when the name isn't set |
| `fs` | `fs.read(path)`, `fs.list(path)`, `fs.stat(path)`, `fs.write(path, data)`, `fs.remove(path)` | Files on the machine: a shared config file, a token cache, an asset to upload. A relative path is relative to the stack's directory |
| `process` | `process.exec(command, options)` | Runs a command and returns its exit code and output. The child gets exactly the environment the call names. It's how `command` and `build` run |
| `time` | `time.now()`, `time.sleep(ms)` | The clock, and the wait between two polls. `Date.now()` reads the same clock |
| gzip | The web's `CompressionStream("gzip")` and `DecompressionStream("gzip")` | Compression as a stream |
| zip | psychoscript-std's (D38, O39): `zip.create(entries)` and `zip.read(archive)`, with entries of `{ name, data, mode }` | Building and reading archives, such as a function's deployment package. There is no web standard for zip |

Rules:

1. **Only drivers get it.** A program and `plan()` stay pure and deterministic: no network, no files, no clock. The engine adds the library to the runtime that runs drivers, as an extension, and to no other: in a program and in `plan()` its names are not defined.
2. **It's generic.** Nothing in it names a cloud, a wire protocol above HTTPS or a credential format (the cloud-free binary decision).
3. **Web standards first.** Where the web platform or the WinterTC Minimum Common API has a thing, the library uses that name and that shape: `fetch`, `Request`, `Response`, `Headers`, `URL`, `FormData`, `Blob`, streams, `crypto.subtle`, `TextEncoder`. A part with no web standard (`env`, `fs`, `process`, `time`, zip) stays as small as it can.
4. **What JavaScript can do, JavaScript does.** SigV4, INI and XML parsing, retries, pagination and waiters are plugin code, or a library that plugins share. They never go into the binary, and the library never grows a helper for one cloud.
5. **The library belongs to psychoscript’s Blood runtime.** It knows nothing about plans, rows or the engine.
6. **It isn't a sandbox.** A driver can reach any host, read any file the user can and run any command (the no-sandbox decision).
7. **Its parts are globals.** A plugin’s files import each other by relative path. Drivers use the library’s globals directly.

**Secrets.** A driver holds handles, and secret bytes never enter its VM (D11).

- **`crypto` takes handles** (the standard-library decision). `crypto.subtle.importKey` accepts a handle as key material. The key it returns stays in the host and can't be exported, and `sign` uses it there. So a driver can sign a request with a secret access key, or a token with a private key, and never hold either.
- **Proposed: a handle goes out where the driver sends it.** A handle in a request's URL, headers or body is replaced by its bytes as the request leaves the process. So is a string built from one, which is itself a handle (section 3.6). The same holds for the environment and input of `process.exec` and for the data of `fs.write`.
- **Proposed: the bytes are written the way the text around them takes them.** A handle passes unchanged through `JSON.stringify`, a `URLSearchParams` and a `URL`, and the bytes it stands for would not have. So the library encodes them where they go in, by what the request says it is:

  | Where the handle stands | How its bytes are written |
  |---|---|
  | The URL | Percent-encoded: every byte but letters, digits and `-._~` |
  | A header | As they are |
  | A body of `application/json` or `…+json` | Inside a string: escaped as the string's content. Where a value stands: as they are, as JSON text |
  | A body of `application/x-www-form-urlencoded` | Form-encoded |
  | A `multipart/form-data` body | Per part, by the part's own `Content-Type`. A part without one takes them as they are |
  | Any other body, a streamed body, a file, a child's environment, arguments and input | As they are |

  A driver sets the content type of what it sends, as it does anyway. JSON that a *program* builds around a handle with `JSON.stringify` is tracked on the handle itself: a plan shows `{ "$secret": …, "json": 1 }`, and the bytes are escaped once for every JSON string the program put the handle inside, before the encoding of where they finally go. A secret that is not UTF-8 text can't stand inside a JSON string: the request fails before it is sent.

  What this doesn't see: JSON that a driver nests inside another JSON string by hand, and syntaxes the library doesn't know (XML). Labels in the VM would carry the encoding with the value.
- **Proposed: a secret comes in sealed.** `env.get(name, { secret: true })` and `fs.read(path, { secret: true })` return a handle. An option on `fetch`, `seal`, names the JSON paths of a response that are secret, and the host replaces those values with handles before the driver sees the body. This is the provider-config design's table of secret paths, moved from the manifest to the call. `crypto.randomSecret(length, alphabet)` makes a secret the driver never sees, and `sign` with `seal: true` in its algorithm returns its signature as a handle. What a command prints of a secret it was given is taken out of the output.
- **Open (O40):** secret bytes in a response that isn't JSON, in a file or in a command's output; taking one field out of a sealed document, which `getSecret(…).fields.apiKey` needs; and whether a signature that is itself a key, as in the SigV4 chain, stays in the host.

```js
// plugins/stripe/driver.js: a sketch of one call
async function createEndpoint(config, props) {
  const form = new URLSearchParams({ url: props.url })
  for (const event of props.events) form.append("enabled_events[]", event)
  const response = await fetch("https://api.stripe.com/v1/webhook_endpoints", {
    method: "POST",
    headers: { authorization: `Bearer ${config.apiKey}` },    // a handle: the host puts the bytes on the wire
    body: form,
    seal: ["$.secret"],                                      // proposed: this field of the response comes back as a handle
  })
  if (response.status === 429) throw Object.assign(new Error("rate limited"), { tag: "stripe.RateLimited", transient: true })
  if (!response.ok) throw Object.assign(new Error(await response.text()), { tag: "stripe.InvalidRequest" })
  const endpoint = await response.json()
  return { id: endpoint.id, url: endpoint.url, secret: endpoint.secret }     // the type's outputs. secret is a handle
}
```

## 10. Example programs

Each example is a whole program. Type names, props and plugin versions are illustrative. The plan excerpts use the proposed schema in section 6.

### 10.1 The smallest program

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { region: "us-east-1" })

const bucket = aws.s3.Bucket("assets", {})

return { bucket: bucket.name }
```

```text
thermite lock                          # pins github.com/anomalyco/thermite/plugins/aws@dev; on the first run, generates the project ID and name
thermite stage new dev                 # the stage; thermite init makes dev by itself
thermite plan --stage dev --json
thermite apply --stage dev --json
```

The program names no account. The first deploy of stage `dev` takes it from the credentials in use and pins it in state (D12), and the plan shows that at the top (the account-pin decision).

```jsonc
{ "plan": "sha256:1c7e…", "stage": "dev", "complete": true,
  "pinning": [ { "instance": "aws~51d2c8", "field": "account", "value": "222222222222",
                 "from": "credentials: AWS profile example-dev" } ],
  "summary": { "create": 1, "update": 0, "replace": 0, "delete": 0, "cuts": 0 },
  "changes": [ { "key": "aws.s3.Bucket:assets", "actions": ["create"], "instance": "aws~51d2c8",
                 "ctx": "aws:222222222222/us-east-1", "at": "thermite.js:4", "props": {} } ],
  "outputs": { "bucket": { "$pending": "aws.s3.Bucket:assets.name" } },
  "cuts": [], "diagnostics": [] }
```

After that deploy, credentials for another account can't move stage `dev`: the plan stops with `E_WRONG_ACCOUNT`.

### 10.2 Reads decide structure: a VPC with a subnet per zone

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

const zones = aws.ec2.findAvailabilityZones({ state: "available" })   // a read: runs during plan, pinned in the plan

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const gateway = aws.ec2.InternetGateway("main", { vpcId: vpc.id })    // same ID as the VPC: the type is in the key
const routes = aws.ec2.RouteTable("public", {
  vpcId: vpc.id,
  routes: [{ destinationCidrBlock: "0.0.0.0/0", gatewayId: gateway.id }],
})

const subnets = zones.slice(0, 3).map((zone, i) => {                  // plain data: slice and map are fine
  const subnet = aws.ec2.Subnet(`public-${zone.name}`, {              // an ID built from a read is allowed
    vpcId: vpc.id,                                                    // pending on the first deploy: it flows through
    availabilityZone: zone.name,
    cidrBlock: `10.0.${i}.0/24`,
  })
  aws.ec2.RouteTableAssociation(`public-${zone.name}`, {
    subnetId: subnet.id,
    routeTableId: routes.id,
  })
  return subnet
})

return { vpcId: vpc.id, subnetIds: subnets.map((subnet) => subnet.id) }
```

- The plan is complete: 9 creates and no cut. The number of subnets comes from a read, and reads are known at plan.
- `vpc.id` is pending on the first deploy. It's only ever in a data position, so nothing is forced.
- `subnets.map(…)` is fine: `subnets` is a plain array of records. Only the `id` inside each record is pending.
- Apply creates the VPC first. Everything that takes `vpc.id` fans out when it lands.

### 10.3 Several files, stages, secrets and a chained plugin

```js
// plugins.js
const accounts = { prod: "111111111111", staging: "333333333333" }

export const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", {
  account: accounts[thermite.stage],     // undefined on personal and PR stages: pinned from credentials on the first deploy
  region: "us-east-1",
})

const scope = thermite.stage === "prod" ? "prod" : "dev"              // personal and PR stages share dev's secrets

export function secret(name) {                                         // no secret-source concept: a function over a read
  return aws.secretsmanager.getSecret({ id: `shop/${scope}/${name}` })
}

export const stripe = thermite.plugin(
  thermite.stage === "prod" ? "github.com/org/stripe@v1" : "./plugins/stripe",   // literals only; the stage may pick
  {
    mode: thermite.stage === "prod" ? "live" : "test",
    apiKey: secret("stripe").fields.apiKey,                            // a handle: this instance's credential
  },
)
```

```js
// thermite.js
import { aws, stripe, secret } from "./plugins.js"

const domain = thermite.stage === "prod" ? "shop.example" : `${thermite.stage}.shop.example`
const dbPassword = secret("db").fields.password

const hook = stripe.webhooks.Endpoint("orders", {
  url: `https://${domain}/stripe`,
  events: ["checkout.session.completed"],
})

const db = aws.rds.Cluster("main", {
  engine: "aurora-postgresql",
  masterUsername: "app",
  masterUserPassword: dbPassword,                                      // this prop requires a handle
}, { protect: true })

const role = aws.iam.Role("api", {
  assumeRolePolicy: { Version: "2012-10-17", Statement: [
    { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" } ] },
})

const api = aws.lambda.Function("api", {
  code: thermite.asset("./api/dist"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  environment: {
    STRIPE_KEY: secret("stripe").fields.apiKey,
    STRIPE_WEBHOOK_SECRET: hook.secret,                                // a secret output: a handle
    DATABASE_URL: `postgres://app:${dbPassword}@${db.endpoint}:5432/app`,     // a derived handle: a VM label (D31)
  },
})

return { url: `https://${domain}`, function: api.name, webhookSecret: hook.secret }
```

- `thermite lock` pins three sources: the aws plugin and both stripe literals. It runs nothing to find them.
- Stage `prod` deploys to account 111111111111. Stage `dax` has no entry in `accounts`, so its first deploy pins the account its credentials reach.
- The stripe key is read once per plan, however many times `secret("stripe")` is called. The same handle is the stripe instance's credential and the function's environment variable.
- `hook.secret` exists once Stripe has created the endpoint. In the first plan it's pending. After apply it's ciphertext in state, and the program still only sees a handle.
- When someone rotates `shop/prod/stripe` in Secrets Manager, the next plan shows one update on the function, with the rotation as its cause (section 6.4). If it rotates again between plan and apply, apply stops with `E_SECRET_ROTATED`.
- thermite rewrites `import` and `export` between files (D38, O37).

### 10.4 Components

```js
// site.js
export function staticSite(id, { aws, domain }) {
  return thermite.component(id, () => {
    const bucket = aws.s3.Bucket("bucket", {})
    const access = aws.cloudfront.OriginAccessControl("access", { signingBehavior: "always" })
    const cdn = aws.cloudfront.Distribution("cdn", {
      aliases: [domain],
      origin: { domainName: bucket.regionalDomainName, originAccessControlId: access.id },
    })
    aws.s3.BucketPolicy("read", {
      bucket: bucket.name,
      policy: { Version: "2012-10-17", Statement: [{
        Effect: "Allow", Principal: { Service: "cloudfront.amazonaws.com" },
        Action: "s3:GetObject", Resource: `${bucket.arn}/*`,
        Condition: { StringEquals: { "AWS:SourceArn": cdn.arn } } }] },
    })
    return { bucket: bucket.name, host: cdn.domainName }
  })
}
```

```js
// thermite.js
import { staticSite } from "./site.js"

const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

const marketing = staticSite("marketing", { aws, domain: "anoma.ly" })
const docs = staticSite("docs", { aws, domain: "docs.anoma.ly" })

return { marketing: marketing.host, docs: docs.host }
```

- The keys are `aws.s3.Bucket:marketing/bucket`, `aws.cloudfront.Distribution:docs/cdn` and so on: 8 creates in two groups.
- The component takes its `aws` instance as an argument. Passing a second instance, made with another `thermite.plugin` call for `eu-west-1`, puts one site in another region with no change to `site.js`.
- A policy document with a pending ARN inside it is still data. Nothing is forced.

### 10.5 A boolean cut with previews

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

const api = thermite.component("api", () => {
  const table = aws.dynamodb.Table("hits", {
    hashKey: "id",
    billingMode: "PAY_PER_REQUEST",
    streamEnabled: thermite.stage === "prod",
  })
  const role = aws.iam.Role("fn", {
    assumeRolePolicy: { Version: "2012-10-17", Statement: [
      { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" } ] },
  })
  aws.iam.RolePolicy("fn-table", {
    role: role.name,
    policy: { Version: "2012-10-17", Statement: [
      { Effect: "Allow", Action: ["dynamodb:GetItem", "dynamodb:PutItem"], Resource: table.arn } ] },
  })
  const fn = aws.lambda.Function("handler", {
    code: thermite.asset("./api/dist"),
    runtime: "nodejs24.x",
    handler: "index.handler",
    role: role.arn,
    environment: { TABLE: table.name },
  })
  const url = aws.lambda.FunctionUrl("url", { functionName: fn.name })

  if (table.streamArn) {                                  // pending on the first deploy: a boolean cut
    aws.lambda.EventSourceMapping("stream", { eventSourceArn: table.streamArn, functionName: fn.name })
  }
  return { url: url.url }
})

return { url: api.url }
```

The first plan for stage `prod`:

```jsonc
{ "complete": false,
  "summary": { "create": 5, "update": 0, "replace": 0, "delete": 0, "cuts": 1 },
  "changes": [
    { "key": "aws.dynamodb.Table:api/hits",     "actions": ["create"], "at": "thermite.js:5" },
    { "key": "aws.iam.Role:api/fn",             "actions": ["create"], "at": "thermite.js:10" },
    { "key": "aws.iam.RolePolicy:api/fn-table", "actions": ["create"], "at": "thermite.js:14" },
    { "key": "aws.lambda.Function:api/handler", "actions": ["create"], "at": "thermite.js:19" },
    { "key": "aws.lambda.FunctionUrl:api/url",  "actions": ["create"], "at": "thermite.js:26" } ],
  "cuts": [
    { "at": "thermite.js:28", "kind": "boolean", "why": "if on a value that is known after apply",
      "needs": ["aws.dynamodb.Table:api/hits.streamArn"], "producers": ["aws.dynamodb.Table:api/hits"],
      "undetermined": [],
      "previews": [
        { "assume": [ { "at": "thermite.js:28", "value": true } ], "complete": true,
          "changes": [ { "key": "aws.lambda.EventSourceMapping:api/stream", "actions": ["create"], "at": "thermite.js:29" } ],
          "outputs": { "url": { "$pending": "aws.lambda.FunctionUrl:api/url.url" } } },
        { "assume": [ { "at": "thermite.js:28", "value": false } ], "complete": true,
          "changes": [],
          "outputs": { "url": { "$pending": "aws.lambda.FunctionUrl:api/url.url" } } } ] } ],
  "outputs": {} }
```

- **Plan.** Everything before the `if` is planned. The `if` needs `table.streamArn`, which doesn't exist yet, so it's a boolean cut and the engine runs the rest of the program both ways (D3).
- **Apply.** The five resources are created. `streamArn` lands as a string, because prod enables streams. The engine evaluates the program again and the `if` is taken. That equals the approved `true` preview exactly, so apply continues and creates the mapping. The outcome is `converged`.
- **Later deploys.** `streamArn` comes from state, the `if` is decided at plan, and the plan is complete.
- **The better program** branches on what it already knows. `if (thermite.stage === "prod")` gives the same resources and a complete plan on the first deploy.

### 10.6 A plain cut: a list whose length isn't known yet

```js
// thermite.js
const account = "111111111111"
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account, region: "us-east-2" })
const use1 = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account, region: "us-east-1" })   // CloudFront reads certificates here
const cloudflare = thermite.plugin("github.com/anomalyco/thermite/plugins/cloudflare@dev", {
  accountId: "0a1b2c3d",
  apiToken: aws.secretsmanager.getSecret({ id: "shared/cloudflare" }).fields.apiToken,
})

const domain = "shop.example"
const zone = cloudflare.zones.getZone({ name: domain })               // a read: known at plan

const bucket = aws.s3.Bucket("site", {})                              // declared before the cut, so it's in the first plan

const cert = use1.acm.Certificate("site", {
  domainName: domain,
  subjectAlternativeNames: [`www.${domain}`],
  validationMethod: "DNS",
})

const records = cert.validationRecords.map((record, i) =>             // a pending list on the first deploy: a plain cut
  cloudflare.dns.Record(`site-cert-${i}`, {                           // keyed by index, never by the pending value
    zoneId: zone.id, type: record.type, name: record.name, content: record.value, proxied: false,
  }))

const validated = use1.acm.CertificateValidation("site", { certificateArn: cert.arn }, { dependsOn: records })

const cdn = aws.cloudfront.Distribution("site", {
  aliases: [domain, `www.${domain}`],
  certificateArn: validated.certificateArn,
  origin: { domainName: bucket.regionalDomainName },
})

cloudflare.dns.Record("site", { zoneId: zone.id, type: "CNAME", name: domain, content: cdn.domainName, proxied: false })

return { url: `https://${domain}` }
```

The first plan:

```jsonc
{ "complete": false,
  "summary": { "create": 2, "update": 0, "replace": 0, "delete": 0, "cuts": 1 },
  "changes": [
    { "key": "aws.s3.Bucket:site",        "actions": ["create"], "ctx": "aws:111111111111/us-east-2", "at": "thermite.js:13" },
    { "key": "aws.acm.Certificate:site",  "actions": ["create"], "ctx": "aws:111111111111/us-east-1", "at": "thermite.js:15" } ],
  "cuts": [
    { "at": "thermite.js:21", "kind": "plain", "why": "map over a list whose length is known after apply",
      "needs": ["aws.acm.Certificate:site.validationRecords"], "producers": ["aws.acm.Certificate:site"],
      "undetermined": [], "previews": [] } ],
  "outputs": {} }
```

- **First apply.** The bucket and the certificate are created, and the list of validation records lands. The engine evaluates again and plans what was hidden: the DNS records, the validation, the distribution and the CNAME. No preview covers a plain cut, so that continuation needs approval. The run ends `incomplete` and names the next plan, and `thermite apply` again applies it (proposed, O20).
- **Later deploys.** The list comes from state and the plan is complete.
- **If the certificate is ever replaced,** for instance because a name is added, the cut opens again. This time `undetermined` lists the existing records, the validation, the distribution and the CNAME. That plan touches none of them.
- **Nothing shortens this in v1.** A type can't declare at plan how many validation records a certificate will have (D30). The cost is one extra stage, on the first deploy and whenever the certificate is replaced.
- **Each change shows its `ctx`,** so a reviewer sees the certificate go to us-east-1 and the bucket to us-east-2.

### 10.7 Config from a created resource: EKS, then Kubernetes

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

const role = aws.iam.Role("cluster", {
  assumeRolePolicy: { Version: "2012-10-17", Statement: [
    { Effect: "Allow", Principal: { Service: "eks.amazonaws.com" }, Action: "sts:AssumeRole" } ] },
  managedPolicyArns: ["arn:aws:iam::aws:policy/AmazonEKSClusterPolicy"],
})

const cluster = aws.eks.Cluster("platform", {
  version: "1.33",
  roleArn: role.arn,
  subnetIds: ["subnet-0a1b2c3d", "subnet-4e5f6a7b"],
})

const k8s = thermite.plugin("github.com/org/kubernetes@v1", {
  host: cluster.endpoint,                                        // a target field: known after apply
  certificateAuthority: cluster.certificateAuthority,            // an access field: known after apply
  token: aws.eks.getToken({ cluster: cluster.name }).token,      // an access field: a short-lived handle
})

const namespace = k8s.core.Namespace("app", { name: "app" })
k8s.apps.Deployment("api", {
  namespace: namespace.name,
  replicas: 2,
  image: "111111111111.dkr.ecr.us-east-1.amazonaws.com/shop/api:2026-12-06",
})

return { cluster: cluster.name }
```

- **Plan.** The `k8s` instance is pending, because its target comes from a cluster that doesn't exist yet. It isn't a cut (proposed, section 3.1; O7): everything under it is a create, shown with `"ctx": "kubernetes:{aws.eks.Cluster:platform.endpoint}"` and a dependency on the cluster. The plan is complete, with 4 creates.
- **Apply.** The role and the cluster are created. The engine evaluates again, the instance is concrete, the host gets a token and checks that it reaches the cluster, and the two Kubernetes resources are created in a later round of the same apply.
- **State** records the instance's config with each Kubernetes row. **Proposed** (provider-config design, section 7.5): the endpoint and the CA as values, and the token as a reference to the read, never as a credential.
- **Destroy** works with the program deleted. The Kubernetes rows go first, because the instance's values are dependencies. The host gets a fresh token for the recorded endpoint, deletes them, then deletes the cluster.

### 10.8 Two stacks

```text
shop/
  thermite.lock
  network/thermite.js
  app/thermite.js
```

```js
// network/thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

const vpc = aws.ec2.Vpc("main", { cidrBlock: "10.0.0.0/16" })
const subnets = ["us-east-1a", "us-east-1b"].map((zone, i) =>
  aws.ec2.Subnet(`private-${zone}`, { vpcId: vpc.id, availabilityZone: zone, cidrBlock: `10.0.${i + 10}.0/24` }))

const db = aws.rds.Cluster("main", {
  engine: "aurora-postgresql",
  masterUsername: "app",
  manageMasterUserPassword: true,
  subnetIds: subnets.map((subnet) => subnet.id),
}, { protect: true })

return {
  vpcId: vpc.id,
  privateSubnetIds: subnets.map((subnet) => subnet.id),
  dbEndpoint: db.endpoint,
  dbPassword: db.masterPassword,          // a secret output: encrypted in state, a handle for consumers
}
```

```js
// app/thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })
const network = thermite.outputs("../network", { stage: thermite.stage })

const role = aws.iam.Role("api", {
  assumeRolePolicy: { Version: "2012-10-17", Statement: [
    { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" } ] },
})

const api = aws.lambda.Function("api", {
  code: thermite.asset("./dist"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  vpcConfig: { subnetIds: network.privateSubnetIds },
  environment: {
    DATABASE_URL: `postgres://app:${network.dbPassword}@${network.dbEndpoint}:5432/app`,
  },
})

return { function: api.name }
```

- `network` is deployed first. Planning `app` before that is an error (proposed: `E_STACK_GONE`).
- `app`'s plan pins the three outputs it used: `privateSubnetIds`, `dbEndpoint` and `dbPassword`, the last by fingerprint. A change to `vpcId` doesn't make `app`'s plan stale (D18).
- If `network`'s program stops returning `dbEndpoint`, its plan fails with `E_HAS_CONSUMERS` and names `app`. So does destroying `network` while `app` is deployed.
- If `network` also read `thermite.outputs("../app", …)`, both plans would fail with `E_STACK_CYCLE`.
- `thermite.lock` sits at `shop/` (D38, O1). A local plugin in `shop/plugins/aws` would be `thermite.plugin("../plugins/aws", …)` in both stacks, the path from each file's directory, and both name one pin, `./plugins/aws`. `thermite.outputs("../network", …)` and `thermite.asset("./dist")` are read from `app/` (D32, section 1.1).

### 10.9 Effects: a migration, a build and a request

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })
const command = thermite.plugin("thermite:command", {})          // a plugin the binary ships: no version
const build = thermite.plugin("thermite:build", {})
const http = thermite.plugin("thermite:http", {})

const db = aws.rds.Cluster("main", { engine: "aurora-postgresql", masterUsername: "app", manageMasterUserPassword: true })
const databaseUrl = `postgres://app:${db.masterPassword}@${db.endpoint}:5432/app`      // a derived handle

const migrate = command.Command("migrate", {
  run: ["bunx", "prisma", "migrate", "deploy"],
  cwd: "./db",
  env: { DATABASE_URL: databaseUrl },                            // set for that one child process
  triggers: [thermite.asset("./db/migrations").hash],            // runs again only when the migrations change
})

const role = aws.iam.Role("api", {
  assumeRolePolicy: { Version: "2012-10-17", Statement: [
    { Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" } ] },
})
const api = aws.lambda.Function("api", {
  code: thermite.asset("./api/dist"),
  runtime: "nodejs24.x",
  handler: "index.handler",
  role: role.arn,
  environment: { DATABASE_URL: databaseUrl },
}, { dependsOn: [migrate] })                                     // ordering that no value expresses
const url = aws.lambda.FunctionUrl("api", { functionName: api.name })

const web = build.Build("web", {
  cwd: "./web",
  command: ["bun", "run", "build"],
  inputs: ["src/**", "package.json", "bun.lock"],
  env: { PUBLIC_API_URL: url.url },                              // a created value: the first deploy builds after the API exists
  output: "dist",
})
const bucket = aws.s3.Bucket("web", {})
aws.s3.Sync("web", { bucket: bucket.name, source: web.output })

http.Request("warm", { method: "POST", url: `${url.url}warm`, expect: { status: 200 } }, { dependsOn: [api] })

return { api: url.url, bucket: bucket.name }
```

- **Plan** runs nothing. It shows the command line that will run, the build that will run and the request that will be sent.
- **Apply** orders them by their edges: the database, then the migration, then the function and its URL, then the build, which needs the URL, then the sync and the request.
- **A no-op deploy runs nothing.** The command's triggers haven't changed, the build's inputs haven't changed, and the request's props haven't changed.
- **Change a migration file** and the next plan shows the command as the one thing that runs again.
- The `aws` types here are illustrative. `command.Command`, `build.Build` and `http.Request` are the types the binary ships (D38, O33), with the props `plugins/README.md` lists.

### 10.10 Rename, adopt, retain

```js
// thermite.js
const aws = thermite.plugin("github.com/anomalyco/thermite/plugins/aws@dev", { account: "111111111111", region: "us-east-1" })

// 1. A rename. This bucket used to be aws.s3.Bucket("uploads", …) at the top level.
const media = thermite.component("media", () => {
  const files = aws.s3.Bucket("files", { versioning: true }, {
    renamedFrom: "aws.s3.Bucket:uploads",       // the old key (D35)
    protect: true,
  })
  return { bucket: files.name }
})

// 2. An adoption. This zone was made by hand and already exists.
const zone = aws.route53.HostedZone("main", { name: "shop.example" }, {
  adopt: "Z0123456789ABCDEFGHIJ",               // the zone's physical ID (D35)
})

// 3. A retained resource. Deleting this line later drops the row and leaves the bucket.
aws.s3.Bucket("audit-logs", { versioning: true }, { retain: true })

return { media: media.bucket, zoneId: zone.id }
```

```jsonc
"changes": [
  { "key": "aws.s3.Bucket:media/files", "actions": ["rename"], "renamedFrom": "aws.s3.Bucket:uploads",
    "options": { "protect": true }, "at": "thermite.js:6" },
  { "key": "aws.route53.HostedZone:main", "actions": ["adopt"], "adopt": "Z0123456789ABCDEFGHIJ", "at": "thermite.js:14" },
  { "key": "aws.s3.Bucket:audit-logs", "actions": ["create"], "options": { "retain": true }, "at": "thermite.js:19" } ]
```

- **The rename** makes no plugin call. The row moves to the new key, and the bucket and its physical name stay as they are. Without `renamedFrom` the same edit would plan a delete of `uploads` and a create of `media/files`.
- **The adoption** creates nothing. The row is written from a read of the live zone, and a difference between the zone and the declared props would show as an ordinary update (proposed), or as `["adopt", "replace"]` when it is in a prop that replaces the zone.
- **Once every stage has applied the rename,** `renamedFrom` does nothing and can be deleted.
- **Deleting the `audit-logs` line later** plans a delete that leaves the bucket alone. The row is dropped, and thermite knows nothing about the bucket after that (D26).
- **A plan that would delete or replace `media/files` fails** while `protect` is set (D27). Taking the flag off is a deploy of its own.
