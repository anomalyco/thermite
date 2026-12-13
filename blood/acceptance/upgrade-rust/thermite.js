const box = thermite.plugin("http://127.0.0.1:38471/box.tgz", { sample: thermite.secret("sample") })
box.Box("one", { name: "blue" })
