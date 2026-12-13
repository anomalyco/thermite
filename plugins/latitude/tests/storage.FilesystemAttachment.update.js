// factory: generated. A test that runs it live takes it over: it removes this line and makes the props real (docs/factory.md).
// A case of "thermite plugin test" for latitude.storage.FilesystemAttachment, made up from Latitude.sh's description by scripts/factory.

const latitude = thermite.plugin("./plugins/latitude", {})

const project = latitude.projects.Project("parent-project", { provisioningType: "on_demand" })
const parentFilesystem = latitude.storage.Filesystem("parentfilesystem", {
  "project": project.id,
  "region": "thermite-test",
  "protocols": [
    "nfs3"
  ]
})

const made = latitude.storage.FilesystemAttachment("case", {
  "filesystemId": parentFilesystem.id,
  "serverId": "sv_abcd1234-updated"
})

return { id: made.id }
