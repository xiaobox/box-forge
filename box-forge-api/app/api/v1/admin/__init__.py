"""admin 子包：聚合各管理中心模块到单一 admin_router（prefix=/admin）。

F4/F5/F7/F8 各自 `app/api/v1/admin/<module>.py` 挂同一 admin_router，
`v1/__init__.py` 只 include 一次 admin_router，不再被每个 admin feature 反复改。
第 4 批 4b：画布模版列表（canvas_templates）、成员画布列表（user_canvases）。
"""

from fastapi import APIRouter

from app.api.v1.admin.canvas_templates import router as canvas_templates_router
from app.api.v1.admin.features import router as features_router
from app.api.v1.admin.model_policies import router as model_policies_router
from app.api.v1.admin.projects import router as projects_router
from app.api.v1.admin.stats import router as stats_router
from app.api.v1.admin.teams import router as teams_router
from app.api.v1.admin.usage import router as usage_router
from app.api.v1.admin.user_canvases import router as user_canvases_router
from app.api.v1.admin.users import router as users_router

admin_router = APIRouter(prefix="/admin")
admin_router.include_router(projects_router)
admin_router.include_router(teams_router)
admin_router.include_router(users_router)
admin_router.include_router(usage_router)
admin_router.include_router(model_policies_router)
admin_router.include_router(stats_router)
admin_router.include_router(canvas_templates_router)
admin_router.include_router(user_canvases_router)
admin_router.include_router(features_router)
