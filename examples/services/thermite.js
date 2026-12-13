// A stack in several files: what it declares comes from a list that is read at plan.
//
//   thermite lock
//   thermite plan --stage dev       a password and an env file per service, then a command
//   thermite apply --stage dev
//   thermite apply --stage prod     a stage is a copy of its own: other passwords, other files, a state of its own
//
// Add a service to services.json and the next plan shows its password and its file.

import { command, file } from "./plugins.js"
import { service } from "./service.js"

// A read runs during plan, for real. The list is known before anything is created, so a loop over it is plain
// JavaScript and the plan shows every resource.
const services = JSON.parse(file.getFile({ path: "services.json" }).content)

const logLevel = thermite.stage === "prod" ? "warn" : "debug"
const envs = services.map(({ name, port }) => service(name, { port, logLevel }))

// An effect: a command that runs at apply, when it is created and again when a prop changes. It never runs during
// a plan. "dependsOn" orders it after the files it reads: their paths are known at plan, and a value that is known
// orders nothing until psychoscript has labels.
const check = command.Command("check", {
  run: ["sh", "-c", 'cat "$@" | grep -c "^DATABASE_URL="', "check", ...envs.map((env) => env.path)],
}, { dependsOn: envs })

return { services: services.map((entry) => entry.name), configured: check.stdout }
