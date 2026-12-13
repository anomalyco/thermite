#!/usr/bin/env node
// node blood/scripts/scaffold_fixture.mjs [path/to/cloudflare-openapi.json]
// Rebuild parity/fixtures/scaffold.json and parity/cases/scaffold.json offline.
// Without an explicit description, reuse the trimmed Cloudflare data in the fixture.
// Run fetch_cases.mjs afterwards if shop.json changes.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"

const here = dirname(new URL(import.meta.url).pathname)
const fixturePath = join(here, "../parity/fixtures/scaffold.json")
const casesPath = join(here, "../parity/cases/scaffold.json")

const ref = ($ref) => ({ $ref })
const json = (schema) => ({ content: { "application/json": { schema } } })
const answer = (schema) => ({ 200: { description: "ok", ...json(schema) } })

// Widgets the API names, made by a POST and changed by a PATCH, and policies the client names.
const widget = {
  type: "object",
  required: ["id", "name"],
  properties: {
    id: { type: "integer", readOnly: true },
    name: { type: "string" },
    size: { type: "string", enum: ["small", "large"] },
    region: { type: "string" },
    tags: { type: "array", items: { type: "string" } },
    limits: { type: "object", required: ["cpu"], properties: { cpu: { type: "integer" }, memory: { type: "integer" } } },
    created_at: { type: "string" },
  },
}
const policy = { type: "object", properties: { name: { type: "string" }, rule: { type: "string" }, version: { type: "integer" } } }
const shop = {
  openapi: "3.0.3",
  info: { title: "Shop", version: "1" },
  servers: [{ url: "https://api.shop.example/v1" }],
  components: { schemas: { Widget: widget } },
  paths: {
    "/widgets": {
      get: { responses: answer({ type: "array", items: ref("#/components/schemas/Widget") }) },
      post: {
        requestBody: json({
          type: "object",
          required: ["name", "limits"],
          properties: {
            name: { type: "string" },
            size: { type: "string", enum: ["small", "large"] },
            region: { type: "string" },
            tags: { type: "array", items: { type: "string" } },
            limits: ref("#/components/schemas/Widget/properties/limits"),
          },
        }),
        responses: answer(ref("#/components/schemas/Widget")),
      },
    },
    "/widgets/{widget_id}": {
      get: { responses: answer(ref("#/components/schemas/Widget")) },
      patch: {
        requestBody: json({ type: "object", properties: { name: { type: "string" }, size: { type: "string" }, tags: { type: "array" }, limits: { type: "object" } } }),
        responses: answer(ref("#/components/schemas/Widget")),
      },
      delete: { responses: { 204: { description: "gone" } } },
    },
    "/projects/{project}/policies/{name}": {
      get: { responses: answer(policy) },
      put: { requestBody: json({ type: "object", required: ["rule"], properties: { rule: { type: "string" } } }), responses: answer(policy) },
      delete: { responses: { 204: { description: "gone" } } },
    },
    "/status": { get: { responses: { 200: { description: "ok" } } } },
  },
}

// API key, recursive references and allOf.
const unit = {
  openapi: "3.0.3",
  servers: [{ url: "https://api.example.com/v1" }],
  components: {
    securitySchemes: { key: { type: "apiKey", in: "header", name: "X-Api-Key" } },
    schemas: {
      Widget: {
        type: "object",
        required: ["id", "name"],
        properties: {
          id: { type: "string", readOnly: true },
          name: { type: "string" },
          size: { type: "string", enum: ["small", "large"] },
          tags: { type: "array", items: { type: "string" } },
          limits: { type: "object", properties: { cpu: { type: "integer" } }, required: ["cpu"] },
          labels: { type: "object", additionalProperties: { type: "string" } },
          created_at: { type: "string" },
          parent: ref("#/components/schemas/Widget"),
        },
      },
      NewWidget: {
        allOf: [
          { type: "object", required: ["name"], properties: { name: { type: "string" }, region: { type: "string" }, key: { type: "string", format: "password" } } },
          { type: "object", properties: { size: { type: "string", enum: ["small", "large"] }, tags: { type: "array", items: { type: "string" } }, limits: ref("#/components/schemas/Widget/properties/limits") } },
        ],
      },
    },
  },
  paths: {
    "/widgets": {
      get: { responses: { 200: { description: "ok" } } },
      post: { requestBody: json(ref("#/components/schemas/NewWidget")), responses: { 201: json(ref("#/components/schemas/Widget")) } },
    },
    "/widgets/{widget_id}": {
      get: { responses: { 200: json(ref("#/components/schemas/Widget")) } },
      patch: { requestBody: json({ type: "object", properties: { name: { type: "string" }, size: { type: "string" }, tags: { type: "array" } } }), responses: {} },
      delete: { responses: {} },
    },
    "/projects/{project}/policies/{name}": {
      get: { responses: { 200: json({ type: "object", properties: { name: { type: "string" }, rule: { type: "string" }, version: { type: "integer" } } }) } },
      put: { requestBody: json({ type: "object", required: ["rule"], properties: { rule: { type: "string" } } }), responses: {} },
    },
    "/status": { get: { responses: {} } },
  },
}

