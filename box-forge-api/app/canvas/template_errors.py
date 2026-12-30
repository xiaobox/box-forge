"""画布模版的错误与给用户看的文案（第 4 批 spec §5.3 / §7.1 / §8.4，计划 C33–C36）。"""

from __future__ import annotations

from typing import Any

TEMPLATE_TOO_LARGE = "这个模版有 {count} 个节点，超过单张画布 {limit} 个的上限"
TEMPLATE_BROKEN = "这个模版的内容现在用不了，请联系模版作者重新发布"


class TemplateTooLarge(Exception):  # noqa: N818
    def __init__(self, count: int, limit: int) -> None:
        super().__init__(TEMPLATE_TOO_LARGE.format(count=count, limit=limit))
        self.count = count
        self.limit = limit


class TemplateBroken(Exception):  # noqa: N818
    """套用时变换结果过不了写入规则（计划 D32）：整次不做，rejected 只进日志。"""

    def __init__(self, rejected: list[tuple[int, str]]) -> None:
        super().__init__(TEMPLATE_BROKEN)
        self.rejected = rejected


TEMPLATE_GONE = "这个模版已经删除了"
EXAMPLE_GONE = "这个示例已经不在了"
TEMPLATE_TITLE_INVALID = "模版名称需要 1–60 个字"
TEMPLATE_CHANGED = "模版刚更新过，请再看一眼"
TEMPLATE_UNAVAILABLE = "原模版已删除或你已不能维护它，可以另存为新模版"
PUBLISH_VERSION_CONFLICT = "模版刚被修改过，请重新打开发布窗口"
MAINTAIN_VERSION_CONFLICT = "这个模版刚被修改过，请刷新后再试"
PUBLISH_STALE = "公开的素材有变化，请再确认一次"
CANVAS_EMPTY = "画布上还没有节点"
CANVAS_NOT_EMPTY = "画布上已经有内容，只能在空白画布上应用模版"
COPY_FAILED = "示例素材没复制成功，请稍后再试"
SYSTEM_ONLY = "只有系统管理员能发布系统模版"
EDIT_VERSION_CONFLICT = "这个模版已被其他人修改，重新载入后再改"
TEMPLATE_INVALID = "模版内容有问题，请检查后再保存"
TEMPLATE_NO_NODES = "模版里至少要有一个节点"
TEMPLATE_NODE_LIMIT = "模版最多 {limit} 个节点"
TEMPLATE_READONLY = "示例模版不能修改，可以通过它新建画布后再改"


class TemplateNotFound(LookupError):  # noqa: N818
    """不存在、已删除、或不能维护：一律同一个错误（防探测，路由 404）。"""


class TemplateReadonly(Exception):  # noqa: N818
    """内置示例任何人都不能改（路由 403 template_readonly，spec 2026-10-07 §7）。"""


class TemplateTitleInvalid(ValueError):  # noqa: N818
    pass


class TemplateChanged(Exception):  # noqa: N818
    """预览之后模版被更新了（409 template_changed，路由附上最新详情）。"""

    def __init__(self, template_id: Any) -> None:
        super().__init__(TEMPLATE_CHANGED)
        self.template_id = template_id


class TemplateUnavailable(Exception):  # noqa: N818
    pass


class TemplateVersionConflict(Exception):  # noqa: N818
    pass


class PublishStale(Exception):  # noqa: N818
    """公开范围在预览之后变了（409 publish_stale）。

    preview 是 template_publish_service.PublishPreview。"""

    def __init__(self, preview: Any) -> None:
        super().__init__(PUBLISH_STALE)
        self.preview = preview


class CanvasEmpty(Exception):  # noqa: N818
    pass


class CanvasNotEmpty(Exception):  # noqa: N818
    pass


class SystemTemplateForbidden(Exception):  # noqa: N818
    pass


class TemplateCopyFailed(Exception):  # noqa: N818
    pass


class TemplateInvalid(Exception):  # noqa: N818
    """编辑器保存的整份文档过不了写入规则（计划 C41）：被拒的位置与原因原样回给前端。
    空文档、节点数超限在跑规则前就拒，换文案、rejected 为空。"""

    def __init__(self, rejected: list[tuple[int, str]], message: str = TEMPLATE_INVALID) -> None:
        super().__init__(message)
        self.rejected = rejected


def clean_template_title(raw: str) -> str:
    """模版名称与画布名称同一套规则（去首尾空白、1–60 字、不含 NUL，spec E5），文案说「模版」。"""
    from app.canvas.service import CanvasInvalid, clean_title

    try:
        return clean_title(raw)
    except CanvasInvalid as exc:
        raise TemplateTitleInvalid(TEMPLATE_TITLE_INVALID) from exc
