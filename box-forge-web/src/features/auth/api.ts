import { apiJson } from "../../lib/api";
import type { User } from "./store";

export type AuthConfig = {
  feishu_enabled: boolean;
  dev_auth_enabled: boolean;
};

export type LoginResponse = {
  access_token: string;
  token_type: "Bearer";
  user: User;
};

export type FeishuLoginResponse = {
  authorize_url: string;
  state: string;
};

export function getAuthConfig(): Promise<AuthConfig> {
  return apiJson<AuthConfig>("/api/v1/auth/config");
}

export function devLogin(payload: {
  open_id: string;
  name: string;
  email?: string;
}): Promise<LoginResponse> {
  return apiJson<LoginResponse>("/api/v1/auth/dev-login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function feishuLogin(): Promise<FeishuLoginResponse> {
  return apiJson<FeishuLoginResponse>("/api/v1/auth/feishu/login");
}

export function feishuCallback(payload: {
  code: string;
  state: string;
}): Promise<LoginResponse> {
  return apiJson<LoginResponse>("/api/v1/auth/feishu/callback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getMe(): Promise<User> {
  return apiJson<User>("/api/v1/auth/me");
}
