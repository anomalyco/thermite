// A decision the plan can't make yet: what the program declares depends on what a command finds on this machine.
//
//   thermite lock
//   thermite plan --stage dev       the plan is incomplete: it stops at the "if" and previews both ways on
//   thermite apply --stage dev      runs the command, takes the branch that happened and goes on

const command = thermite.plugin("thermite:command", {})
const file = thermite.plugin("thermite:file", {})

const docker = command.Command("docker", {
  run: ["sh", "-c", "command -v docker >/dev/null && echo yes || echo no"],
})

// What the command printed is known after apply, and an "if" needs it now. The evaluation stops here: a cut. The
// plan shows what comes before it, and a preview of what each answer would add. Apply goes past the cut on its
// own when what happens is one of the previews, because that was shown and approved.
if (docker.stdout === "yes") {
  file.File("compose", { path: "out/compose.yaml", content: "services:\n  app:\n    image: app\n" })
} else {
  file.File("unit", { path: "out/app.service", content: "[Service]\nExecStart=/usr/local/bin/app\n" })
}

return { docker: docker.stdout }
