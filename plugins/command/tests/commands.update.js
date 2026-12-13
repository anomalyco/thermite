// The program of commands.js after an edit: a command whose props change runs again.

const command = thermite.plugin("./plugins/command", {})

const hello = command.Command("hello", { run: ["echo", "hello again"], triggers: { version: 2 } })

command.Command("marker", {
  run: ["sh", "-c", "echo made again > marker.txt"],
  env: { STAGE: thermite.stage },
  destroy: ["rm", "-f", "marker.txt"],
})

return { said: hello.stdout }
