import { ApiError, listExpertKbOptions as listKnowledgeMetadata, schoolMarketRequest as request } from "@/lib/api";
import type { ConnectorRecord as LegacyConnector, ConnectorTestResult, ConnectorRoleGrantEntry } from "@/types/connector";
import type { ExpertRecord as LegacyExpert, ExpertReferenceOption as KnowledgeOption, ExpertSkillRef } from "@/types/expert";
import type { SkillAdminRecord as LegacySkill, SkillVersionRecord as LegacyVersion } from "@/types/skill-admin";
export { ApiError } from "@/lib/api";

type Kind = "expert" | "skill" | "connector";
type Option = { id: number; name: string };
export type SchoolMarketAudience = { roles: Array<Option & { builtin: boolean; members: number[] }>; members: Option[]; knowledge: Option[] };
export type PendingSkillRef = { id: string; version: string; loading?: string };
type MarketConfig = {
  category?: string;
  description?: string; instructions?: string; skill?: string; knowledge_base_id?: number | null;
  mode?: "http" | "mcp"; url?: string; tools?: string[]; credential?: string; clear_credential?: boolean;
  query_parameter?: string; test_query?: string;
  pending_skill_refs?: PendingSkillRef[];
};
export const EXPERT_CATEGORY_OPTIONS = ["人才培养", "课堂教学", "质量管理"];
export const SKILL_CATEGORY_OPTIONS = ["人才培养", "教学设计", "教研协作", "质量管理"];
export type EnterpriseUploadStatus = "not_uploaded" | "uploaded" | "outdated" | "failed";
export type EnterpriseState = {
  enterprise_status: EnterpriseUploadStatus;
  enterprise_version: string;
  enterprise_pool_id: string;
  enterprise_uploaded_at: string | null;
  enterprise_error: string;
};
type MarketItem = {
  slug: string; kind: Kind; name: string; enabled: boolean; roles: number[]; revision: number;
  published_revision: number; version: string; has_package: boolean; has_credential: boolean;
  file_count?: number; config: MarketConfig; last_test?: ConnectorTestResult | null;
} & EnterpriseState;

type MarketState = { revision: number; pending: boolean; has_package: boolean } & EnterpriseState;
type SkillRef = Omit<ExpertSkillRef, "id"> & { id: string };
export type SchoolSkillOption = Omit<KnowledgeOption, "id"> & { id: string };
export type ExpertRecord = Omit<LegacyExpert, "id" | "skill"> & MarketState & {
  id: string; category: string; skill: SkillRef | null; version: string;
  pendingSkillRefs?: PendingSkillRef[];
};
export type BundledSkillSummary = {
  skill_id: string;
  name: string;
  version: string;
  tools: string[];
  status: "published" | "changed" | "unpublished";
  actions_count: number;
  resources_count: number;
};
export type BundledSkillDetail = BundledSkillSummary & {
  skill_md: string;
  actions: Array<{ id: string; language: string; description: string }>;
  resources: string[];
  digest: string;
  format_valid: boolean;
  execution_verified: boolean;
};
export type BundledSkillMutation = { revision: number; skill_id?: string; repeated?: boolean };
export type ConnectorRecord = Omit<LegacyConnector, "id"> & MarketState & {
  id: string; version: string; mode: "http" | "mcp"; tools: string[]; query_parameter: string; test_query: string;
};
export type SkillAdminRecord = Omit<LegacySkill, "id"> & MarketState & { id: string; category: string };
export type SkillVersionRecord = Omit<LegacyVersion, "id"> & { id: string };

const itemPath = (id: string) => "/items/" + encodeURIComponent(id);
const get = (id: string) => request<MarketItem>(itemPath(id));
const list = (kind: Kind) => request<MarketItem[]>("/items?kind=" + kind);
export const getSchoolMarketAudience = () => request<SchoolMarketAudience>("/audiences");
export const createSchoolRole = (name: string) => request<Option>("/audiences/roles", "POST", { name });
export const setSchoolRoleMember = (role: number, member: number, enabled: boolean) =>
  request<void>(`/audiences/roles/${role}/members/${member}`, "PUT", { enabled });

