"""生成模型的标识规则，供配置、注册和发现页查询共用。"""

MODEL_ID_PATTERN = r"[A-Za-z0-9._:/-]+"
OPENAI_MODEL_PREFIX = {"text": "openai/text/", "image": "openai/image/"}
