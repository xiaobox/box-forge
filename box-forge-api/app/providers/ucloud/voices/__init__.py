"""TTS 音色数据 + 试听短句。

展示名称和描述可本地化，音色 ID 与供应商接口保持一致。
"""

from __future__ import annotations

# 试听固定短句（voice.sample_text_lang → 文案），中文是工坊语气的品牌句，
# 其余语种是同义的欢迎语，供该语种主打音色试听时展示/朗读。每句 ≤40 字符。
SAMPLE_TEXTS: dict[str, str] = {
    "zh": "你好，欢迎来到box-forge，一起把想象锻造成声音。",
    "en": "Hello, welcome to Box Forge.",
    "ja": "こんにちは、ボックスフォージへようこそ。",
    "ko": "안녕하세요, 박스 포지에 오신 것을 환영합니다.",
    "yue": "你好，歡迎嚟到Box Forge。",
    "es": "Hola, bienvenido a Box Forge.",
    "pt": "Olá, bem-vindo à Box Forge.",
    "fr": "Bonjour, bienvenue chez Box Forge.",
    "de": "Hallo, willkommen bei Box Forge.",
    "ru": "Привет, добро пожаловать в Box Forge.",
    "it": "Ciao, benvenuto a Box Forge.",
    "ar": "مرحبًا بكم في بوكس فورج.",
    "id": "Halo, selamat datang di Box Forge.",
    "vi": "Xin chào, chào mừng đến với Box Forge.",
    "th": "สวัสดี ยินดีต้อนรับสู่ Box Forge",
    "hi": "नमस्ते, बॉक्स फोर्ज में आपका स्वागत है।",
    "tr": "Merhaba, Box Forge'a hoş geldiniz.",
    "nl": "Hallo, welkom bij Box Forge.",
    "pl": "Cześć, witamy w Box Forge.",
}
