// A fake of Latitude.sh's API for "thermite plugin test": every type the factory generated (scripts/factory), from
// its table, kept in memory, and what Latitude.sh only reads (plans, regions, operating systems...), from the examples
// of its API description, which the factory writes into the seeds below. It answers as the description says: resources
// in the JSON:API envelope, lists a page at a time by page[number] and page[size], and errors as error objects. It is
// generated with the plugin from the description alone, and nobody has compared it with the API itself: what a first
// live run finds is a patch of the generated layer, which changes the plugin and this fake together.
//
// handle() gets one request, { method, path, query, headers, body }, and what the fake holds, and returns
// { status, body, state }. It is pure: what it remembers is the state it hands back, with the calls it answered. GET
// /__state gives what it holds and POST /__state changes it: what a test does by hand.

const TEAM = { id: "team_0thermitefake", type: "teams", attributes: { name: "Thermite's fake", slug: "thermite-fake" } }
const USER = { id: "user_0thermitefake", type: "users", attributes: { email: "fake@thermite.test" } }

const refused = (state, status, code, title, detail) => ({ status, body: { errors: [{ code, status: String(status), title, detail }] }, state })
const missing = (state) => refused(state, 404, "not_found", "Not Found", "Specified Record Not Found")
const invalid = (state, detail) => refused(state, 422, "UNPROCESSABLE_ENTITY", "Unprocessable Entity", detail)

// The key a test gives for one Latitude.sh refuses.
const REJECTED = "a-key-that-is-rejected"

export function handle(request, held) {
  const state = held ?? {}
  if (request.path === "/__state") {
    if (request.method === "POST") return { status: 200, body: {}, state: { ...state, ...(request.body ?? {}) } }
    return { status: 200, body: state, state }
  }
  const answered = answer(request, state)
  // What a test reads of what was asked: "METHOD /path status".
  return { ...answered, state: { ...answered.state, calls: [...(answered.state.calls ?? []), request.method + " " + request.path + " " + answered.status] } }
}

function answer(request, state) {
  // Every call of the API carries a key, and the bearer of one the fake refuses is refused.
  const authorization = String(request.headers.authorization ?? "")
  if (!authorization.startsWith("Bearer ") || authorization === "Bearer " + REJECTED) return refused(state, 401, "UNAUTHORIZED", "Unauthorized", "The API key is not valid")
  const parts = request.path.split("/").filter((part) => part !== "").map(decodeURIComponent)
  // GET /team answers a list of one: the key's team.
  if (request.method === "GET" && request.path === "/team") return { status: 200, body: { data: [TEAM], meta: {} }, state }
  if (request.method === "GET" && request.path === "/user/profile") return { status: 200, body: { data: USER, meta: {} }, state }
  return generated(request, state, parts) ?? seeded(request, state, parts) ?? missing(state)
}

// ---- what Latitude.sh only reads ----------------------------------------------------------------------------------
// The examples of the description's answers to its reads, by the path of the list each is of: GET of the list answers
// them, and GET of one of them by its ID.

