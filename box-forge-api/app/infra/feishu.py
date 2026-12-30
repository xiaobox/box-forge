"""飞书 OAuth 最小客户端。

关注点：
- 不内部 import Settings——构造时注入 FeishuConfig，方便测试
- 业务错误（飞书 code != 0）抛 RuntimeError；网络错抛 httpx 自身异常，由调用方决定重试
- 不缓存 token（飞书 token 短命且 OAuth 流程一次性使用，无需 cache）
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import urlencode

import httpx

AUTHORIZE_URL = "https://open.feishu.cn/open-apis/authen/v1/authorize"
TOKEN_URL = "https://open.feishu.cn/open-apis/authen/v2/oauth/token"  # noqa: S105
USERINFO_URL = "https://open.feishu.cn/open-apis/authen/v1/user_info"


@dataclass
class FeishuConfig:
    app_id: str
    app_secret: str
    redirect_uri: str


@dataclass
class FeishuTokenSet:
    access_token: str
    refresh_token: str | None
    expires_in: int
    scope: str


@dataclass
class FeishuUserInfo:
    open_id: str
    union_id: str | None
    tenant_key: str | None
    name: str
    en_name: str | None
    email: str | None
    avatar_url: str | None


class FeishuClient:
    def __init__(self, config: FeishuConfig, *, timeout: float = 10.0) -> None:
        self._config = config
        self._timeout = timeout

    def build_authorize_url(self, state: str) -> str:
        params = {
            "app_id": self._config.app_id,
            "redirect_uri": self._config.redirect_uri,
            "state": state,
        }
        return f"{AUTHORIZE_URL}?{urlencode(params)}"

    async def exchange_code(self, code: str) -> FeishuTokenSet:
        body = {
            "grant_type": "authorization_code",
            "code": code,
            "client_id": self._config.app_id,
            "client_secret": self._config.app_secret,
            "redirect_uri": self._config.redirect_uri,
        }
        async with httpx.AsyncClient(timeout=self._timeout) as http:
            resp = await http.post(TOKEN_URL, json=body)
        resp.raise_for_status()
        data = resp.json()
        if data.get("code", 0) != 0:
            msg = data.get("msg")
            err_code = data.get("code")
            raise RuntimeError(f"feishu exchange_code failed: code={err_code} msg={msg}")
        return FeishuTokenSet(
            access_token=data["access_token"],
            refresh_token=data.get("refresh_token"),
            expires_in=int(data["expires_in"]),
            scope=data.get("scope", ""),
        )

    async def fetch_user_info(self, access_token: str) -> FeishuUserInfo:
        async with httpx.AsyncClient(timeout=self._timeout) as http:
            resp = await http.get(
                USERINFO_URL,
                headers={"Authorization": f"Bearer {access_token}"},
            )
        resp.raise_for_status()
        data = resp.json()
        if data.get("code", 0) != 0:
            msg = data.get("msg")
            err_code = data.get("code")
            raise RuntimeError(f"feishu fetch_user_info failed: code={err_code} msg={msg}")
        info = data["data"]
        return FeishuUserInfo(
            open_id=info["open_id"],
            union_id=info.get("union_id"),
            tenant_key=info.get("tenant_key"),
            name=info["name"],
            en_name=info.get("en_name"),
            email=info.get("email"),
            avatar_url=info.get("avatar_url"),
        )
