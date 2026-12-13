# Worker report: plugin test and plugin fake

Branch `blood-plugintest`. `thermite plugin fake` and `thermite plugin test` (Rust: `crates/thermite-engine/src/plugintest/`)
on the seam, checked against the frozen Rust binary on tapes and, where a tape can't hold it, on psychoscript's runtime.

## What is ported, and how it was verified

**`thermite plugin fake <folder>`** (mod.rs `serve`, fake.rs), `plugintest.blood` and `plugintest_fake.blood`:
manifest.json's name, tests/test.json read leniently, tests/fake.js prepared (one file, no imports, an export
`handle`) and made one program with the call, a listener on 127.0.0.1 (`std.sys.Net`), the line that says where, and
then every connection served in turn, as the Rust harness's one thread serves them: the request read as `read_request`
reads it (the request line's words, a proxy's whole URL cut to its path, the query percent-decoded with `+` a space and
`from_str_radix`'s leading `+`, the headers lowercased up to the first line without a colon, the body by
content-length, JSON or text or null), a CONNECT answered and the request through the tunnel handled, the harness's own
paths (`GET`/`PUT /__thermite/state`, `GET /__thermite/log`, `POST /__thermite/lose`), and every other request a run of
`handle(__request, __state)` in plan mode (`rt.Purpose.Fake`, 5 s, 8 MiB of source) whose answer keeps its state, its
status (`as u16`), its headers (the ones that would end the head left out, no JSON type when the fake names one) and
body, logs `METHOD /path status`, counts a write (a 2xx that isn't GET, HEAD or OPTIONS, or what `write` says) and loses
the answer to lose. A run that fails answers 500 `the fake failed: <message>`.

**`thermite plugin test`, up to the cases** (mod.rs `test`, probe.rs `reaches`): not a plugin's folder; `loads` (the
folder hashed and loaded, the error as `PluginError`'s text, the report with `plugin: null`), `config` (a secret that
isn't access, a machine field without env), `driver`, `plan` (unless `--quick`: what plan.js and the files it imports
reach for that only a driver has, over js_parse.blood's tree as oxc's visitor finds it: identifier references,
`Date.now`, `Math.random`, `new Date()`, `Date()`, a name the file binds left out, `file:line what`, sorted), `tests`;
tests/test.json read as serde reads `Settings` (deny_unknown_fields, each field's type, duplicates, positions, through
plugin_manifest.blood's member reader); the cases found and sorted, `--only`, `fakeOnly` with `--live`, the mode and its
errors (a fake without `base`, cases without a fake, a fake that doesn't load), the planted credential and the
environment, the report and its JSON, the human view (render.blood had it).

**A plugin's components.js** must prepare when the plugin loads, as Rust's load refuses one that doesn't
(plugin.blood); the bridge's `plugin_load_modules` checks driver.js, plan.js and what they import.

**A case's life and its checks** (life.rs, case.rs, probe.rs `schema`/`purity`/`replace`, journal.rs `adopt`/`drift`/
`crash`/`twice`), written against Rust's shapes: `plugintest_case.blood` (a project: made with the plugin's folder at
./plugins/<name> and locked with `cmd_lock` and `cmd_stage_new`, its engine opened with overrides in the world's
`override_props`/`override_adopt`, state put back, plan, evaluate, apply, refresh, destroy, written), `plugintest_life.blood`
(`run_case`, the secrets step), `plugintest_probe.blood` (schema over `thermite_read_live` and `Checked.value`, purity
over `call_plan`, replace with `vary`/`bump` and one engine for every evaluation, as Rust keeps one), `plugintest_journal.blood`
(points, outside, identities, adopt, adopt and replace, drift), `plugintest_crash.blood` (crash, twice, the chain). Where
Rust keeps one engine across other engines' runs (replace's, adopt-and-replace's, drift's `engine`), the world is kept
and put back into `thermite.EvalBox` before it is used, so what it caches (a target's identity) is the same.

**On a tape** (`plugintest_box.blood`): the fake answers no request in a replay, since the driver's requests were the
Rust run's. Its runs are on the tape, each before the driver run that made it, with the request and the state the Rust
fake held. `thermite.pt_pump` answers the runs that wait at the front of the tape, in order, through the Blood harness
(its state, writes, crash point, lost answer); the replay finds each by the Blood fake's request and state, so a state
that went otherwise is a divergence. It is pumped where plugin test looks at the fake (reset, set_state, writes,
crash_after, crashed, an apply's start events) and where an apply asks the switch (`thermite.PtCrash`: `dead` and
`after`), the moments by which the Rust fake's thread had answered. That needs one method of the tape backend:
`rt.Engine.waiting()`, the first run not replayed yet (runtime/run.blood, tape.blood; `NoBackend` answers none). The
fake's address on a tape is the Rust run's (the driver's config carries it into what the runs were given).
`thermite.PtEnv` is plugin test's `std.sys.Env`: the fake's address, the planted credential and test.json's variables
over the machine's (BLOOD-FINDINGS.md, 41); a test holds that code with `needs { std.sys.Host }` reads it.

## Parity

`blood/parity/cases/plugintest.json` (first round; the second round's changes are below), on the fixture `plugintest-plugins` (the plugins
that have a fake and the shipped ones, copied):

- `plugin fake`, 14: the http fake through hooks' life, as a proxy (a whole URL, a CONNECT tunnel, a query), the
  harness's paths (state put and read, a lost answer, a bad `lose`, an unknown path, the log); github's, cloudflare's,
  latitude's and aws's fakes asked a few requests each (aws's 1.6 MB fake.js); a fake that throws, answers a status past
  u16, headers a head can't carry, a type of its own, `write: false`, a float status; the errors (no manifest, no name,
  no fake, an import, no handle, a syntax error). The harness (`parity.mjs`, `serve`) starts the command, reads the
  address from its first line, sends each request raw over a connection of its own and keeps what comes back as the
  pseudo-file `responses`, then stops it; the address is masked.
- `plugin test`, 37: every plugin's checks of its folder with its tests/ removed (the plan check over the real
  plan.js of github, cloudflare, latitude, aws and random), text and `--quick`; folders that don't load, config, driver
  and plan checks that fail (imports followed, `..` steps, a bound name), `--quick` past plan.js, eleven test.json errors,
  the mode's errors, `--only` that finds nothing, local and fake modes with no case, and cases whose lock or plan fails.

## Integration with apply, the bridge, the scratch rule and the frozen Rust host

Rust thermite is frozen: it is only the comparator. This branch changes nothing of it (crates/ is dev's), and the Blood
host doesn't ask the Rust recorder for anything it doesn't record.

- **apply**: the switch is crash.blood's `thermite.Crash` (`Past`, `Died`), behind plugin test's own layer
  `thermite.PtCrash`, which pumps the fake before it answers. A project's runs are `thermite.engine_apply(o, m, .None)`
  and `thermite.engine_destroy(o, m)` with `thermite.TapeSchedule`, and their events go to `thermite.Events` through
  `thermite.PtEvents`, a layer that keeps them (and, at a `start`, the fake's writes). No second events service.
- **Plugins loaded once**: every open of a case's project (`thermite.pt_open`, `Engine::open` as open_stack does it) takes
  the plugins its lock pins from `thermite.PtPlugins`, loaded once by hash for the whole of plugin test, so a plugin's
  shared type box isn't made again for every project opened. A refresh runs on the same open (`pt_refresh`).
- **The pump** answers a fake's run on a tape only once the replay went past it (`rt.Engine.waiting()`: the first run
  not replayed yet with a run after it that was; none on the psychoscript backend).
- **The bridge**: its `plugin_load_modules` replaces plugin test's own check of a plugin's modules; a fake's run needs what
  `rt.run` needs now.
- **Scratch** (93ba1b2c, ae652839): the scratch is `<TMPDIR>/thermite-plugin-test-<pid>` (using the supervisor PID supplied by THERMITE_PLUGIN_TEST_PARENT),
  removed by a `defer` in the worker. `plugin test` starts itself as a worker in a process group of its own
  (plugintest_supervise.blood), waits for it, removes the scratch, and on SIGINT or SIGTERM kills the group, removes the
  scratch and exits 128+signal; the worker's exit code passes through otherwise. Checked by hand against the Rust binary
  (a case that runs `sleep 20`, TERM and INT: 143 and 130 at once, nothing left in TMPDIR), by a Blood test of the removal,
  and by a parity case with TMPDIR in the case's directory whose `tmp` has to be left empty. Blood can't hand a child its
  stdout nor wait for one beside a signal (BLOOD-FINDINGS.md, 43): the worker's output goes to files beside the scratch and
  is written out when it ends, and the supervisor looks for a signal and for the worker's end in turn, 20 ms apart.

**Restoring a test snapshot.** When the adoption or drift probe puts an old snapshot back, it reads
the private stage's current serial first. The store publishes the restored contents as the next revision.
The previous serial belongs to a historical snapshot and must not be reused as a write precondition.

**Scheduler boundary.** The driver pool installs the ordinary runtime backend in its workers. A fake case
therefore sets `Machine.inline` and finishes its calls on the thread carrying `PtFakeBackend`, in dispatch order.
Quick mode still batches ready changes. Ordinary applies keep the pool, and tape replay keeps the tape schedule.
Run `node blood/concurrency/plugin-test.mjs blood/out/thermite` to check allowed and rejected requests with a loopback
listener, plus interrupted-worker cleanup. `node blood/concurrency/test.mjs blood/out/thermite` checks overlap,
leases, failure partitioning and recovery independently.

**The fake on psychoscript's runtime** (`thermite.PtFakeBackend`, plugintest_box.blood): plugin test against a fake runs its
cases on the runtime with the fake answered in this process, through the runtime's fetch service (`rt.Engine.fetch`,
which psychoscript calls for every request a driver makes). A request to the fake's address, or through it as a proxy
(HTTP_PROXY and the others naming it, as the http plugin sends everything), becomes the request Rust's harness reads
(the request line, and the head Rust's client sends: accept-encoding, user-agent, a default accept, host, the driver's
headers, content-length), is answered by tests/fake.js under the harness (state, log, writes, a lost answer, the write
a crash comes after, which kills the run that made it), and the answer goes back as Rust's harness writes it. Any other
request of a fake's case is refused (`fetch failed: plugin test runs against the fake ...`): nothing of a fake's case
leaves the machine. Rust would send it; no case does. No port is listened on: the address the driver is told is a free
port's, which nothing serves. On a tape the pump answers the fake's runs as before.

**Parity, plugintest 75/75, against the frozen Rust binary** with PsychoScript `ec1dab8`:

- on tapes: every check of a folder, test.json, the modes and their errors, cases whose lock or plan fails;
- on psychoscript's runtime (no tape): `plugin fake` asked by requests (http's, github's, cloudflare's, latitude's
  fakes and the odd ones), and the whole life of a case with every check beside it (schema, plan purity, replace, adopt,
  drift, crash, twice): random, command and build (JSON, text, `--quick`; random's under TMPDIR), http against its fake
  (JSON, text, `--quick`, under TMPDIR), github `named`, `issues.Milestone`, `repos.DeployKey`, latitude
  `networks.Firewall` (and FirewallAssignment), cloudflare `zones.AutoOriginTlsKex`, aws `cloudwatch.LogGroup` and
  `iam.Policy`.

Beyond the cases, the same output as the Rust binary's, by hand (`blood/scripts/plugintest-compare.sh <plugin> [args]`, the two binaries on the same
folder): github's whole suite (Rust 79 s, Blood 221 s), latitude's whole suite (58 s, 108 s), cloudflare `--only zones.`
(62 s, 120 s), aws `--only iam.` (227 s, 128 s). Not run whole: cloudflare's and aws's suites (hundreds of cases each).

