// The smallest program: a random name, and a file that greets it.
//
//   thermite lock                   pins the two plugins. The first run makes the project's ID
//   thermite plan --stage dev       two creates. The file's content waits for the name
//   thermite apply --stage dev      makes the name, then writes out/hello.txt
//   thermite destroy --stage dev    deletes the file and forgets the name

const random = thermite.plugin("thermite:random", {})
const file = thermite.plugin("thermite:file", {})

// Made once, at the first apply, and kept in state. Every later plan knows it.
const pet = random.Id("pet", { byteLength: 4 })

const greeting = file.File("greeting", {
  path: "out/hello.txt",
  content: `hello, ${pet.hex}\n`,
})

// What the entry file returns is the stack's outputs.
return { greeting: greeting.path, pet: pet.hex }