// The forms of a oneOf say different things of one field, and an example is used when it fits.
const form = (id, value) => ({ type: "object", required: ["id"], properties: { id: { type: "string", enum: [id] }, value } })
const rules = {
  openapi: "3.0.3",
  paths: {
    "/rules": {
      post: {
        requestBody: json({
          type: "object",
          required: ["actions", "enabled", "name"],
          properties: {
            name: { type: "string", example: "my-rule" },
            enabled: { type: "boolean", example: "false" },
            actions: {
              type: "array",
              example: [{ id: "cache", value: 60 }],
              items: { oneOf: [form("https", { type: "string", enum: ["on", "off"] }), form("cache", { type: "integer" })] },
            },
          },
        }),
        responses: {},
      },
    },
    "/rules/{rule_id}": { get: { responses: { 200: json({ type: "object", properties: { id: { type: "string" } } }) } } },
  },
}

// Every other branch: an envelope, a bearer and a key together, 3.1 type lists, a $ref into an array, an example that
// does not fit, a minimum, a nested required object, an enum merged, two collections of one name, a path item that is a
// $ref, a PUT that updates, a delete and a list.
const wide = {
  openapi: "3.1.0",
  servers: [{ url: "ftp://nowhere.example" }],
  components: {
    securitySchemes: {
      session: { type: "apiKey", in: "cookie", name: "sid" },
      token: { type: "apiKey", in: "header", name: "X-Auth-Token" },
      login: ref("#/components/securitySchemes/real"),
      real: { type: "http", scheme: "bearer" },
    },
    parameters: [{ name: "id", in: "path" }],
    pathItems: {
      Shared: {
        get: { responses: { 200: json({ type: "object", properties: { result: { type: "object", properties: { uid: { type: "number" }, label: { type: ["string", "null"] }, note: { type: "string", example: "hi" } } }, success: { type: "boolean" } } }) } },
      },
    },
    schemas: {
      Hook: {
        type: "object",
        required: ["url"],
        properties: {
          url: { type: "string", example: "https://example.com/hook" },
          events: { type: "array", items: { type: "string", enum: ["push", "pull"] } },
          secret: { type: "string", format: "password" },
          active: { type: "boolean" },
          retries: { type: "integer", minimum: 3 },
          config: { type: "object", required: ["content_type"], properties: { content_type: { type: "string" }, insecure: { type: "boolean" } } },
          meta: { type: "object", additionalProperties: { type: "object", properties: { a: { type: "string" } } } },
          loose: { type: "object" },
          either: { anyOf: [{ type: "string", enum: ["a"] }, { type: "string", enum: ["b"] }] },
          mixed: { oneOf: [{ type: "string" }, { type: "integer" }] },
          nullable: { type: ["null", "number"] },
          deep: { allOf: [{ properties: { x: { type: "string" } } }, { required: ["x"] }] },
          selfie: ref("#/components/schemas/Hook"),
          nothing: {},
        },
      },
      Address: {
        type: "object",
        required: ["id", "street"],
        properties: { id: { type: "integer", readOnly: true }, street: { type: "string" }, kind: { type: "string", enum: ["home", "work"] }, geo: { type: "object", required: ["lat", "lng"], properties: { lat: { type: "number" }, lng: { type: "number" } } } },
      },
    },
  },
  paths: {
    "/repos/{owner}/{repo}/hooks": {
      get: { responses: { 200: json({ type: "array", items: ref("#/components/schemas/Hook") }) } },
      post: { requestBody: json(ref("#/components/schemas/Hook")), responses: { 201: json({ type: "object", properties: { data: ref("#/components/schemas/Hook"), ok: { type: "boolean" } } }) } },
    },
    "/repos/{owner}/{repo}/hooks/{hook_id}": {
      get: { responses: { 200: json({ type: "object", properties: { data: ref("#/components/schemas/Hook"), ok: { type: "boolean" } } }) } },
      put: { requestBody: json({ type: "object", properties: { url: { type: "string" }, active: { type: "boolean" } } }), responses: {} },
      patch: { requestBody: json({ type: "object", properties: { events: { type: "array" } } }), responses: {} },
      delete: { responses: {} },
    },
    "/orgs/{org}/hooks": { post: { requestBody: json(ref("#/components/schemas/Hook")), responses: {} } },
    "/orgs/{org}/hooks/{hook_id}": {
      get: { responses: { 200: json(ref("#/components/schemas/Hook")) } },
      delete: { responses: {} },
    },
    "/addresses": { get: { responses: {} }, post: { requestBody: json(ref("#/components/schemas/Address")), responses: { 201: json(ref("#/components/schemas/Address")) } } },
    "/addresses/{address_id}": { get: { responses: { 200: json(ref("#/components/schemas/Address")) } }, put: { requestBody: json({ type: "object", properties: { street: { type: "string" } } }), responses: {} } },
    "/shared/{uid}": ref("#/components/pathItems/Shared"),
    "/shared": { post: { requestBody: json({ type: "object", required: ["label"], properties: { label: { type: "string" } } }), responses: {} } },
    "/status/{id}": { get: { responses: { 200: json({ type: "object", properties: { id: { type: "string" } } }) } }, put: { requestBody: json({ type: "object", properties: { v: { type: "string" } } }), responses: {} } },
    "/{only}": { get: { responses: {} } },
    "/loose/{id}": { get: { responses: { 200: json(ref("#/components/nowhere")) } }, put: { requestBody: { content: { "text/plain": { schema: { type: "string" } } } } } },
  },
}

