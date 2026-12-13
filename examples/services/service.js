import { file, random } from "./plugins.js"

// One service: a database password, and the env file that holds it. What is declared in here is keyed under the
// service's name: random.Password:api/db, file.File:api/env.
export function service(name, { port, logLevel }) {
  return thermite.component(name, () => {
    // A password is a secret. The program holds a handle and never the characters; a string built around a handle
    // is a secret too, and goes where a prop accepts one. The plan and state show a fingerprint.
    const password = random.Password("db", { length: 32, special: false })
    return file.File("env", {
      path: `out/${thermite.stage}/${name}.env`,
      content: `PORT=${port}\nLOG_LEVEL=${logLevel}\nDATABASE_URL=postgres://${name}:${password.result}@localhost/${name}\n`,
      mode: "0600",
    })
  })
}
