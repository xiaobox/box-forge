"""IndexTTS 音色表。

只列出预设音色。克隆模式使用运行时上传的音频。
"""

from __future__ import annotations

from app.providers.ucloud._common import TtsVoice

INDEX_TTS_VOICES: tuple[TtsVoice, ...] = (
    TtsVoice(
        voice_id="jack_cheng",
        name="杰克·成",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="sales_voice",
        name="销售音色",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="crystla_liu",
        name="水晶刘",
        languages=("zh",),
        gender="female",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="stephen_chow",
        name="星爷腔调",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="xiaoyueyue",
        name="小玥玥",
        languages=("zh",),
        gender="female",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="mkas",
        name="MKAS",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="entertain",
        name="娱乐播报",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="novel",
        name="小说演播",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
    TtsVoice(
        voice_id="movie",
        name="影视配音",
        languages=("zh",),
        gender="male",
        description="内置音色",
        sample_text_lang="zh",
    ),
)