// A description with a bearer token only, and one with a key header only.
const bearer = { openapi: "3.0.0", servers: [{ url: "http://localhost:8080" }], components: { securitySchemes: { b: { type: "http", scheme: "bearer" } } }, paths: { "/things": { post: { requestBody: json({ type: "object", required: ["name"], properties: { name: { type: "string" } } }), responses: {} } }, "/things/{id}": { get: { responses: { 200: json({ type: "object", properties: { id: { type: "string" }, name: { type: "string" } } }) } } } } }
const keyed = { ...bearer, components: { securitySchemes: { k: { type: "apiKey", in: "header", name: "Api-Key" } } } }

// Text and numbers as they are written: non-ASCII names, escapes, floats and integers past an i64.
const odd = {
  openapi: "3.0.3",
  paths: {
    "/café": { post: { requestBody: json({ type: "object", required: ["naïve", "quote", "n1", "n2", "n3", "n4", "n5", "n6", "e", "list"], properties: { "naïve": { type: "string", example: "d\u00e9j\u00e0 vu \ud83d\ude00" }, quote: { type: "string", example: "a\"b\\c\n\t\u0001" }, n1: { type: "number", minimum: 1.5 }, n2: { type: "integer", minimum: 1e3 }, n3: { type: "integer", minimum: -0 }, n4: { type: "integer", minimum: 18446744073709551615 }, n5: { type: "number", example: 0.1 }, n6: { type: "number", minimum: 100000000000000000000 }, e: { type: "string", enum: ["tab\there", "é"] }, list: { type: "array", example: [1, 2.50, "x", null, { a: [] }] } } }), responses: {} } },
    "/café/{id}": { get: { responses: { 200: json({ type: "object", properties: { id: { type: "string" } } }) } } },
    "/résumés/{rid}": { get: { responses: {} }, put: { requestBody: json({ type: "object", required: ["a~b"], properties: { "a~b": { type: "string" }, "c/d": { type: "string" } } }), responses: {} } },
    "/a~b/c/{id}": { get: { responses: {} }, put: { requestBody: json({ type: "object" }), responses: {} } },
  },
}