// factory:seeds-begin
// Written by scripts/factory from the examples of the description's answers. Not edited by hand.
const SEEDS = {
  "/inference/models": [{"id":"llama-3.3-70b-instruct","type":"inference_models","attributes":{"display_name":"Llama 3.3 70B Instruct","description":"Meta's Llama 3.3 70B instruction-tuned model.","provider":"meta","modality":"text","context_length":131072,"input_price_per_million_tokens":"0.00","cached_input_price_per_million_tokens":"0.00","output_price_per_million_tokens":"0.00","capabilities":["chat"],"regions":["dallas"],"created_at":"2026-01-14T15:56:29+00:00","updated_at":"2026-01-14T15:56:29+00:00"}}],
  "/ips": [{"id":"ip_5AEmq7wXqBkWX","type":"ip_addresses","attributes":{"address":"110.190.5.254","cidr":null,"family":"IPv4","gateway":null,"netmask":"255.255.255.255","type":"Public","public":true,"management":true,"additional":false,"project":{"id":"proj_lkg1DeVgOvZE5","name":"Incredible Silk Keyboard"},"region":{},"available":true,"assignment":{},"created_at":"2026-11-27T16:43:23+00:00","elastic":{}}},{"id":"ip_Gr47qleMDAg0m","type":"ip_addresses","attributes":{"address":"180.228.210.136","cidr":null,"family":"IPv4","gateway":null,"netmask":"255.255.255.255","type":"Public","public":true,"management":true,"additional":false,"project":{"id":"proj_lkg1DeVgOvZE5","name":"Incredible Silk Keyboard"},"region":{},"available":true,"assignment":{},"created_at":"2026-11-27T16:43:23+00:00","elastic":{}}}],
  "/lks/available_versions": [{"id":"1.36.3","type":"lks_kubernetes_versions","attributes":{"version":"1.36.3","default":true,"available_for_creation":true,"available_for_upgrade":true}},{"id":"1.37.2","type":"lks_kubernetes_versions","attributes":{"version":"1.37.2","default":false,"available_for_creation":false,"available_for_upgrade":true}}],
  "/lks/sites": [{"id":"DAL2","type":"lks_sites","attributes":{"name":"Dallas","slug":"DAL2","facility":"DAL2","country":{"name":"United States","slug":"US"}}},{"id":"SAO2","type":"lks_sites","attributes":{"name":"Sao Paulo","slug":"SAO2","facility":"SAO2","country":{"name":"Brazil","slug":"BR"}}}],
  "/marketplace_apps": [{"id":"mkapp_x1kg1DegdvZE5","type":"marketplace_apps","attributes":{"name":"OpenClaw","slug":"openclaw","description":"Personal AI agent gateway with messaging integrations","short_description":"Personal AI agent gateway","category":"ai_agents","version":"2026.7.20","system_requirements":{"vcpus":1,"memory_in_gb":2,"storage_in_gb":10,"gpu":false},"deployment_strategy":"user_data","default_operating_system":"ubuntu_24_04_x64_lts","compatible_plans":["vm.small","vm.medium"],"access_instructions":"Connect with: ssh -L 18789:localhost:18789 ubuntu@{{PUBLIC_IPV4}}","upstream_url":"https://github.com/openclaw/openclaw","documentation_url":null,"logo_url":null,"created_at":"2026-07-20T12:00:00+00:00"}}],
  "/plans": [{"id":"plan_g1mbDw8BOLv5B","type":"plans","attributes":{"slug":"m4-metal-small-42","name":"m4.metal.small-42","features":[],"specs":{"cpu":{"type":"E-2276G","clock":3.8,"cores":6,"count":1},"memory":{"total":32},"drives":[{"count":1,"size":"3.8TB","type":"SSD"}],"nics":[{"count":1,"type":"10 Gbps"}],"gpu":{"count":4,"type":"NVIDIA H100","vram_per_gpu":null,"interconnect":null}},"regions":[{"name":"Brazil","deploys_instantly":[],"locations":{"available":["SAO"],"in_stock":["SAO"],"in_stock_count":{"SAO":5}},"stock_level":"medium","pricing":{"USD":{"hour":10,"month":50,"year":100},"BRL":{"hour":53,"month":108.5,"year":205}}}],"available_operating_systems":[]}}],
  "/plans/bandwidth": [{"id":"chile-54","type":"bandwidth_plan","attributes":{"region":"Chile 54","locations":["ASH","SAO"],"pricing":{"usd":{"monthly":5000,"yearly":6000},"brl":{"monthly":8000,"yearly":null}}}}],
  "/plans/lks": [{"id":"plan_059EqY7kOQj8p","type":"lks_plans","attributes":{"name":"m4.metal.small-42","slug":"m4-metal-small-42","specs":{"cpu":{"type":"E-2276G","clock":3.8,"cores":6,"count":1},"memory":{"total":32},"drives":[{"count":1,"size":"3.8TB","type":"SSD"}],"nics":[{"count":1,"type":"10 Gbps"}],"gpu":{"count":4,"type":"NVIDIA H100","vram_per_gpu":null,"interconnect":null}},"regions":[{"name":"United States","locations":{"available":["DAL2"],"in_stock":["DAL2"],"in_stock_count":{"DAL2":5}},"stock_level":"medium","pricing":{"USD":{"hour":10,"month":50,"year":100},"BRL":{"hour":53,"month":108.5,"year":205}}}]}}],
  "/plans/managed_databases": [{"id":"plan_a1b2c3d4","type":"managed_database_plans","attributes":{"name":"db.clickhouse.dev","slug":"db-clickhouse-dev","engine":"clickhouse","specs":{"cpu":"1","memory":"2Gi","storage":"5Gi","shards":1,"replicas":1,"iops":null},"regions":[{"region":"ASH","city":"Ashburn","country":"United States","site":{"id":"loc_ashburn","name":"Ashburn","slug":"ASH","facility":"DC1"},"pricing":{"USD":{"month":10,"year":100},"BRL":{"month":57,"year":570}}}]}}],
  "/plans/operating_systems": [{"id":"os_mw49QDB5qagKb","type":"operating_system","attributes":{"name":"windows_server_2012_r2_std_v281 11.77","distro":"CentOS 1","slug":"debian_121","version":"11.77","user":"Rosalinda","features":{},"provisionable_on":["g3.a100.medium-39","c2.medium.x86-40"]}}],
  "/plans/storage": [{"id":"plan_059EqY7kOQj8p","type":"storage_plans","attributes":{"name":"Filesystem","storage_type":"filesystem","storage_class":null,"regions":[{"name":"United States","locations":["DAL"],"pricing":{"USD":{"month":0.12,"year":null},"BRL":{"month":0.68,"year":null}}}]}}],
  "/plans/virtual_machines": [{"id":"plan_aNmodj4eDbE8W","type":"virtual_machine_plans","attributes":{"name":"vm.l40s.tiny","specs":{"memory":16,"gpu":"NVIDIA H100 Tensor Core GPU","vram_per_gpu":80,"vcpus":14,"vcpu":{"count":14,"clock":3.8,"type":"Intel Xeon"},"nics":[{"type":"1 Gbps","count":1}],"disk":{"type":"local NVMe","size":{"amount":150,"unit":"gib"}}},"regions":[{"name":"United States","locations":{"available":["DAL"],"in_stock":["DAL"]},"stock_level":"low","pricing":{"USD":{"hour":1,"month":720,"year":8640},"BRL":{"hour":1,"month":720,"year":8640}}}],"stock_level":"low","available_operating_systems":["ubuntu_24_04_x64_lts","debian_13","rocky_10","almalinux_10"],"slug":"vm-l40s-tiny"}}],
  "/regions": [{"id":"loc_k0RyqvNvqW36X","type":"regions","attributes":{"name":"Luettgen Group","slug":"luettgen-group","facility":"Luettgen Group","country":{"name":"Grant and Sons","slug":"grant-and-sons"},"type":"core","features":["public_network"],"network_group":"TYO"}}],
  "/roles": [{"id":"role_0L6WO1vEdPlXy","type":"roles","attributes":{"name":"collaborator"}}],
  "/user/teams": [{"id":"team_NYGwel1RnbC44GX83lamhRe8Jjw","type":"teams","attributes":{"name":"687 Team","slug":"687-team","address":"595 Schmitt Mountains, West Frances, NJ 39049-3937","currency":"BRL","created_at":"2026-01-09T15:57:13+00:00","updated_at":"2026-01-14T15:57:13+00:00","status":"verified","enforce_mfa":false,"users":[{"id":"user_Mzw8rQR7yyS9p5pyWrzBfyxrMV4","first_name":"Jaime","last_name":"Ziemann","email":"codi_hand@miller.test","created_at":"2026-01-08T00:00:00.000Z","updated_at":"2025-01-27T00:00:00.000Z","role":{"id":"role_V1aYWNZmvlhrk9eoK58JSrY0MX4","name":"owner","created_at":"2025-05-01T00:00:00.000Z","updated_at":"2026-11-05T00:00:00.000Z"}}],"projects":[],"owner":{"id":"user_Mzw8rQR7yyS9p5pyWrzBfyxrMV4","first_name":"Jaime","last_name":"Ziemann","email":"codi_hand@miller.test","created_at":"2026-01-08T00:00:00.000Z","updated_at":"2025-01-27T00:00:00.000Z","role":{"id":"role_V1aYWNZmvlhrk9eoK58JSrY0MX4","name":"owner","created_at":"2025-05-01T00:00:00.000Z","updated_at":"2026-11-05T00:00:00.000Z"}},"billing":{"id":"bill_mw49QDB5qagKb","customer_billing_id":"cus_dluxyhyhjii4qk"},"feature_flags":[],"limits":{"bare_metal":5,"bare_metal_gpu":1,"virtual_machine":5,"virtual_machine_gpu":3,"elastic_ip":5,"virtual_network":5,"database":null,"filesystem":null,"block_storage":null}}}],
}
// factory:seeds-end

