// The stack another stack builds on. Its outputs are what it returns.
//
// A project with two stacks: run "thermite lock" once, in examples/stacks, and then each stack from its own
// directory, this one first:
//
//   cd shared && thermite apply --stage dev
//   cd ../app && thermite apply --stage dev

const random = thermite.plugin("thermite:random", {})

const deployment = random.Id("deployment", { byteLength: 4 })
const token = random.Password("token", { length: 40, special: false })

// An output may be a secret: the other stack gets a handle.
return { deployment: deployment.hex, token: token.result }
