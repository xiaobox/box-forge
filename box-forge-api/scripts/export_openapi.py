"""Export FastAPI OpenAPI schema to openapi.json.

用法：
    uv run python -m scripts.export_openapi   # 推荐（从 box-forge-api/ 运行）

输出到 box-forge-api/openapi.json（相对于本脚本所在目录的上级）。

注意：
- 纯 schema 内省，不触发 DB / Redis / lifespan
- JSON 输出 indent=2 + sort_keys=True + ensure_ascii=False，保证二进制幂等
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

# Ensure the repo root (box-forge-api/) is on sys.path when run as a plain script
_repo_root = Path(__file__).parent.parent
if str(_repo_root) not in sys.path:
    sys.path.insert(0, str(_repo_root))

from app.main import app  # noqa: E402

OUTPUT = Path(__file__).parent.parent / "openapi.json"


def main() -> None:
    schema = app.openapi()
    with OUTPUT.open("w", encoding="utf-8") as fp:
        json.dump(schema, fp, indent=2, sort_keys=True, ensure_ascii=False)
        fp.write("\n")  # trailing newline for clean git diffs
    print(f"wrote {OUTPUT} ({OUTPUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
