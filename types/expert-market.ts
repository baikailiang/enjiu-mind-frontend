export interface ExpertMarketVersion {
  id?: number;
  semver: string;
  status?: string;
  sha256: string;
  fingerprint: string;
  size: number;
  file_count: number;
  prompt_chars: number;
  changelog: string;
  published_at?: string | null;
  permissions: {
    tools: string[];
    connectors: string[];
    limits: { timeoutSeconds?: number; maxToolCalls?: number };
  };
  skills: Array<{ id: string; name: string }>;
}

export interface ExpertMarketItem {
  id: number;
  bundle: string;
  display_name: string;
  profession: string;
  description: string;
  category: string;
  tags: string[];
  resource_id: string;
  visibility: string;
  status: string;
  access_kind: string;
  latest_version: string;
  version_count: number;
  install_count: number;
  publisher_name: string;
  created_at?: string;
  updated_at?: string;
}

export interface ExpertMarketList {
  items: ExpertMarketItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface ExpertReviewItem {
  bundle: string;
  display_name: string;
  tenant_id: number | null;
  visibility: string;
  item_status: string;
  access_kind: string;
  status: string;
  changelog: string;
  review_note: string;
  submitted_by: number | null;
  created_at?: string;
  version: ExpertMarketVersion;
}

export interface ExpertReviewList {
  items: ExpertReviewItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface ExpertRecommendation extends ExpertMarketItem {
  reason: string;
  scenario: string;
  recommendation_id?: number | null;
}

export interface ExpertEntitlement {
  id: number;
  item_id: number;
  tenant_id: number;
  user_id: number | null;
  kind: string;
  source: string;
  granted_at?: string;
  expires_at?: string | null;
}