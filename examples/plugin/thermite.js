// A plugin of the project's own: a folder in the repository, named by its path.
//
//   thermite lock                   pins plugins/dotenv by the hash of its files. Run it again after editing them
//   thermite apply --stage dev      writes out/app.env through the plugin's driver
//   thermite refresh --stage dev    reads the file back through the plugin and reports a value someone edited

const dotenv = thermite.plugin("./plugins/dotenv", {})
const random = thermite.plugin("thermite:random", {})

const session = random.Password("session", { length: 48, special: false })

const app = dotenv.File("app", {
  path: "out/app.env",
  values: {
    PORT: "8080",
    LOG_LEVEL: thermite.stage === "prod" ? "warn" : "debug",
    SESSION_SECRET: session.result,
  },
})

return { env: app.path, keys: app.keys }
