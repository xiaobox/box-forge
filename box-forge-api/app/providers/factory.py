"""ProviderRegistry factory shared by API-adjacent scripts and workers."""

from __future__ import annotations

from typing import Any

from app.infra.video_inline import configure_video_preparation
from app.providers import ucloud_models
from app.providers.base import BaseProvider
from app.providers.kling.models import list_kling_models
from app.providers.kling.provider import KlingAvatarProvider
from app.providers.mock import MockProvider
from app.providers.mock_text import MockTextProvider
from app.providers.mock_video import MockVideoProvider
from app.providers.openai_compatible import OpenAICompatibleProvider, compatible_models
from app.providers.registry import ProviderRegistry
from app.providers.ucloud.qwen_image import QWEN_IMAGE_3_IDS
from app.providers.ucloud.qwen_image_tasks import (
    UCloudQwenImage3Provider,
    UCloudQwenImage3SyncProvider,
)
from app.providers.ucloud_chat import UCloudChatProvider
from app.providers.ucloud_gemini_image import UCloudGeminiImageProvider
from app.providers.ucloud_gemini_omni_video import UCloudGeminiOmniVideoProvider
from app.providers.ucloud_image import UCloudImageProvider
from app.providers.ucloud_speech import UCloudSpeechProvider
from app.providers.ucloud_video import UCloudVideoProvider


def build_provider_registry(settings: Any) -> ProviderRegistry:
    configure_video_preparation(getattr(settings, "video_preparation_concurrency", 1))
    reg = ProviderRegistry()
    if settings.mock_provider_enabled:
        reg.register("mock/image", MockProvider())
    if settings.mock_video_provider_enabled:
        reg.register("mock/video", MockVideoProvider())
    if settings.mock_text_provider_enabled:
        reg.register("mock/text", MockTextProvider())
    if settings.ucloud_enabled:
        for entry in ucloud_models.list_enabled():
            provider: BaseProvider
            if entry.kind == "text_to_image":
                if entry.logical_id in QWEN_IMAGE_3_IDS:
                    qwen_provider = (
                        UCloudQwenImage3Provider
                        if getattr(settings, "qwen_image_3_async_enabled", True)
                        else UCloudQwenImage3SyncProvider
                    )
                    provider = qwen_provider(
                        api_key=settings.ucloud_api_key.get_secret_value(),
                        base_url=settings.ucloud_base_url,
                        entry=entry,
                        proxy=settings.ucloud_proxy,
                    )
                elif entry.logical_id.startswith("gemini-"):
                    provider = UCloudGeminiImageProvider(
                        api_key=settings.ucloud_api_key.get_secret_value(),
                        base_url=settings.ucloud_base_url,
                        entry=entry,
                        proxy=settings.ucloud_proxy,
                    )
                else:
                    provider = UCloudImageProvider(
                        api_key=settings.ucloud_api_key.get_secret_value(),
                        base_url=settings.ucloud_base_url,
                        entry=entry,
                        proxy=settings.ucloud_proxy,
                    )
            elif entry.kind in ("text_to_video", "image_to_video"):
                # gemini- 前缀 → interactions 协议（base64 上下行），与图像系
                # UCloudGeminiImageProvider 的分流先例同构（上方 text_to_image 分支）
                if entry.logical_id.startswith("gemini-"):
                    provider = UCloudGeminiOmniVideoProvider(
                        api_key=settings.ucloud_api_key.get_secret_value(),
                        base_url=settings.ucloud_base_url,
                        entry=entry,
                        proxy=settings.ucloud_proxy,
                    )
                else:
                    provider = UCloudVideoProvider(
                        api_key=settings.ucloud_api_key.get_secret_value(),
                        base_url=settings.ucloud_base_url,
                        entry=entry,
                        proxy=settings.ucloud_proxy,
                    )
            elif entry.kind == "text_to_speech":
                provider = UCloudSpeechProvider(
                    entry=entry,
                    api_key=settings.ucloud_api_key.get_secret_value(),
                    base_url=settings.ucloud_base_url,
                    proxy=settings.ucloud_proxy,
                )
            elif entry.kind == "text_generation":
                provider = UCloudChatProvider(
                    api_key=settings.ucloud_api_key.get_secret_value(),
                    base_url=settings.ucloud_base_url,
                    entry=entry,
                    proxy=settings.ucloud_proxy,
                )
            else:
                continue
            reg.register(entry.logical_id, provider, kind=entry.kind)
    if settings.kling_enabled:
        for kmodel in list_kling_models():
            reg.register(
                kmodel.logical_id,
                KlingAvatarProvider(
                    access_key=settings.kling_access_key.get_secret_value(),
                    secret_key=settings.kling_secret_key.get_secret_value(),
                    base_url=settings.kling_base_url,
                    model=kmodel,
                    proxy=settings.kling_proxy,
                ),
                kind="digital_human",
            )
    for model in compatible_models(settings):
        reg.register(model.model_id, OpenAICompatibleProvider(settings, model), kind=model.kind)
    return reg
