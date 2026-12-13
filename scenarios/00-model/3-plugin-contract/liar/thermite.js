// A plugin that only exports components, used with an instance of another plugin.
const aws = thermite.plugin("./plugins/fake", { account: "111111111111", region: "us-east-1" })
const site = thermite.plugin("./plugins/site")

const docs = site.StaticSite("docs", { aws, domain: "docs.shop.example", source: thermite.asset("./public") })
const blog = site.StaticSite("blog", { aws, domain: "blog.shop.example", source: thermite.asset("./public") })

// This type's plan() promises an output its driver doesn't deliver.
aws.test.Liar("liar", { value: "promised" })

return { docs: docs.url, blog: blog.url }
