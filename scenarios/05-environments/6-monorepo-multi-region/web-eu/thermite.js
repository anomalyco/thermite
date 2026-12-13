// The eu market: one stack, one region, the shared constructor.
import { makeWeb } from "../shared/web.js"

const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "eu-west-1" })
const web = makeWeb("web", { aws, market: "eu" })
return { vpcId: web.vpcId }