function seeded(request, state, parts) {
  if (request.method !== "GET") return null
  const path = "/" + parts.join("/")
  const list = SEEDS[path]
  if (list !== undefined) return paged(state, request, list)
  const above = "/" + parts.slice(0, -1).join("/")
  const one = (SEEDS[above] ?? []).find((item) => item.id === parts[parts.length - 1])
  return one === undefined ? null : { status: 200, body: { data: one, meta: {} }, state }
}

// ---- the types the factory generated -------------------------------------------------------------------------------
// One handler for all of them, from the factory's table below: where each type is made, read, changed and deleted,
// which field holds its ID, what the API never reports back, and the type its resources are of. A patch of the
// generated layer that changes how the API answers changes this table with it, so the plugin and its fake agree.

// factory:begin
// Written by scripts/factory from the generated layer, one type a line. Not edited by hand.
const GENERATED_TYPES = [
  "\"latitude.baselines.Baseline\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /baselines\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /baselines/{baseline_id}\"},\"own\":\"baseline_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"ssh_key_ids\",\"user_data_id\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"baselines\"}",
  "\"latitude.clusters.NodeGroup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /projects/{project_id}/cluster/node_groups\",\"read\":\"GET /projects/{project_id}/cluster/node_groups/{id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"cluster_node_groups\",\"fromList\":true}",
  "\"latitude.clusters.Requirements\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /projects/{project_id}/cluster/requirements\",\"read\":\"GET /projects/{project_id}/cluster/requirements\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[\"add\",\"add_checks\",\"remove\",\"remove_checks\",\"set\",\"expected\",\"note\",\"node_group_id\"],\"secrets\":[],\"resourceType\":\"cluster_requirements\"}",
  "\"latitude.inference.Endpoint\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /inference/endpoints\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /inference/endpoints/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"project_id\",\"label\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"inference_endpoints\"}",
  "\"latitude.kubernetes.Cluster\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /lks/clusters\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /lks/clusters/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"lks_clusters\"}",
  "\"latitude.kubernetes.NodePool\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /lks/clusters/{cluster_id}/nodepools\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /lks/clusters/{cluster_id}/nodepools/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"lks_node_pools\"}",
  "\"latitude.networks.BgpSession\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /elastic_ips/{elastic_ip_id}/bgp_sessions\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /elastic_ips/{elastic_ip_id}/bgp_sessions/{id}\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"server_id\",\"requestor_id\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"bgp_sessions\"}",
  "\"latitude.networks.ElasticIp\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /elastic_ips\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /elastic_ips/{elastic_ip_id}\",\"update\":\"PATCH ~\"},\"own\":\"elastic_ip_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"server_id\",\"project_id\",\"server_ids\",\"site\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"elastic_ips\"}",
  "\"latitude.networks.Firewall\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /firewalls\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /firewalls/{firewall_id}\",\"update\":\"PATCH ~\"},\"own\":\"firewall_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"firewalls\"}",
  "\"latitude.networks.FirewallAssignment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /firewalls/{firewall_id}/assignments\",\"read\":\"GET /firewalls/{firewall_id}/assignments/{assignment_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"assignment_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"server_id\",\"virtual_machine_id\"],\"secrets\":[],\"resourceType\":\"firewall_assignments\",\"fromList\":true}",
  "\"latitude.networks.PublicNetwork\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /public_networks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /public_networks/{id}\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"project_id\",\"site\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"public_networks\"}",
  "\"latitude.networks.VirtualNetwork\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /virtual_networks\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /virtual_networks/{vlan_id}\",\"update\":\"PATCH ~\"},\"own\":\"vlan_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"virtual_network\"}",
  "\"latitude.networks.VirtualNetworkAssignment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /virtual_networks/assignments\",\"read\":\"GET /virtual_networks/assignments/{assignment_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"assignment_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"virtual_network_assignment\",\"fromList\":true}",
  "\"latitude.projects.Project\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /projects\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /projects/{project_id}\",\"update\":\"PATCH ~\"},\"own\":\"project_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"projects\"}",
  "\"latitude.sandboxes.Sandbox\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /sandboxes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /sandboxes/{sandbox_id}\"},\"own\":\"sandbox_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"project_id\",\"environment\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"sandboxes\"}",
  "\"latitude.servers.DeployConfig\":{\"kind\":\"setting\",\"ops\":{\"create\":\"PATCH /servers/{server_id}/deploy_config\",\"read\":\"GET /servers/{server_id}/deploy_config\",\"update\":\"PATCH ~\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"deploy_config\"}",
  "\"latitude.servers.Server\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /servers\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /servers/{server_id}\",\"update\":\"PATCH ~\"},\"own\":\"server_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[\"ssh_keys\",\"user_data\",\"raid\",\"disk_layout\",\"ipxe\",\"public_network_id\",\"persistent_netboot\",\"bgp_ready\",\"billing\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"fills\":{\"primary_ipv4\":\"192.0.2.10\",\"primary_ipv6\":\"2001:db8::10\",\"status\":\"on\"},\"resourceType\":\"servers\"}",
  "\"latitude.storage.Bucket\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /storage/buckets\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /storage/buckets/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"scoped\",\"customer\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"objects\"}",
  "\"latitude.storage.Filesystem\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /storage/filesystems\",\"read\":\"GET /storage/filesystems/{filesystem_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"filesystem_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"filesystems\",\"fromList\":true}",
  "\"latitude.storage.FilesystemAttachment\":{\"kind\":\"upsert\",\"ops\":{\"create\":\"POST /storage/filesystems/{filesystem_id}/attach\",\"read\":\"GET /storage/filesystems/{filesystem_id}/attach\",\"delete\":\"POST /storage/filesystems/{filesystem_id}/detach\"},\"own\":null,\"idField\":null,\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"filesystems\"}",
  "\"latitude.storage.LifecycleRule\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /storage/buckets/{bucket_id}/lifecycle_rules\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /storage/buckets/{bucket_id}/lifecycle_rules/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"lifecycle_rules\"}",
  "\"latitude.storage.Volume\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /storage/volumes\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /storage/volumes/{id}\",\"update\":\"PATCH ~\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"volumes\"}",
  "\"latitude.team.Member\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /team/members\",\"read\":\"GET /team/members/{user_id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"user_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"memberships\",\"fromList\":true}",
  "\"latitude.team.SshKey\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /ssh_keys\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /ssh_keys/{ssh_key_id}\",\"update\":\"PATCH ~\"},\"own\":\"ssh_key_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"ssh_keys\"}",
  "\"latitude.team.Tag\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /tags\",\"read\":\"GET /tags/{tag_id}\",\"update\":\"PATCH ~\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"tag_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"tags\",\"fromList\":true}",
  "\"latitude.team.UserData\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /user_data\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /user_data/{user_data_id}\",\"update\":\"PATCH ~\"},\"own\":\"user_data_id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\",\"updated_at\"],\"resourceType\":\"user_data\"}",
  "\"latitude.vms.Backup\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /virtual_machine_backups\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /virtual_machine_backups/{id}\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"virtual_machine_backups\"}",
  "\"latitude.vms.NetworkAttachment\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /virtual_machines/{virtual_machine_id}/network_attachments\",\"read\":\"GET /virtual_machines/{virtual_machine_id}/network_attachments/{id}\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\"},\"own\":\"id\",\"idField\":\"id\",\"named\":false,\"identity\":null,\"writeOnly\":[],\"secrets\":[],\"resourceType\":\"virtual_machine_network_attachments\",\"fromList\":true}",
  "\"latitude.vms.VirtualMachine\":{\"kind\":\"collection\",\"ops\":{\"create\":\"POST /virtual_machines\",\"delete\":\"DELETE ~\",\"list\":\"GET ^\",\"read\":\"GET /virtual_machines/{virtual_machine_id}\",\"update\":\"PATCH ~\"},\"own\":\"virtual_machine_id\",\"idField\":\"id\",\"named\":false,\"identity\":[\"name\"],\"writeOnly\":[\"ssh_keys\"],\"secrets\":[],\"stamps\":[\"created_at\"],\"resourceType\":\"virtual_machines\"}",
]
// factory:end

