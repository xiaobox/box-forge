"""集中式配置：从环境变量读取，prefix 为 BOX_FORGE_。"""

from __future__ import annotations

import re
from typing import Literal

import httpx
from pydantic import Field, SecretStr, ValidationInfo, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.core.model_ids import MODEL_ID_PATTERN, OPENAI_MODEL_PREFIX


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="BOX_FORGE_",
        env_file=".env",
        extra="ignore",
        case_sensitive=False,
    )

    # --- Phase 0：基建必填 ---
    database_url: str = Field(..., description="postgresql+asyncpg DSN")
    redis_url: str = Field(..., description="redis:// DSN")
    jwt_secret: SecretStr = Field(..., description="HS256 签名密钥，>=32 字符")
    app_version: str = Field(default="dev", description="当前部署版本；生产用 git SHA。")
    frontend_version_manifest_path: str = Field(
        default="",
        description="可选：已发布前端版本 manifest 路径；用于旧浏览器刷新提示等待读到可刷新版本。",
    )

    # --- Phase 1：JWT ---
    jwt_expiry_minutes: int = Field(default=120, description="access token 过期分钟数")

    # --- Phase 1：飞书 OAuth（可空，启用 dev-login 时不需要）---
    feishu_app_id: str = ""
    feishu_app_secret: SecretStr = SecretStr("")
    feishu_redirect_uri: str = "http://localhost:5173/callback"
    feishu_allowed_tenant_keys: str = Field(
        default="",
        description="可选：逗号分隔的飞书 tenant_key 白名单；为空时只依赖企业自建应用范围",
    )

    # --- Phase 1：S3 / 对象存储（默认指向 docker-compose 里的 MinIO）---
    s3_endpoint_url: str = "http://minio:9000"
    s3_public_endpoint_url: str = Field(
        default="",
        description=(
            "可选：浏览器/宿主机访问对象存储的 URL。dev 期 minio 在 docker 内的 hostname"
            "（minio:9000）从宿主机不解析，把这里设成 http://localhost:9000 让预签名 URL"
            "用宿主机能直达的 endpoint。空字符串则与 s3_endpoint_url 相同。"
        ),
    )
    s3_access_key: str = "box"
    s3_secret_key: SecretStr = SecretStr("box-minio-pw")
    s3_bucket: str = "box-forge"
    s3_region: str = "us-east-1"
    s3_manage_bucket: bool = Field(
        default=True,
        description="启动时检查及创建桶、更新 CORS；已有桶且仅授权对象读写时设为 false。",
    )
    s3_use_path_style: bool = Field(
        default=True,
        description="MinIO 与 US3 都需要 path-style；纯 AWS S3 用 False",
    )
    s3_cors_allowed_origins: str = Field(
        default="*",
        description=(
            "bucket CORS AllowedOrigins，逗号分隔。生产必须设具体域名"
            "（如 https://forge.example.org），dev/smoke 用 *。"
            "ensure_bucket 启动时会 put_bucket_cors 把这里的值幂等写到 bucket。"
        ),
    )
    s3_public_proxy_prefix: str = Field(
        default="",
        description="可选的 path-style 同源代理，例如 https://forge.example.com/objects。",
    )

    @field_validator("s3_public_proxy_prefix")
    @classmethod
    def _validate_s3_proxy(cls, value: str, info: ValidationInfo) -> str:
        if value and not info.data.get("s3_use_path_style"):
            raise ValueError("s3_public_proxy_prefix requires path-style S3 addressing")
        return value.rstrip("/")

    # 媒体直链(spec 2026-07-07 §4.1/§4.2):True 时列表响应里的媒体 URL 改浏览器
    # 直连 US3,字节不再经过 EIP/Caddy/Python。False = 现行代理模式(零代码回滚)。
    media_direct_urls: bool = False
    # 派生图(thumb/card)走 per-object public-read ACL(永久稳定 URL,真 immutable)。
    # US3 若实测不支持 ACL → 保持 False,派生图落到长窗口分桶 presign 备选。
    media_derived_public_read: bool = False

    # --- Phase 1：本地开发后门 ---
    dev_auth_enabled: bool = Field(
        default=False,
        description="启用 POST /auth/dev-login 跳过飞书；生产必须 false",
    )

    # --- Phase 1：admin 白名单（逗号分隔的飞书 open_id）---
    admin_feishu_open_ids: str = ""

    # 兼容网关由模型列表显式开启。URL 已包含版本路径，凭据不与其他服务共用。
    openai_base_url: str = ""
    openai_api_key: SecretStr = SecretStr("")
    openai_proxy: SecretStr = SecretStr("")
    openai_text_models: str = ""
    openai_image_models: str = ""

    # --- Phase 4：UCloud AstraFlow 网关 ---
    ucloud_api_key: SecretStr = SecretStr("")
    # 默认走中国大陆入口（北京区生产/本地一致）；
    # 美国洛杉矶节点可改 api-us-ca.umodelverse.ai
    ucloud_base_url: str = "https://api.modelverse.cn"
    ucloud_proxy: str = ""
    qwen_image_3_async_enabled: bool = True

    # --- 智能标签：发现页 VLM 自动打标（spec 2026-09-01-auto-tagging-design）---
    discovery_provider: Literal["disabled", "ucloud", "openai"] = "ucloud"

    @field_validator("discovery_provider")
    @classmethod
    def _validate_discovery_provider(cls, value: str, info: ValidationInfo) -> str:
        if value == "openai" and not info.data.get("openai_base_url"):
            raise ValueError("openai_base_url is required for discovery_provider=openai")
        return value

    @property
    def discovery_enabled(self) -> bool:
        return self.discovery_provider == "openai" or (
            self.discovery_provider == "ucloud" and self.ucloud_enabled
        )

    @property
    def discovery_base_url(self) -> str:
        if not self.discovery_enabled:
            raise ValueError("Discovery gateway is not configured")
        if self.discovery_provider == "openai":
            return self.openai_base_url
        return self.ucloud_base_url.rstrip("/") + "/v1"

    @property
    def discovery_headers(self) -> dict[str, str]:
        key = self.openai_api_key if self.discovery_provider == "openai" else self.ucloud_api_key
        token = key.get_secret_value()
        return {"Authorization": f"Bearer {token}"} if token else {}

    @property
    def discovery_proxy(self) -> str | None:
        if self.discovery_provider == "openai":
            return self.openai_proxy.get_secret_value() or None
        return self.ucloud_proxy or None

    @property
    def auto_tag_active(self) -> bool:
        return self.auto_tag_enabled and self.discovery_enabled

    auto_tag_enabled: bool = Field(
        default=True,
        description="智能标签总开关(打标 job + 存量补扫 + 纳词 cron)",
    )
    auto_tag_model: str = "qwen3.5-plus"
    auto_tag_adjudicator_model: str = "gemini-3.6-flash"
    auto_tag_embedding_model: str = Field(
        default="qwen3-embedding-8b",
        description="发现页混合检索:向量化模型(embed_service),M3",
    )
    auto_tag_embedding_dims: int = Field(
        default=1024,
        description="向量维度,须与 pgvector 列定义(vector(N))一致",
    )
    auto_tag_backfill_concurrency: int = Field(
        default=24,
        ge=1,
        le=64,
        description="存量补扫流水线同时在途的远程调用(取缩略图 → VLM → 向量)资产数上限",
    )
    auto_tag_max_admit_per_round: int = Field(
        default=5,
        ge=1,
        le=50,
        description="纳词 cron 每轮最多纳入词数",
    )
    search_rerank_model: str = Field(
        default="bge-reranker-v2-m3",
        description="发现页混合检索:精排模型",
    )
    search_min_similarity: float = Field(
        default=0.40,
        description="向量检索相似度下限,低于此值的结果不返回",
    )

    # --- 数字人：可灵 Kling-Avatar 官方 API 直连（ADR 偏离，见 spec §2.2）---
    # 仅数字人 + 内嵌 TTS 两端点直连 api-beijing.klingai.com；其余模型仍走 AstraFlow。
    kling_access_key: SecretStr = SecretStr("")
    kling_secret_key: SecretStr = SecretStr("")
    kling_base_url: str = "https://api-beijing.klingai.com"
    kling_proxy: str = ""

    # --- Phase 2：MockProvider（dev 期演示用，生产 false）---
    mock_provider_enabled: bool = Field(
        default=False,
        description="启用 mock/image provider，生成本地示例图片，不依赖外部服务",
    )

    # --- 工具箱 · 精灵拆分 ---
    toolkit_enabled: bool = Field(default=True, description="一级菜单『工具箱』+ 工具箱端点总开关")
    sprite_matting_enabled: bool = Field(
        default=False,
        description="精灵拆分 AI matting 路径；需 rembg+onnx 模型就位，放好模型后翻 true",
    )
    sprite_max_upload_mb: int = Field(default=25, description="精灵拆分上传图片大小上限（MB）")
    sprite_matting_model: str = Field(
        default="isnet-general-use", description="rembg matting 模型名"
    )
    sprite_run_url_expiry_seconds: int = Field(
        default=86400, description="精灵拆分结果预签名下载 URL 有效期（秒），默认 24h"
    )
    sprite_retention_days: int = Field(
        default=14, description="精灵拆分 US3 结果保留天数，超期由 cleanup cron 删"
    )
    tts_preview_retention_days: int = Field(
        default=7, description="TTS 试听音频 US3 对象保留天数,超期由 cron 清理"
    )
    sprite_max_count: int = Field(
        default=2000,
        description="精灵拆分单次最多输出的 sprite 数，超过则拒绝并提示调高最小面积",
    )

    # --- Phase 3：MockVideoProvider（dev 期演示用，生产 false）---
    mock_video_provider_enabled: bool = Field(
        default=False,
        description="启用 mock/video provider，生成本地示例视频，不依赖外部服务",
    )
    mock_text_provider_enabled: bool = Field(
        default=False,
        description=(
            "启用 mock/text 文本模型（画布联调与 e2e 用；提示词含「[模拟失败]」时失败），生产 false"
        ),
    )

    # 异步轮询需要为长视频任务预留足够的生成时间。
    video_poll_timeout_minutes: int = Field(default=75, description="poll_generation 总超时分钟")
    video_preparation_concurrency: int = Field(
        default=1,
        ge=1,
        le=4,
        description="每个 worker 进程共享的视频探测／转码并发上限；下载与模型请求不占名额",
    )
    discover_cache_warmup_enabled: bool = Field(
        default=True,
        description=(
            "API 启动后后台预热并每 240s 刷新发现页两份进程内全局缓存"
            "（标签统计 + 关键词计数，TTL 300s）；测试环境关"
        ),
    )
    max_in_flight_generations_per_user: int = Field(
        default=3,
        description=(
            "单个用户同时在途（queued / running）的 generation 上限；"
            "create 超过即 409（spec 2026-08-27-generation-feed §4）"
        ),
    )

    # --- 画布模块（接口约定 §11）---
    canvas_enabled: bool = Field(
        default=False,
        description="画布总开关；关闭时画布全部接口 404、导航不显示。生产试点前保持关闭",
    )
    canvas_open_to_all: bool = Field(
        default=False,
        description="画布全员开放；关闭时只有开通了画布的二级团队成员与 system_admin 能用",
    )
    canvas_max_nodes: int = Field(default=200, ge=1, le=1000, description="单张画布节点上限")
    canvas_sweep_interval_seconds: int = Field(
        default=60, ge=10, le=3600, description="画布运行兜底扫描周期（秒）"
    )
    canvas_builtin_examples_sync_enabled: bool = Field(
        default=True,
        description="API 启动后把仓库里的画布内置示例写进库与对象存储（幂等）；测试环境关",
    )

    digital_human_poll_timeout_minutes: int = Field(
        default=120,
        description="数字人 poll_generation 总超时分钟；长口播视频可能显著超过普通视频",
    )
    video_poll_initial_delay_seconds: int = Field(default=15, description="首次轮询延迟秒数")
    video_poll_max_delay_seconds: int = Field(default=60, description="退避封顶秒数")

    # --- run_generation submit 阶段：上游瞬时 502/5xx retry ---
    # 火山 DCDN 边缘节点亚秒级抖动很常见 (1.25s 内就返 502),3 次指数退避 (1s/4s/16s,
    # ×4 递增) 大概率消化掉,用户体感「卡一下但成功」。非 retryable error (4xx/
    # content_filtered/unauthorized 等) 立即 fail,不进 retry 路径。
    submit_retry_attempts: int = Field(
        default=3,
        description="provider.generate 上游 retryable 错误的额外重试次数（不含首次）",
    )
    submit_retry_initial_delay_seconds: float = Field(
        default=1.0, description="submit retry 第一次退避秒数 (×4 递增)"
    )

    # --- 部署：前端日志收集（默认关，生产开） ---
    frontend_log_reporting_enabled: bool = Field(
        default=False,
        description=(
            "启用 POST /api/v1/logs/frontend 端点，前端 console.error 上报到 structlog/Loki"
        ),
    )

    # --- 部署：飞书告警机器人 webhook（可空，留空则不告警） ---
    feishu_alert_webhook_url: SecretStr = SecretStr("")
    feishu_alert_webhook_secret: SecretStr = SecretStr("")

    # --- 部署：数据库健康监控 / 飞书告警阈值 ---
    db_alert_enabled: bool = Field(
        default=True,
        description="启用 worker 每 5 分钟检查 PostgreSQL 健康水位并发飞书告警。",
    )
    db_alert_connection_usage_warn_ratio: float = Field(
        default=0.8,
        description="连接使用率 P2 阈值：pg_stat_activity count / max_connections。",
    )
    db_alert_connection_usage_critical_ratio: float = Field(
        default=0.9,
        description="连接使用率 P1 阈值：pg_stat_activity count / max_connections。",
    )
    db_alert_oldest_transaction_seconds: int = Field(
        default=900,
        description="最老事务持续秒数 P2 阈值；长事务会阻止 vacuum 回收空间。",
    )
    db_alert_dead_tuple_ratio: float = Field(
        default=0.2,
        description="generations 表死元组占比 P2 阈值。",
    )
    db_alert_dead_tuple_min_count: int = Field(
        default=5000,
        description="generations 表死元组告警的最小 dead tuple 数，避免小表噪音。",
    )
    db_alert_database_size_bytes: int = Field(
        default=30 * 1024 * 1024 * 1024,
        description="pg_database_size(current_database()) P2 阈值；不含 UDB 托管层日志/系统文件。",
    )

    # --- 部署：UCloud CloudMonitor 托管资源指标（UDB/UHost/UMem/US3） ---
    ucloud_cloudmonitor_enabled: bool = Field(
        default=False,
        description="启用 /metrics scrape 前刷新 UCloud CloudMonitor 指标。",
    )
    ucloud_cloudmonitor_alert_enabled: bool = Field(
        default=True,
        description="启用 worker 每 5 分钟检查 UCloud CloudMonitor 水位并发飞书告警。",
    )
    ucloud_cloudmonitor_endpoint_url: str = "https://api.ucloud-global.com"
    ucloud_cloudmonitor_public_key: SecretStr = SecretStr("")
    ucloud_cloudmonitor_private_key: SecretStr = SecretStr("")
    ucloud_cloudmonitor_region: str = "hk"
    ucloud_cloudmonitor_project_id: str = ""
    ucloud_cloudmonitor_scrape_ttl_seconds: int = Field(
        default=60,
        description="CloudMonitor 指标缓存 TTL，避免 Prometheus 多进程 scrape 打爆 UCloud API。",
    )
    ucloud_cloudmonitor_timeout_seconds: float = 8.0

    # --- 部署：AstraFlow 成本日报（worker 每天 19:00 Asia/Shanghai 发飞书） ---
    ucloud_cost_report_enabled: bool = False
    ucloud_cost_report_endpoint_url: str = "https://api.ucloud-global.com"
    ucloud_cost_report_public_key: SecretStr = SecretStr("")
    ucloud_cost_report_private_key: SecretStr = SecretStr("")
    ucloud_cost_report_project_id: str = ""
    ucloud_cost_report_timezone: str = "Asia/Shanghai"
    ucloud_cost_report_recent_days: int = 7
    ucloud_cost_report_top_n: int = 5
    ucloud_cost_report_timeout_seconds: float = 15.0
    ucloud_cost_report_feishu_webhook_url: SecretStr = SecretStr("")
    ucloud_cost_report_feishu_webhook_secret: SecretStr = SecretStr("")

    ucloud_cloudmonitor_udb_resource_id: str = ""
    ucloud_cloudmonitor_udb_resource_name: str = "box-forge-pg"
    ucloud_cloudmonitor_uhost_resource_id: str = ""
    ucloud_cloudmonitor_uhost_resource_name: str = "box-forge-prod-01"
    ucloud_cloudmonitor_umem_resource_id: str = ""
    ucloud_cloudmonitor_umem_resource_name: str = "box-forge-redis"
    ucloud_cloudmonitor_us3_resource_id: str = ""
    ucloud_cloudmonitor_us3_resource_name: str = "box-forge-prod"

    ucloud_udb_alert_disk_usage_warn_percent: float = 70.0
    ucloud_udb_alert_disk_usage_critical_percent: float = 85.0
    ucloud_udb_alert_mem_usage_warn_percent: float = 85.0
    ucloud_udb_alert_connection_warn_count: float = 75.0
    ucloud_udb_alert_connection_critical_count: float = 90.0

    ucloud_uhost_alert_cpu_usage_warn_percent: float = 80.0
    ucloud_uhost_alert_cpu_usage_critical_percent: float = 90.0
    ucloud_uhost_alert_memory_usage_warn_percent: float = 80.0
    ucloud_uhost_alert_memory_usage_critical_percent: float = 90.0
    ucloud_uhost_alert_root_disk_usage_warn_percent: float = 75.0
    ucloud_uhost_alert_root_disk_usage_critical_percent: float = 85.0
    ucloud_uhost_alert_data_disk_usage_warn_percent: float = 75.0
    ucloud_uhost_alert_data_disk_usage_critical_percent: float = 85.0

    ucloud_umem_alert_memory_usage_warn_percent: float = 75.0
    ucloud_umem_alert_memory_usage_critical_percent: float = 85.0
    ucloud_umem_alert_bandwidth_usage_warn_percent: float = 75.0
    ucloud_umem_alert_bandwidth_usage_critical_percent: float = 85.0
    ucloud_umem_alert_max_latency_ms: float = Field(
        default=1000.0,
        description="UMem uredis_max_rt P2 阈值，单位 ms；UCloud 原始指标单位是 us。",
    )

    ucloud_us3_alert_total_storage_bytes: int = 400 * 1024 * 1024 * 1024
    ucloud_us3_alert_4xx_count: float = 100.0

    # --- CLI PAT（Personal Access Token）---
    api_token_default_ttl_days: int = Field(default=90, description="PAT 默认有效期（天）")
    api_token_max_ttl_days: int = Field(default=365, description="PAT 最长有效期（天）")
    api_token_max_active_per_user: int = Field(
        default=10, description="每用户最多同时存活的 PAT 数量"
    )

    @field_validator("openai_base_url")
    @classmethod
    def _openai_url(cls, value: str) -> str:
        value = value.strip().rstrip("/")
        if not value:
            return ""
        try:
            url = httpx.URL(value)
        except httpx.InvalidURL as exc:
            raise ValueError("invalid API base URL") from exc
        if (
            url.scheme not in {"http", "https"}
            or not url.host
            or url.userinfo
            or "?" in value
            or "#" in value
            or any(c.isspace() for c in value)
        ):
            raise ValueError("expected HTTP(S) API base URL without credentials, query or fragment")
        return value

    @field_validator("openai_text_models", "openai_image_models")
    @classmethod
    def _openai_models(cls, value: str, info: ValidationInfo) -> str:
        names = dict.fromkeys(name.strip() for name in value.split(",") if name.strip())
        if names and not info.data.get("openai_base_url"):
            raise ValueError("openai_base_url is required when configuring models")
        # generations.model_id 为 VARCHAR(64)，包含隔离文本与图片的命名空间。
        capability = "text" if info.field_name == "openai_text_models" else "image"
        prefix = OPENAI_MODEL_PREFIX[capability]
        for name in names:
            if len(prefix + name) > 64 or not re.fullmatch(MODEL_ID_PATTERN, name):
                raise ValueError(
                    f"expected {MODEL_ID_PATTERN}, at most {64 - len(prefix)} characters"
                )
        return ",".join(names)

    @field_validator("jwt_secret")
    @classmethod
    def _jwt_secret_min_length(cls, v: SecretStr) -> SecretStr:
        if len(v.get_secret_value()) < 32:
            raise ValueError("BOX_FORGE_JWT_SECRET must be at least 32 chars")
        return v

    @property
    def admin_open_ids_set(self) -> frozenset[str]:
        return frozenset(s.strip() for s in self.admin_feishu_open_ids.split(",") if s.strip())

    @property
    def feishu_allowed_tenant_keys_set(self) -> frozenset[str]:
        return frozenset(s.strip() for s in self.feishu_allowed_tenant_keys.split(",") if s.strip())

    @property
    def s3_cors_allowed_origins_list(self) -> list[str]:
        return [s.strip() for s in self.s3_cors_allowed_origins.split(",") if s.strip()]

    @property
    def feishu_enabled(self) -> bool:
        return bool(self.feishu_app_id and self.feishu_app_secret.get_secret_value())

    @property
    def ucloud_enabled(self) -> bool:
        return bool(self.ucloud_api_key.get_secret_value())

    @property
    def kling_enabled(self) -> bool:
        return bool(
            self.kling_access_key.get_secret_value() and self.kling_secret_key.get_secret_value()
        )


def get_settings() -> Settings:
    """提供给 FastAPI Depends 使用的 lazy 入口。"""
    return Settings()  # 每次新建避免单测污染；生产可加 lru_cache
