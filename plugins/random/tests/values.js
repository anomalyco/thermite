// A case of "thermite plugin test": a random value of every type. There is no API: a value is made once, in the
// host, and lives in state.

const random = thermite.plugin("./plugins/random", {})

const id = random.Id("id", { byteLength: 8, prefix: "t-" })
const text = random.String("text", { length: 12, special: false })
random.Password("password", { length: 24, overrideSpecial: "-_" })
random.Uuid("uuid", { keepers: { rotated: 1 } })
const roll = random.Integer("roll", { min: 1, max: 6 })

return { id: id.hex, text: text.result, roll: roll.result }