const filtering = (query?: string) => (entry: { name: string }) =>
  !query?.trim() || entry.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
const enterpriseState = (item: EnterpriseState): EnterpriseState => ({
  enterprise_status: item.enterprise_status ?? "not_uploaded",
  enterprise_version: item.enterprise_version ?? "",
  enterprise_pool_id: item.enterprise_pool_id ?? "",
  enterprise_uploaded_at: item.enterprise_uploaded_at ?? null,
  enterprise_error: item.enterprise_error ?? "",
});
const marketState = (item: MarketItem): MarketState => ({
  revision: item.revision, pending: item.revision !== item.published_revision, has_package: item.has_package,
  ...enterpriseState(item),
});
const names = (item: MarketItem, audience: SchoolMarketAudience) => audience.roles
  .filter(role => item.roles.includes(role.id)).map(role => role.name);

async function save(item: MarketItem, values: MarketConfig & { name?: string }, revision = item.revision) {
  return request<MarketItem>(itemPath(item.slug), "PUT", { ...item.config, name: item.name, ...values, revision });
}

async function changeStatus(item: MarketItem, enabled: boolean, revision = item.revision) {
  return enabled ? request<MarketItem>(itemPath(item.slug) + "/publish", "POST", { revision })
    : request<MarketItem>(itemPath(item.slug) + "/disable", "POST");
}

export async function uploadSchoolMarketItem(id: string): Promise<EnterpriseState> {
  const item = await request<MarketItem>(itemPath(id) + "/upload-enterprise", "POST");
  return enterpriseState(item);
}

export async function uploadSchoolMarketPackage(id: string, file: File, revision: number) {
  const form = new FormData();
  form.set("file", file);
  form.set("revision", String(revision));
  await request<MarketItem>(itemPath(id) + "/package", "PUT", form);
}

function asExpert(item: MarketItem, audience: SchoolMarketAudience, skills: MarketItem[]): ExpertRecord {
  const skill = skills.find(row => row.slug === item.config.skill);
  const kb = audience.knowledge.find(row => row.id === item.config.knowledge_base_id);
  const pendingSkillRefs = Array.isArray(item.config.pending_skill_refs)
    ? item.config.pending_skill_refs.filter((ref): ref is PendingSkillRef =>
        Boolean(ref) && typeof ref.id === "string" && ref.id.length > 0)
    : [];
  return { ...marketState(item), id: item.slug, name: item.name, source: "local", version: item.version,
    category: item.config.category || "",
    ...(pendingSkillRefs.length ? { pendingSkillRefs } : {}),
    enabled: item.enabled, description: item.config.description || "", instructions: item.config.instructions || "",
    skill: item.config.skill ? { id: item.config.skill, name: skill?.name || "引用技能", enabled: skill?.enabled ?? false, missing: !skill } : null,
    knowledge_base: item.config.knowledge_base_id ? { id: item.config.knowledge_base_id, name: kb?.name || "引用知识库",
      visibility: "tenant", visibility_label: "本校", missing: !kb } : null,
    reference_count: Number(Boolean(item.config.skill)) + Number(Boolean(item.config.knowledge_base_id)), roles: names(item, audience) };
}

async function expandExpert(item: MarketItem) {
  const [audience, skills] = await Promise.all([getSchoolMarketAudience(), list("skill")]);
  return asExpert(item, audience, skills);
}

