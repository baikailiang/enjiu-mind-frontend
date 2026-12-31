import { schoolLibraryRequest as request } from "@/lib/api";
export { ApiError } from "@/lib/api";

export interface LibraryOrg {
  id: number;
  name: string;
  unit_type: string;
  parent_id: number | null;
  path: string;
  archived: boolean;
  archived_at: string | null;
  material_count: number;
}

export interface LibraryOrgTree {
  active: LibraryOrg[];
  deleted: LibraryOrg[];
}

export interface LibraryMaterial {
  id: number;
  org_unit_id: number;
  name: string;
  version: number;
  size_bytes: number;
  updated_at: string;
}

export interface LibraryOrgMaterials {
  org: LibraryOrg;
  materials: LibraryMaterial[];
}

export interface LibraryMigrationConflict {
  name: string;
  existing_version: number;
}

export interface LibraryMigrationPreview {
  conflicts: LibraryMigrationConflict[];
  target: LibraryOrg;
}

export interface LibraryMigrationPayload {
  source_org_id: number;
  target_org_id: number;
  material_ids: number[];
}

export interface LibraryMigrationResult {
  moved: LibraryMaterial[];
  source: LibraryOrg;
  target: LibraryOrg;
}

export const listLibraryOrgs = () => request<LibraryOrgTree>("/orgs");

export const getLibraryOrgMaterials = (orgId: number) =>
  request<LibraryOrgMaterials>(`/orgs/${orgId}/materials`);

export function uploadLibraryMaterial(orgId: number, file: File) {
  const form = new FormData();
  form.set("file", file);
  return request<LibraryMaterial>(`/orgs/${orgId}/materials`, "POST", form);
}

export const retryLibraryMaterial = (materialId: number) =>
  request<LibraryMaterial>(`/materials/${materialId}/retry`, "POST");

export const previewLibraryMigration = (payload: LibraryMigrationPayload) =>
  request<LibraryMigrationPreview>("/migrations/preview", "POST", payload);

export const migrateLibraryMaterials = (payload: LibraryMigrationPayload) =>
  request<LibraryMigrationResult>("/migrations", "POST", payload);