**Four previously failing cases [reported on #386](https://github.com/anomalyco/psychoscript/pull/386#issuecomment-7645280168) now pass** and are required by `passing.txt`. The original failures:

- `fake aws: a few requests`: array destructuring fails in plan mode. `export function handle(r, s) { const [x, y] = []; return { state: s } }`
  served by `thermite plugin fake` answers 500 `TypeError: Cannot read properties of undefined (reading 'next')`. (aws's
  fake reaches it on its query protocol's lists; the aws cases above don't.)
- `life file: …` (3): `fs.write(path, content, { mode })` in a driver doesn't leave the file with that mode: the refresh
  after the first apply finds `mode` `0600` where the program declared `0644`.

## What isn't covered, and why

- **Speed.** On the runtime Blood takes about twice Rust's time on github's, latitude's and cloudflare's cases, and less on
  aws's. A benchmark of the host's speed, from the repository's root, with both binaries built:

  ```sh
  export TMPDIR=$PWD/target/tmp && mkdir -p $TMPDIR/bench/plugins && cp -r plugins/aws $TMPDIR/bench/plugins/ && cd $TMPDIR/bench
  time ../../release/thermite plugin test plugins/aws --only cloudwatch.LogGroup         # Rust: 25 s
  time ../../../blood/out/thermite plugin test plugins/aws --only cloudwatch.LogGroup  # Blood: 11 s
  time ../../../blood/out/thermite plugin test plugins/aws --only iam.                 # Blood: 128 s, Rust 227 s
  ```
- **A crash and an apply's order of events** depend on the pump keeping up with the replay. A run Rust made at once
  with others (`--quick`'s parallel apply, a plan's reads and adoptions, which Rust still makes at once) can make calls
  in another order than the tape's: none of the cases here does.
- **The supervisor's output** arrives when the worker ends, not as it goes (43).
- `plugin test --live` is never run by the cases.

## Changes outside this area

- `blood/runtime/run.blood`, `tape.blood`: `rt.Engine.waiting()` (the bridge's area: a backend that isn't the tape
  answers `.None`).
- `blood/thermite/plugin.blood`: components.js prepared at load (the plugins area).
- `blood/parity/parity.mjs`: `requests` cases (`serve`).
- None in Rust: it is frozen.
- `blood/CONTRIBUTING.md`: `find` fails `NotFound` (BLOOD-FINDINGS.md, 42).

## For other modules

```blood
fn thermite.cmd_plugin_fake(folder: str) needs { std.sys.Host, rt.Backend } fails { thermite.Diag }
fn thermite.cmd_plugin_test(folder, live, only: Vec<str>, quick, m) -> jv.Json needs { std.sys.Host, http.HostLookup, tls.Aes, rt.Backend } fails { thermite.Diag }
fn thermite.fake_code(file: str, plugin: str) -> thermite.FakeCode;  fake_handle(code, mut held: FakeHeld, request) -> FakeAnswer;  fake_own;  fake_response;  fake_request
fn thermite.test_settings(text: str) -> thermite.TestSettings fails { thermite.SerdeError }
fn thermite.pt_reaches(folder: str) -> Vec<str>
layer thermite.PtEvents: thermite.Events               // keeps an apply's and a destroy's events
service thermite.PtPlugins { find(hash), keep(plugin) }   // plugins loaded once for plugin test
fn rt.Engine.waiting() -> Option<rt.TapeRun>
```

## Blood findings added

41. `std.os.Libc` can be provided only at a root, so a package's `std.sys.Env` layer can't fall back on the machine's.
42. `str.find` fails `std.NotFound` (CONTRIBUTING.md said `Option<u64>`).
43. A spawned child can't be handed this process's stdout, nor be waited for alongside a signal.
