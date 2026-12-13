// A stack that uses another stack's outputs.

const file = thermite.plugin("thermite:file", {})

// What ../shared returned at its last apply, for the same stage. The values are known at plan, and the plan pins
// each one this program uses: if one changes before the apply, the plan is stale.
const shared = thermite.outputs("../shared", { stage: thermite.stage })

const config = file.File("config", {
  path: "out/config.env",
  content: `DEPLOYMENT=${shared.deployment}\nTOKEN=${shared.token}\n`,
  mode: "0600",
})

return { config: config.path }
