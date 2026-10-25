/** 通用渠道（企业微信机器人等）：与钉钉 / 飞书并列的接入方式。 */

export type GenericChannelReplyFormat = "text" | "markdown" | "card";

export interface GenericChannelCapabilities {
  inbound_text: boolean;
  inbound_image: boolean;
  inbound_document: boolean;
  reply_text: boolean;
  reply_markdown: boolean;
  streaming: boolean;
  group_chat: boolean;
  push: boolean;
  /** false 表示长连接型渠道，没有 HTTP 回调地址 */
  webhook: boolean;
  ack_body: string;
}

export interface ChannelTypeOption {
  channel_type: string;
  display_name: string;
  capabilities: GenericChannelCapabilities;
}

export interface GenericChannel {
  id: number;
  app_id: number;
  channel_type: string;
  display_name: string;
  channel_label: string;
  capabilities?: GenericChannelCapabilities | null;
  /** 敏感字段已由后端掩码 */
  config_masked: Record<string, unknown>;
  input_field: string;
  image_field?: string | null;
  document_field?: string | null;
  reply_format: GenericChannelReplyFormat;
  is_enabled: boolean;
  /** pending / connecting / connected / error / disabled */
  status: string;
  last_error?: string | null;
  last_connected_at?: string | null;
  last_message_at?: string | null;
  worker_heartbeat_at?: string | null;
  /** 长连接型为 null */
  callback_path?: string | null;
  created_at: string;
  updated_at: string;
}

export interface GenericChannelCreateInput {
  channel_type: string;
  display_name: string;
  config: Record<string, unknown>;
  input_field?: string | null;
  image_field?: string | null;
  document_field?: string | null;
  reply_format?: GenericChannelReplyFormat;
  is_enabled?: boolean;
}

export interface GenericChannelUpdateInput {
  display_name?: string;
  config?: Record<string, unknown>;
  input_field?: string;
  image_field?: string;
  document_field?: string;
  reply_format?: GenericChannelReplyFormat;
  is_enabled?: boolean;
}