const files = {
  "shop.json": JSON.stringify(shop),
  "unit.json": JSON.stringify(unit),
  "rules.json": JSON.stringify(rules),
  "wide.json": JSON.stringify(wide, null, 2),
  "odd.json": JSON.stringify(odd),
  "bom.json": "\ufeff" + JSON.stringify(shop),
  "trailing.json": JSON.stringify(shop) + " x",
  "blocked/plugins": "a file where the folder of plugins would be\n",
  "bearer.json": JSON.stringify(bearer),
  "keyed.json": JSON.stringify(keyed),
  "swagger.json": JSON.stringify({ swagger: "2.0", paths: {} }),
  "no-version.json": JSON.stringify({ paths: {} }),
  "no-paths.json": JSON.stringify({ openapi: "3.1.0" }),
  "paths-array.json": JSON.stringify({ openapi: "3.0.1", paths: [] }),
  "no-resources.json": JSON.stringify({ openapi: "3.0.0", paths: { "/status": { get: { responses: {} } } } }),
  "array.json": "[1, 2]",
  "broken.json": '{ "openapi": "3.0.0", "paths": { ',
  "yaml.yaml": "openapi: 3.0.0\npaths: {}\n",
  "empty.json": "",
  "sub/keep.txt": "a directory\n",
}

// A trimmed copy of Cloudflare's own description: the paths a few resources are made of and the schemas they reach.
const source = process.argv[2]
if (source !== undefined) {
  const full = JSON.parse(readFileSync(source, "utf8"))
  const keep = (path) => ["/r2/buckets", "/dns_records", "/secrets_store/stores"].some((part) => path.includes(part))
  const paths = Object.fromEntries(Object.entries(full.paths).filter(([path]) => keep(path)))
  const seen = new Set()
  const walk = (node) => {
    if (Array.isArray(node)) return node.forEach(walk)
    if (node === null || typeof node !== "object") return
    for (const [key, value] of Object.entries(node)) {
      if (key === "$ref" && typeof value === "string" && !seen.has(value)) {
        seen.add(value)
        const target = value.slice(2).split("/").map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~")).reduce((at, part) => at?.[part], full)
        // Keep the target where the description has it.
        const parts = value.slice(2).split("/").map((part) => part.replaceAll("~1", "/").replaceAll("~0", "~"))
        let into = (kept.components ??= {})
        for (const part of parts.slice(1, -1)) into = into[part] ??= {}
        into[parts.at(-1)] = target
        walk(target)
      } else walk(value)
    }
  }
  const kept = { openapi: full.openapi, info: { title: "Cloudflare API (trimmed)", version: full.info?.version ?? "1" }, servers: full.servers, paths }
  walk(paths)
  if (full.components?.securitySchemes) (kept.components ??= {}).securitySchemes = full.components.securitySchemes
  files["cloudflare.json"] = JSON.stringify(kept)
} else {
  files["cloudflare.json"] = JSON.parse(readFileSync(fixturePath, "utf8")).files["cloudflare.json"]
}

if (!files["cloudflare.json"]) throw new Error("Pass the Cloudflare OpenAPI JSON path to restore the trimmed fixture")
writeFileSync(fixturePath, JSON.stringify({ about: "OpenAPI descriptions for thermite plugin new, as files of an empty project (blood/scripts/scaffold_fixture.mjs writes this file).", files }, null, 1) + "\n")

