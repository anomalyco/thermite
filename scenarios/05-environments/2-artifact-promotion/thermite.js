// Build once in dev; staging and prod take the exact artifact the stage before them deployed.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })

// The stage this one promotes from. dev has none: it builds.
const before = { staging: "dev", prod: "staging" }[thermite.stage]

let artifact
if (before === undefined) {
  const build = aws.build.Build("site", {
    cwd: "./site",
    command: ["npm", "run", "build"],
    inputs: [thermite.asset("./site").hash], // no stage in the inputs: the bytes are the same for every stage
    output: "dist",
  })
  artifact = { files: build.output, hash: build.hash }
} else {
  // Another stage of this same stack. The plan pins the two outputs it uses, so a promotion is a reviewed diff of
  // one hash, and a plan made before the earlier stage moved is stale.
  const tested = thermite.outputs(".", { stage: before })
  artifact = { files: tested.artifact, hash: tested.hash }
}

const bucket = aws.s3.Bucket("site", { website: true })
aws.s3.Sync("upload", { bucket: bucket.name, source: artifact.files, prefix: "" })
aws.command.Command("purge-cdn", { run: ["purge", "/*"], triggers: [artifact.hash] })

return { artifact: artifact.files, hash: artifact.hash }