// The factory's table, read: an operation at the read's path is written "METHOD ~" in it, and one at the path a
// create posts to "METHOD ^", which keeps the table small enough for a program.
function generatedTypes() {
  const all = JSON.parse("{" + GENERATED_TYPES.join(",") + "}")
  for (const entry of Object.values(all)) {
    const read = entry.ops.read.slice(entry.ops.read.indexOf(" ") + 1)
    const create = entry.ops.create.slice(entry.ops.create.indexOf(" ") + 1)
    for (const [name, text] of Object.entries(entry.ops)) entry.ops[name] = text.endsWith(" ~") ? text.slice(0, -1) + read : text.endsWith(" ^") ? text.slice(0, -1) + create : text
  }
  return all
}

// The parameters of a path template in a path, or null when the path is not of that template.
function matched(template, parts) {
  const pattern = template.split("/").filter((part) => part !== "")
  if (pattern.length !== parts.length) return null
  const values = {}
  for (let at = 0; at < pattern.length; at++) {
    const parameter = /^\{(.+)\}$/.exec(pattern[at])
    if (parameter !== null) values[parameter[1]] = parts[at]
    else if (pattern[at] !== parts[at]) return null
  }
  return values
}

const opParts = (text) => ({ method: text.slice(0, text.indexOf(" ")), path: text.slice(text.indexOf(" ") + 1) })

