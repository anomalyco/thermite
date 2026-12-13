# The source area: what the host knows of a file without running it

Rust: `crates/thermite-engine/src/source.rs` (`prepare`), `eval/site.rs` (`Sites::of`), `typescript.rs`
(`erase_types`). Rust does all three with the oxc parser; Blood has none, so this area brings its own: a tokenizer and a
recursive-descent parser for JavaScript and TypeScript with byte spans, written to give oxc's spans, oxc's visit order
and oxc's first error message where the three tools read them.

## What is ported

- **`thermite.prepare`**, all of source.rs: the lock's scan of `thermite.plugin` and `thermite.outputs` literals
  (both arms of a conditional, parentheses, templates without substitutions, top-level constants bound once, D32,
  D33), the nondeterministic calls (`Math.random()`, `Date.now()`, `performance.now()`, `crypto`, `new Date()`,
  `Date()`), relative imports and `E_IMPORT`, every import and export form rewritten to `__t.im(..)` calls and a
  trailing return with every line where it was, `E_SYNTAX` with oxc's message and line, and a .ts file's types
  erased first.
- **`thermite.sites_of`** and **`thermite.Sites.find`**, all of site.rs: branches, loops, switches and `&&`/`||`
  by line and UTF-16 column, what each asks (type, null, compare, text, plain, a constant's text through its name),
  and the line of the last top-level return.
- **`thermite.erase_types`**, all of typescript.rs: annotations, type parameters and arguments, `as`, `satisfies`,
  `!`, `<T>x`, interfaces, type aliases, `declare`, overloads, `this` parameters, class modifiers, index
  signatures, `implements`, `abstract`, `import type`/`export type` and `type` specifiers with their commas;
  `E_TYPESCRIPT` for an enum, a namespace, a module declaration, `import x = require()`, `export =` and parameter
  properties; `E_SYNTAX` for what doesn't parse. The type grammar follows oxc's `ts/types.rs` (function and
  constructor types, conditional, mapped, tuple, template and object types, predicates), and the arrow-function
  decision follows oxc's `arrow.rs`.

## How it was verified

A program outside the repository runs the Rust engine's own functions (`source::prepare`, `typescript::erase_types`,
and `Sites::of` from a copy of site.rs, whose module is private) and writes
`blood/thermite/testdata/prepare-golden.json` (1.9 MB); `blood/scripts/prepdump/` has its source and how to run it.
`source_golden_tests.blood` runs the Blood functions over the same inputs and compares every field: the code (its
SHA-256, with the first differing line reported), plugin sources, output paths, imports, exports, diagnostics (code,
at, message, fix), the sites with their order and the return line, and for TypeScript the erased text or its
diagnostics. What differs goes to `blood/out/prepare-diff.txt`.

- **All 1,249 .js and .ts files** under `examples`, `scenarios` and `plugins` (an entry for `thermite.js`/`.ts`,
  a module for the rest), including the 1.5 MB AWS fake: **0 differ**. Each of the 1,248 .js files is also read as
  TypeScript (`erase_types` must give it back unchanged, or the same error): **0 differ**.
- **608 inline cases** (`testdata/prepare-inline.json`): the sources of source.rs's, typescript.rs's and site.rs's own
  tests, `crates/thermite/tests/typescript.rs`'s programs, 40 syntax errors, every module form, every nondeterministic
  call, literal-constant edge cases, regular expressions against division, ASI, templates, classes, Unicode columns,
  60 hand-written TypeScript programs, 240 truncated or mutated repository files and 180 mutated TypeScript programs:
  **0 differ**.
- Fuzzing beyond what is kept: 700 truncated and mutated JavaScript files (cut points, deleted characters, inserted
  tokens) all agree; of 400 mutated TypeScript programs, 391 agree (below).
- source.rs's and site.rs's unit tests are ported as Blood tests (`source_tests.blood`, 7 tests); typescript.rs's are
  among the inline cases, compared to the Rust output itself.

## What isn't, and why

All of it is ported; what differs is oxc's error reporting on **malformed TypeScript**, where the Blood parser stops
at the first error and oxc recovers, validates modifiers and reorders. The 9 mutated TypeScript programs of 400 that
differ (all already invalid, all `E_SYNTAX` either way or erased by one side only):

- modifier combinations oxc validates and the Blood parser doesn't: `private abstract m()` ("'private' modifier cannot
  be used with 'abstract' modifier."), a decorator on an overload;
- lexer errors oxc drops when its lookahead rewinds (`declare module "` at the end of a file is an ASI error in oxc,
  "Unterminated string" here);
- a dangling decorator at the end of a file (`@de`, `export @de`), a `this` parameter's own separator message;
- statements in `declare module "x" { .. }` cut off at the end of the file (oxc reports the closing brace).

More generally, oxc returns its lexer errors first and keeps recoverable errors that come before a fatal one; the Blood
parser reports the first error it meets, so a file with several errors can name a different one (the repository's
files and every JavaScript fuzz case agree). `sites_of` returns no sites for code that doesn't parse, where oxc
recovers from a few errors (a `const` without initializer) and finds them; such code is `E_SYNTAX` before it runs, so
no decision is ever asked of it. Identifiers: every non-ASCII character but Unicode's spaces and line terminators is
taken as part of an identifier (oxc checks ID_Start/ID_Continue).

