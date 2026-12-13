// The us market: one stack, one region, the shared constructor.
import { makeWeb } from "../shared/web.js"

const aws = thermite.plugin("../plugins/fake", { account: "111111111111", region: "us-east-1" })
const web = makeWeb("web", { aws, market: "us" })
return { vpcId: web.vpcId }