const plainItem = (value) => value !== null && typeof value === "object" && !Array.isArray(value)

function without(map, key) {
  const rest = { ...map }
  delete rest[key]
  return rest
}

// A generated item as the API answers it: a JSON:API resource of the type's, its ID beside what it holds, without
// what the API never reports.
function shown(entry, item) {
  const attributes = {}
  for (const [field, value] of Object.entries(item)) if (field !== "id" && !entry.writeOnly.includes(field) && !field.startsWith("$")) attributes[field] = value
  return { id: item.id ?? null, type: entry.resourceType ?? "resources", attributes }
}

// The value at a field's path: "region.site" is a field inside another.
const valueAt = (value, path) => path.split(".").reduce((inside, step) => (plainItem(inside) ? inside[step] : undefined), value)

// What the fake fills in: a "{field}" is that field of the body or a parameter of the path.
function templated(fill, body) {
  if (typeof fill === "string") return /^\{[^}]+\}$/.test(fill) ? valueAt(body, fill.slice(1, -1)) ?? null : fill
  if (Array.isArray(fill)) return fill.map((each) => templated(each, body))
  if (plainItem(fill)) return Object.fromEntries(Object.entries(fill).map(([key, each]) => [key, templated(each, body)]))
  return fill
}

function filled(entry, body, id, values = {}) {
  const out = {}
  for (const field of entry.stamps ?? []) out[field] = "2026-12-10T00:00:00Z"
  for (const field of entry.numbered ?? []) out[field] = 1765324800
  for (const field of entry.secrets) out[field] = "fake-secret-" + id
  if (entry.status !== undefined) out.status = entry.status
  return { ...out, ...templated(entry.fills ?? {}, { ...values, ...body }), ...body }
}