export async function listExperts(query?: string) {
  const [items, audience, skills] = await Promise.all([list("expert"), getSchoolMarketAudience(), list("skill")]);
  return items.filter(filtering(query)).map(item => asExpert(item, audience, skills));
}
export async function createExpert(name: string, category = "") {
  return expandExpert(await request<MarketItem>("/items", "POST", {
    kind: "expert",
    name,
    config: { name, category: category.trim().slice(0, 40) },
  }));
}
export async function importExpertPackage(file: File) {
  const form = new FormData();
  form.set("file", file);
  return expandExpert(await request<MarketItem>("/experts/import", "POST", form));
}
export async function getExpert(id: string) { return expandExpert(await get(id)); }
export async function updateExpert(id: string, data: {
  name?: string; category?: string; description?: string; instructions?: string; skill_pack_id?: string | null; knowledge_base_id?: number | null;
}, revision?: number) {
  const { skill_pack_id: skill, ...values } = data;
  return expandExpert(await save(await get(id), { ...values, ...(skill !== undefined && { skill: skill ?? "" }) }, revision));
}
export async function setExpertStatus(id: string, enabled: boolean, revision?: number) {
  return expandExpert(await changeStatus(await get(id), enabled, revision));
}
export async function listExpertSkillOptions(id: string, query?: string): Promise<SchoolSkillOption[]> {
  const [expert, skills] = await Promise.all([get(id), list("skill")]);
  return skills.filter(filtering(query)).map(item => ({ id: item.slug, name: item.name, enabled: item.enabled,
    version: item.version, import_label: "本校导入", status_label: item.enabled ? "已启用" : "未启用", referenced: item.slug === expert.config.skill }));
}
export async function listExpertKbOptions(id: string, query?: string): Promise<KnowledgeOption[]> {
  const [expert, options] = await Promise.all([get(id), listKnowledgeMetadata(undefined, query)]);
  return options.map(item => ({ ...item,
    referenced: item.id === expert.config.knowledge_base_id }));
}
const bundledPath = (id: string) => itemPath(id) + "/bundled-skills";
export function listBundledSkills(id: string) {
  return request<BundledSkillSummary[]>(bundledPath(id));
}
export function getBundledSkill(id: string, skillId: string) {
  return request<BundledSkillDetail>(bundledPath(id) + "/" + encodeURIComponent(skillId));
}
export function uploadBundledSkill(id: string, file: File, revision: number) {
  const form = new FormData();
  form.set("file", file);
  form.set("revision", String(revision));
  return request<BundledSkillMutation>(bundledPath(id), "POST", form);
}
export function replaceBundledSkill(id: string, skillId: string, file: File, revision: number) {
  const form = new FormData();
  form.set("file", file);
  form.set("revision", String(revision));
  return request<BundledSkillMutation>(bundledPath(id) + "/" + encodeURIComponent(skillId), "PUT", form);
}
export function removeBundledSkill(id: string, skillId: string, revision: number) {
  return request<{ revision: number; skill_id: string }>(
    bundledPath(id) + "/" + encodeURIComponent(skillId) + "?revision=" + encodeURIComponent(String(revision)),
    "DELETE",
  );
}

function asSkill(item: MarketItem, audience: SchoolMarketAudience): SkillAdminRecord {
  return { ...marketState(item), id: item.slug, name: item.name, category: item.config.category || "",
    version: item.version, import_label: "本校导入",
    enabled: item.enabled, status: item.enabled ? "enabled" : "disabled", file_count: item.file_count ?? 0, roles: names(item, audience) };
}
export async function listAdminSkills(params?: { q?: string; status?: "enabled" | "disabled" }) {
  const [items, audience] = await Promise.all([list("skill"), getSchoolMarketAudience()]);
  return items.filter(filtering(params?.q)).filter(item => !params?.status || item.enabled === (params.status === "enabled"))
    .map(item => asSkill(item, audience));
}
export async function importAdminSkill(file: File, id?: string) {
  const form = new FormData();
  form.set("file", file);
  if (id) form.set("slug", id);
  const [item, audience] = await Promise.all([request<MarketItem>("/skills/import", "POST", form), getSchoolMarketAudience()]);
  return asSkill(item, audience);
}
export async function getAdminSkill(id: string) {
  const [item, audience] = await Promise.all([get(id), getSchoolMarketAudience()]);
  return asSkill(item, audience);
}
export async function listSkillVersions(id: string, q?: string): Promise<SkillVersionRecord[]> {
  const rows = await request<Array<{ version: string; published_at: string | null; file_count: number; is_current: boolean }>>(itemPath(id) + "/versions");
  return rows.filter(item => !q || item.version.includes(q.trim())).map(item => ({ id: item.version, version: item.version,
    imported_at: item.published_at, file_count: item.file_count, is_active: item.is_current }));
}
export async function activateSkillVersion(id: string, version: string, revision: number) {
  await request<MarketItem>(itemPath(id) + "/versions/" + encodeURIComponent(version) + "/activate", "POST", { revision });
}
export async function setAdminSkillStatus(id: string, enabled: boolean, revision?: number) {
  return asSkill(await changeStatus(await get(id), enabled, revision), await getSchoolMarketAudience());
}
export async function updateSkillCategory(id: string, category: string, revision?: number) {
  const item = await get(id);
  const updated = await save(item, { category: category.trim().slice(0, 40) }, revision ?? item.revision);
  return asSkill(updated, await getSchoolMarketAudience());
}

