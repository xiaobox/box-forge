"""聚合 v1 router。"""

from fastapi import APIRouter

from app.api.v1.admin import admin_router
from app.api.v1.api_tokens import router as api_tokens_router
from app.api.v1.assets import router as assets_router
from app.api.v1.auth import router as auth_router
from app.api.v1.canvas_assets import router as canvas_assets_router
from app.api.v1.canvas_models import router as canvas_models_router
from app.api.v1.canvas_runs import router as canvas_runs_router
from app.api.v1.canvas_sse import router as canvas_sse_router
from app.api.v1.canvas_templates import router as canvas_templates_router
from app.api.v1.canvases import router as canvases_router
from app.api.v1.collections import router as collections_router
from app.api.v1.discover import router as discover_router
from app.api.v1.favorites import router as favorites_router
from app.api.v1.generations import router as generations_router
from app.api.v1.logs import router as logs_router
from app.api.v1.meta import router as meta_router
from app.api.v1.models import router as models_router
from app.api.v1.projects import router as projects_router
from app.api.v1.prompt_templates import router as prompt_templates_router
from app.api.v1.sse import router as sse_router
from app.api.v1.teams import router as teams_router
from app.api.v1.toolkit import router as toolkit_router
from app.api.v1.tts import router as tts_router

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(admin_router)
api_router.include_router(auth_router)
api_router.include_router(canvases_router)
api_router.include_router(canvas_runs_router)
api_router.include_router(canvas_sse_router)
api_router.include_router(canvas_assets_router)
api_router.include_router(canvas_models_router)
api_router.include_router(canvas_templates_router)
api_router.include_router(assets_router)
api_router.include_router(api_tokens_router)
api_router.include_router(collections_router)
api_router.include_router(discover_router)
api_router.include_router(favorites_router)
api_router.include_router(generations_router)
api_router.include_router(sse_router)
api_router.include_router(models_router)
api_router.include_router(projects_router)
api_router.include_router(prompt_templates_router)
api_router.include_router(logs_router)
api_router.include_router(meta_router)
api_router.include_router(teams_router)
api_router.include_router(toolkit_router)
api_router.include_router(tts_router)