const files_of = ["plugins"]
const run = (name, args, extra = {}) => ({ area: "scaffold", name, fixture: "scaffold", args, files: files_of, ...extra })
const cases = [
  run("shop", ["plugin", "new", "shop", "--from", "shop.json", "--json"]),
  run("shop human", ["plugin", "new", "shop", "--from", "shop.json"]),
  run("widgets", ["plugin", "new", "widgets", "--from", "unit.json", "--json"]),
  run("widgets only projects", ["plugin", "new", "widgets", "--from", "unit.json", "--only", "/projects", "--json"]),
  run("widgets only two", ["plugin", "new", "widgets", "--from", "unit.json", "--only", "/projects", "--only", "/widgets", "--json"]),
  run("rules", ["plugin", "new", "rules", "--from", "rules.json", "--json"]),
  run("wide", ["plugin", "new", "wide", "--from", "wide.json", "--json"]),
  run("wide hooks only", ["plugin", "new", "hooks", "--from", "wide.json", "--only", "hooks", "--json"]),
  run("bearer", ["plugin", "new", "bearer", "--from", "bearer.json", "--json"]),
  run("keyed", ["plugin", "new", "keyed", "--from", "keyed.json", "--json"]),
  run("odd text and numbers", ["plugin", "new", "odd", "--from", "odd.json", "--json"]),
  run("odd only accents", ["plugin", "new", "odd", "--from", "odd.json", "--only", "sum", "--json"]),
  run("byte order mark", ["plugin", "new", "shop", "--from", "bom.json", "--json"]),
  run("text after the json", ["plugin", "new", "shop", "--from", "trailing.json", "--json"]),
  run("plugins is a file", ["plugin", "new", "shop", "--from", "../shop.json", "--dir", "blocked", "--json"]),
  run("cloudflare", ["plugin", "new", "cf", "--from", "cloudflare.json", "--json"]),
  run("cloudflare r2", ["plugin", "new", "r2", "--from", "cloudflare.json", "--only", "/r2/buckets", "--json"]),
  run("cloudflare dns", ["plugin", "new", "dns", "--from", "cloudflare.json", "--only", "dns_records", "--json"]),
  run("from a subdirectory", ["plugin", "new", "shop", "--from", "../shop.json", "--json"], { cwd: "sub", files: ["sub/plugins"] }),
  run("dir flag", ["plugin", "new", "shop", "--from", "../shop.json", "--dir", "sub", "--json"], { files: ["sub/plugins"] }),
  run("file not there", ["plugin", "new", "shop", "--from", "nowhere.json", "--json"]),
  run("file not there human", ["plugin", "new", "shop", "--from", "nowhere.json"]),
  run("from is a directory", ["plugin", "new", "shop", "--from", "sub", "--json"]),
  run("not json", ["plugin", "new", "shop", "--from", "broken.json", "--json"]),
  run("yaml", ["plugin", "new", "shop", "--from", "yaml.yaml", "--json"]),
  run("empty file", ["plugin", "new", "shop", "--from", "empty.json", "--json"]),
  run("json array", ["plugin", "new", "shop", "--from", "array.json", "--json"]),
  run("swagger 2", ["plugin", "new", "shop", "--from", "swagger.json", "--json"]),
  run("no openapi field", ["plugin", "new", "shop", "--from", "no-version.json", "--json"]),
  run("no paths", ["plugin", "new", "shop", "--from", "no-paths.json", "--json"]),
  run("paths is an array", ["plugin", "new", "shop", "--from", "paths-array.json", "--json"]),
  run("no resources", ["plugin", "new", "shop", "--from", "no-resources.json", "--json"]),
  run("no resources human", ["plugin", "new", "shop", "--from", "no-resources.json"]),
  run("only matches nothing", ["plugin", "new", "shop", "--from", "shop.json", "--only", "/nowhere", "--json"]),
  run("name taken", ["plugin", "new", "shop", "--from", "shop.json", "--json"], { setup: [["plugin", "new", "shop", "--from", "shop.json", "--json"]] }),
  run("name taken before the file is read", ["plugin", "new", "shop", "--from", "nowhere.json", "--json"], { setup: [["plugin", "new", "shop", "--from", "shop.json", "--json"]] }),
  run("name with capitals", ["plugin", "new", "Shop", "--from", "shop.json", "--json"]),
  run("name with a dash", ["plugin", "new", "my-shop", "--from", "shop.json", "--json"]),
  run("name starting with a digit", ["plugin", "new", "9shop", "--from", "shop.json", "--json"]),
  run("name with a quote", ["plugin", "new", 'sh"op', "--from", "shop.json", "--json"]),
  run("name with an accent", ["plugin", "new", "café", "--from", "shop.json", "--json"]),
  run("only empty text", ["plugin", "new", "shop", "--from", "shop.json", "--only", "", "--json"]),
  run("dir that is not there", ["plugin", "new", "shop", "--from", "shop.json", "--dir", "nowhere", "--json"]),
  run("name with a slash", ["plugin", "new", "a/b", "--from", "shop.json"]),
  run("name with an underscore and digits", ["plugin", "new", "shop_2", "--from", "shop.json", "--json"]),
  run("no from", ["plugin", "new", "shop"]),
  run("empty from", ["plugin", "new", "shop", "--from", "", "--json"]),
]
writeFileSync(casesPath, JSON.stringify(cases, null, 1) + "\n")