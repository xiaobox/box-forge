"""Provider 注册表：model_id → BaseProvider。

启动时由 main.py lifespan 根据 Settings 实例化 Provider 并注册。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from app.providers.base import BaseProvider, GenerationKind


@dataclass(frozen=True)
class ModelInfo:
    model_id: str
    kind: GenerationKind
    provider_name: str
    display_name: str = ""
    description: str = ""
    supported_params: dict[str, list[Any]] = field(default_factory=dict)
    default_params: dict[str, Any] = field(default_factory=dict)


class ProviderRegistry:
    def __init__(self) -> None:
        self._by_model: dict[str, BaseProvider] = {}
        self._kind_by_model: dict[str, GenerationKind] = {}

    def register(
        self, model_id: str, provider: BaseProvider, *, kind: GenerationKind | None = None
    ) -> None:
        if model_id in self._by_model:
            raise ValueError(f"model_id already registered: {model_id}")
        resolved_kind = kind if kind is not None else next(iter(provider.supports))
        self._by_model[model_id] = provider
        self._kind_by_model[model_id] = resolved_kind

    def resolve(self, model_id: str) -> BaseProvider:
        try:
            return self._by_model[model_id]
        except KeyError as exc:
            raise KeyError(f"no provider registered for model_id: {model_id}") from exc

    def model_kind(self, model_id: str) -> GenerationKind:
        try:
            return self._kind_by_model[model_id]
        except KeyError as exc:
            raise KeyError(f"no provider registered for model_id: {model_id}") from exc

    def list_models(self) -> list[ModelInfo]:
        infos: list[ModelInfo] = []
        for model_id, provider in self._by_model.items():
            kind = self.model_kind(model_id)
            infos.append(ModelInfo(model_id=model_id, kind=kind, provider_name=provider.name))
        return infos