function asConnector(item: MarketItem, audience: SchoolMarketAudience): ConnectorRecord {
  const mode = item.config.mode ?? "mcp";
  return { ...marketState(item), id: item.slug, name: item.name, version: item.version, type: mode === "http" ? "readonly" : "mcp", mode,
    url: item.config.url ?? "", tools: item.config.tools ?? [], query_parameter: item.config.query_parameter ?? "",
    test_query: item.config.test_query ?? "", enabled: item.enabled, has_credential: item.has_credential, roles: names(item, audience),
    last_test_success: item.last_test?.success ?? null, last_test_message: item.last_test?.message ?? "", last_tested_at: item.last_test?.tested_at ?? null };
}
export async function listConnectors(query?: string) {
  const [items, audience] = await Promise.all([list("connector"), getSchoolMarketAudience()]);
  return items.filter(filtering(query)).map(item => asConnector(item, audience));
}
export async function getConnector(id: string) {
  const [item, audience] = await Promise.all([get(id), getSchoolMarketAudience()]);
  return asConnector(item, audience);
}
export async function createConnector(data: MarketConfig & { name: string }) {
  const item = await request<MarketItem>("/items", "POST", { name: data.name, kind: "connector", config: data });
  return asConnector(item, await getSchoolMarketAudience());
}
export async function updateConnector(id: string, data: MarketConfig & { name: string }, revision?: number) {
  return asConnector(await save(await get(id), data, revision), await getSchoolMarketAudience());
}
export async function setConnectorStatus(id: string, enabled: boolean, revision?: number) {
  return asConnector(await changeStatus(await get(id), enabled, revision), await getSchoolMarketAudience());
}
export function testConnector(id: string) {
  return request<ConnectorTestResult & { tools: string[] }>(itemPath(id) + "/test", "POST");
}

export async function getSchoolRoleGrants(id: string): Promise<ConnectorRoleGrantEntry[]> {
  const [item, audience] = await Promise.all([get(id), getSchoolMarketAudience()]);
  return audience.roles.map(role => ({ ref: String(role.id), name: role.name, granted: item.roles.includes(role.id), missing: false }));
}
export function setSchoolRoleGrant(id: string, role: string, enabled: boolean) {
  if (!/^\d+$/.test(role)) throw new ApiError("学校角色不存在", 400);
  return request<MarketItem>(itemPath(id) + "/roles/" + role, "PUT", { enabled });
}
export const getConnectorRoleGrants = getSchoolRoleGrants;
export const getSkillRoleGrants = getSchoolRoleGrants;
export const grantConnectorRole = (id: string, role: string) => setSchoolRoleGrant(id, role, true);
export const revokeConnectorRole = (id: string, role: string) => setSchoolRoleGrant(id, role, false);
export const grantSkillRole = grantConnectorRole;
export const revokeSkillRole = revokeConnectorRole;