## Files

| File | Lines | What |
|---|---:|---|
| `thermite/js_lex.blood` | 743 | the tokenizer: strings and their values, templates, comments, regular expressions on request, `>` joined by the parser, oxc's token names in errors |
| `thermite/js_parse.blood` | 963 | the tree (`thermite.JsNode`, `JN_*` kinds), expressions, patterns, the arrow decision |
| `thermite/js_stmt.blood` | 1063 | statements, functions, classes, import/export, TypeScript declarations and what erasing them takes |
| `thermite/js_type.blood` | 689 | TypeScript's types (oxc's grammar) |
| `thermite/source.blood` | 432 | `prepare` |
| `thermite/site.blood` | 242 | `sites_of`, `Sites.find` |
| `thermite/typescript.blood` | 55 | `is_typescript`, `erase_types` |
| `thermite/source_tests.blood` | 120 | source.rs's and site.rs's tests |
| `thermite/source_golden_tests.blood` | 159 | the golden comparison |
| `thermite/testdata/prepare-inline.json`, `prepare-golden.json` | | the inline cases and the Rust host's answers |
| `scripts/prepdump/` | | the program that writes the golden file |
| `parity/cases/source.json`, `parity/fixtures/source-*.json`, `parity/golden/source/` | | parity cases |

## The checks

```
$ blood check
ok: 510 definitions checked
$ blood test
ok passed=21 failed=0
$ blood test -k "agree with the Rust"      # out/prepare-diff.txt: "0 of 1249 files and 608 inline cases differ"
ok passed=1 failed=0
$ blood build thermite.main -o out/thermite
ok: built thermite.main -> out/thermite
```

## Parity

`node blood/parity/parity.mjs --rust <rust thermite> --only source`: 0/5. The five cases are `thermite lock` over the
scan (a program that doesn't parse, as text and JSON; a plugin source that isn't a literal next to one a constant
stands for; a TypeScript program with a constant source and an imported .ts module; TypeScript with an enum, which the
lock reads no plugin from), recorded from the Rust binary with fixtures that carry a fixed `thermite.lock`. They fail
only because `thermite lock` is still a stub (`stubs_project.blood`, another area's): they are what the lock's port
is held to once it calls `thermite.prepare`. The whole harness: 17/24, as before plus these five.

## Blood findings added

- **9.** A name before `{` in an `if` condition is read as a struct literal (`if s.byte(i) == quote { .. }`), with the
  error at the end of the enclosing block. Workaround: the name on the left.
- **10.** `test` is reserved everywhere, as `namespace` is. Workaround: another name.

## What other modules call

```blood
copy enum thermite.FileKind { Entry, Module }
struct thermite.Prepared { code: str, plugin_sources: Vec<str>, output_paths: Vec<str>, imports: Vec<str>, exports: Vec<str>, diagnostics: Vec<thermite.Diag> }
fn thermite.prepare(source: str, file: str, kind: thermite.FileKind) -> thermite.Prepared

@derive(Eq) copy enum thermite.Construct { Branch, Loop, Switch, Logical }
@derive(Eq) copy enum thermite.Question { Type, Null, Compare, Text, Plain }
@derive(Eq) copy struct thermite.Site { construct: thermite.Construct, question: thermite.Question }
struct thermite.Sites { lines: Vec<u64>, columns: Vec<u64>, sites: Vec<thermite.Site>, returns: Option<u64> }
fn thermite.sites_of(code: str) -> thermite.Sites                    // Rust: Sites::of; run it on prepared code
fn thermite.Sites.find(s: thermite.Sites, line: u64, column: u64, logical: bool) -> Option<thermite.Site>

fn thermite.is_typescript(file: str) -> bool
struct thermite.TsRefused { diagnostics: Vec<thermite.Diag> }
fn thermite.erase_types(source: str, file: str) -> str fails { thermite.TsRefused }   // Rust: Result<String, Vec<Diagnostic>>

fn thermite.js_line_of(source: str, offset: u64) -> u64            // the 1-based line of a byte offset
```

The parser itself (`thermite.js_new(src, ts)`, `thermite.js_program(mut p) -> u64 fails { thermite.JsErr }`, the
`thermite.JsNode` tree in `p.nodes`) is there for whatever else needs to read JavaScript without running it (the
plugin loader's check of components.js and a fake's imports use `prepare` as Rust does). Every public name is
`thermite.js_*`, `thermite.Js*`, `thermite.JN_*`, `thermite.JT_*`, `thermite.Source*`, `thermite.Site*`.

## For the merge

No stub of mine to drop: this area added no command. `thermite lock` (`stubs_project.blood`), the plan's passes and the
plugin loader call `thermite.prepare` where Rust calls `source::prepare`, and the eval host calls `thermite.sites_of`
on a module's prepared code where Rust calls `Sites::of`. Nothing outside the files above was edited except
BLOOD-FINDINGS.md (appended) and the source area's parity files.
