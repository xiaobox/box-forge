"""前端日志上报 schema。"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator


class FrontendLogIn(BaseModel):
    """前端 console.error / window.onerror / ErrorBoundary 上报体。"""

    level: Literal["error", "warn", "info"]
    message: str = Field(..., max_length=2000)
    stack: str | None = Field(default=None, max_length=8000)
    url: str | None = Field(default=None, max_length=500)
    user_agent: str | None = Field(default=None, max_length=500)
    context: Annotated[dict[str, str] | None, Field(max_length=20)] = None

    @field_validator("context")
    @classmethod
    def _cap_context_value_length(cls, v: dict[str, str] | None) -> dict[str, str] | None:
        if v is None:
            return None
        for k, val in v.items():
            if len(val) > 500:
                raise ValueError(f"context['{k}'] value exceeds 500 chars")
            if len(k) > 100:
                raise ValueError(f"context key '{k[:50]}...' exceeds 100 chars")
        return v


class FrontendLogAck(BaseModel):
    """POST /logs/frontend 成功响应。"""

    status: str
