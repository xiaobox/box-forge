"""画布执行器自己写下的错误码（spec §7.8）：节点运行上的码与给用户看的中文说明，以及取消生成时
写在生成行上的码与说明。单独成模块，状态投影等只要码的地方不必导入执行器（连带 arq）。"""

from __future__ import annotations

from app.services.generation_service import JOB_ENQUEUE_FAILED_CODE

ACCOUNT_UNAVAILABLE_CODE = "account_unavailable"
SUBMIT_FAILED_CODE = "submit_failed"
GENERATION_FAILED_CODE = "generation_failed"
# 执行器自己写到节点运行上的错误码 → 给用户看的中文说明（全集；前端按码显示，与
# 画布问题码 PROBLEM_CODES 不重叠）。其余错误码来自生成本身，按生成页同一张表映射。
EXECUTOR_ERRORS: dict[str, str] = {
    ACCOUNT_UNAVAILABLE_CODE: "账号不可用",
    SUBMIT_FAILED_CODE: "提交失败，请重试",
    JOB_ENQUEUE_FAILED_CODE: "提交失败，请重试",
    GENERATION_FAILED_CODE: "生成失败，请重试",
}
# 运行已不能继续时，取消崩在入队之前、从没入过队的生成：写在生成行上的码与说明
GENERATION_CANCELLED_CODE = "canvas_cancelled"
GENERATION_CANCELLED_MESSAGE = "画布运行已停止，这次生成没有开始"
