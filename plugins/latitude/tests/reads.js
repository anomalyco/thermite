// A case of "thermite plugin test" for the reads of what Latitude.sh only reads: the plans a server or a machine can be,
// the sites, the operating systems, the team and its roles, what a program looks up before it declares anything. A tag
// takes what they say, so the reads run before it. It costs nothing, and scripts/latitude/live.sh runs it against
// Latitude.sh itself.

const latitude = thermite.plugin("./plugins/latitude", {})

const team = latitude.team.getTeam({})
const profile = latitude.team.getUserProfile({})
const plans = latitude.plans.findPlans({})
const regions = latitude.regions.findRegions({})
const ips = latitude.ips.findIps({})
const roles = latitude.team.findRoles({})
const apps = latitude.marketplace.findApps({})
// Each read of one, by the ID of the first its list has, as getX and as findX.
const plan = plans.length === 0 ? null : latitude.plans.getPlan({ id: plans[0].id })
const region = regions.length === 0 ? null : latitude.regions.getRegion({ id: regions[0].id })
const ones = {
  plan: plans.length === 0 ? null : latitude.plans.findPlan({ id: plans[0].id }).id,
  region: regions.length === 0 ? null : latitude.regions.findRegion({ id: regions[0].id }).id,
  ip: ips.length === 0 ? null : latitude.ips.getIp({ id: ips[0].id }).address,
  ipFound: ips.length === 0 ? null : latitude.ips.findIp({ id: ips[0].id }).id,
  role: roles.length === 0 ? null : latitude.team.getRole({ id: roles[0].id }).name,
  roleFound: roles.length === 0 ? null : latitude.team.findRole({ id: roles[0].id }).id,
  app: apps.length === 0 ? null : latitude.marketplace.getApp({ id: apps[0].id }).id,
  appFound: apps.length === 0 ? null : latitude.marketplace.findApp({ id: apps[0].id }).id,
}

const counts = {
  systems: latitude.plans.findOperatingSystems({}).length,
  machines: latitude.plans.findVirtualMachinePlans({}).length,
  storage: latitude.plans.findStoragePlans({}).length,
  kubernetes: latitude.plans.findKubernetesPlans({}).length,
  databases: latitude.plans.findDatabasePlans({}).length,
  bandwidth: latitude.plans.findBandwidthPlans({}).length,
  ips: ips.length,
  roles: roles.length,
  apps: apps.length,
  versions: latitude.kubernetes.findVersions({}).length,
  sites: latitude.kubernetes.findSites({}).length,
  models: latitude.inference.findModels({}).length,
  teams: latitude.team.findTeams({}).length,
}

const tag = latitude.team.Tag("reads", {
  name: "thermite-test-reads",
  color: "#00aa00",
  description: `${team.slug}: ${plans.length} plans, ${regions.length} regions, ${counts.systems} operating systems`,
})

return { tag: tag.id, team: team.slug, profile: profile.id, plan: plan === null ? null : plan.slug, region: region === null ? null : region.slug, ...ones, ...counts }
