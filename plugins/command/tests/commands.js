// A case of "thermite plugin test": commands that run as part of a deploy, on this machine. A command is an
// effect: it runs when it is made and when a prop changes, and a crash makes it run again, so each is safe to run
// twice.

const command = thermite.plugin("./plugins/command", {})

const hello = command.Command("hello", { run: ["echo", "hello"], triggers: { version: 1 } })

command.Command("marker", {
  run: ["sh", "-c", "echo made > marker.txt"],
  env: { STAGE: thermite.stage },
  destroy: ["rm", "-f", "marker.txt"],
})

return { said: hello.stdout }