// How many parameters a template has: of two templates that fit a path, the one with fewer is the path's.
const looseness = (template) => (template.match(/\{/g) ?? []).length

// The generated type a request is for, and how: its item, its collection, or an operation at a path of its own. Of
// the templates that fit the path and take the method, the one with the fewest parameters.
function routed(method, parts) {
  let best = null
  for (const [type, entry] of Object.entries(generatedTypes())) {
    const read = opParts(entry.ops.read).path
    const create = opParts(entry.ops.create)
    const methods = Object.values(entry.ops).map((text) => opParts(text)).filter((op) => op.path === read).map((op) => op.method)
    const at = methods.includes(method) || (entry.kind !== "collection" && create.method === method) ? matched(read, parts) : null
    const within = entry.kind === "collection" && (method === "GET" || method === create.method) ? matched(create.path, parts) : null
    const list = entry.ops.list === undefined ? null : opParts(entry.ops.list).path
    const listing = list !== null && method === "GET" && list !== create.path && list !== read ? matched(list, parts) : null
    // An operation at a path of its own: a detach that deletes what an attach made.
    const acts = []
    for (const name of ["create", "update", "delete"]) {
      if (entry.ops[name] === undefined || (name === "create" && entry.kind === "collection")) continue
      const op = opParts(entry.ops[name])
      if (op.path === read || op.method !== method) continue
      const values = matched(op.path, parts)
      if (values !== null) acts.push([values, op.path, name])
    }
    for (const [values, template, how] of [[at, read, "at"], [within ?? listing, within !== null ? create.path : list, "within"], ...acts]) {
      if (values === null) continue
      const rank = looseness(template) * 2 + (how === "at" ? 0 : 1)
      if (best === null || rank < best.rank) best = { type, entry, at: how === "at" ? values : null, within: how === "within" ? values : null, act: ["create", "update", "delete"].includes(how) ? { name: how, values } : null, rank }
    }
  }
  return best
}

// The key a generated item is kept under: the path's parameters other than its own ID, then its own ID.
function keyed(entry, values) {
  const scope = Object.entries(values).filter(([param]) => param !== entry.own).map(([, value]) => value).join("/")
  return entry.kind === "collection" ? scope + "/" + values[entry.own] : scope
}

// A page of a list, by page[number] and page[size], 20 to a page unless the request says otherwise.
function paged(state, request, items) {
  const size = Number(request.query["page[size]"] ?? 20)
  const page = Number(request.query["page[number]"] ?? 1)
  return { status: 200, body: { data: items.slice((page - 1) * size, page * size), meta: {} }, state }
}

// A filter of a list, filter[field]=value: an item whose field is another value is left out, and a field the item
// doesn't have filters nothing.
function kept(request, item) {
  return Object.entries(request.query).every(([name, value]) => {
    const field = /^filter\[([a-z_]+)\]$/.exec(name)?.[1]
    if (field === undefined) return true
    const there = item.attributes[field]
    if (there === undefined || there === null) return true
    const id = plainItem(there) ? there.id : there
    return String(id) === String(value) || (plainItem(there) && String(there.slug) === String(value))
  })
}

// A new ID, as Latitude.sh's look: a short prefix of the resource's type and the next number.
const fresh = (entry, next) => String(entry.resourceType ?? "item").replace(/[^a-z]/g, "").slice(0, 4) + "_" + String(next).padStart(12, "0")

function generated(request, state, parts) {
  const route = routed(request.method, parts)
  if (route === null) return null
  const { type, entry, at, within, act } = route
  const document = plainItem(request.body) ? request.body : {}
  const body = plainItem(document.data) && plainItem(document.data.attributes) ? document.data.attributes : {}
  const items = state.generated ?? {}
  const kept_ = items[type] ?? {}
  const keep = (next) => ({ ...state, generated: { ...items, [type]: next } })
  const create = opParts(entry.ops.create)
  const answered = (status, item, next) => ({ status, body: { data: shown(entry, item), meta: {} }, state: next })
  if (act !== null) {
    const key = keyed(entry, act.values)
    const found = kept_[key]
    if (act.name === "delete") {
      if (found === undefined) return missing(state)
      return { status: 204, body: null, state: keep(without(kept_, key)) }
    }
    const made = { ...(found ?? filled(entry, {}, key, act.values)), ...body }
    return answered(found === undefined ? 201 : 200, made, keep({ ...kept_, [key]: made }))
  }
  if (at !== null) {
    const key = keyed(entry, at)
    const found = kept_[key]
    if (request.method === "GET") {
      // What Latitude.sh reads only in its list has no read of one.
      if (entry.fromList === true) return missing(state)
      const item = found ?? (entry.kind === "setting" ? filled(entry, {}, key, at) : undefined)
      if (item === undefined) return missing(state)
      return answered(200, item, state)
    }
    if (request.method === "DELETE" && entry.ops.delete !== undefined && opParts(entry.ops.delete).method === "DELETE") {
      if (found === undefined) return missing(state)
      return { status: 204, body: null, state: keep(without(kept_, key)) }
    }
    const changes = (entry.ops.update !== undefined && opParts(entry.ops.update).method === request.method) || (entry.kind !== "collection" && create.method === request.method)
    if (changes) {
      if (found === undefined && entry.kind === "collection") return missing(state)
      // An update names the item it changes, as JSON:API has it.
      if (entry.kind === "collection" && plainItem(document.data) && document.data.id !== undefined && String(document.data.id) !== String(at[entry.own])) return invalid(state, "the body's data.id is not the path's")
      const before = found ?? filled(entry, {}, key, at)
      // An update keeps what it doesn't send.
      const made = { ...before, ...body }
      return answered(found === undefined ? 201 : 200, made, keep({ ...kept_, [key]: made }))
    }
    return null
  }
  if (within !== null) {
    const prefix = Object.values(within).join("/") + "/"
    if (request.method === "GET") {
      const listed = Object.entries(kept_)
        .filter(([key]) => key.startsWith(prefix))
        .map(([, item]) => shown(entry, item))
        .filter((item) => kept(request, item))
      return paged(state, request, listed)
    }
    if (request.method === create.method) {
      // A body names the type of what it makes, as the description has it.
      if (entry.resourceType !== undefined && plainItem(document.data) && document.data.type !== entry.resourceType) return invalid(state, "data.type is " + JSON.stringify(document.data.type ?? null) + ", and this collection takes " + entry.resourceType)
      // What tells items apart is compared as the body has it: a second one is refused.
      const told = entry.identity === null ? [] : entry.identity.map((field) => (typeof field === "string" ? field : field.body))
      if (told.length > 0 && Object.entries(kept_).some(([key, item]) => key.startsWith(prefix) && told.every((field) => JSON.stringify(valueAt(item, field)) === JSON.stringify(valueAt(body, field))))) {
        return invalid(state, told.join(", ") + " has already been taken")
      }
      const next = (state.next ?? 0) + 1
      const id = entry.named ? body[entry.idField] : entry.fills?.[entry.idField] !== undefined ? templated(entry.fills[entry.idField], body) : fresh(entry, next)
      if (id === undefined || id === null) return invalid(state, entry.idField + " can't be blank")
      if (kept_[prefix + id] !== undefined) return invalid(state, id + " has already been taken")
      const made = { ...filled(entry, body, id, within), [entry.idField]: id }
      return answered(201, made, { ...keep({ ...kept_, [prefix + id]: made }), next })
    }
  }
  return null
}
