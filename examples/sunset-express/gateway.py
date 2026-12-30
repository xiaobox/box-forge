"""Local OpenAI-compatible fixtures for the Sunset Express canvas. No inference."""

from base64 import b64encode
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

ROOT = Path(__file__).resolve().parent
ART = ROOT / "template" / "files" / "sunset-express"
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class ImagePrompt(BaseModel):
    prompt: str


@app.post("/v1/chat/completions")
def storyboard() -> dict:
    text = (ART / "story.txt").read_text(encoding="utf-8").strip()
    message = {"role": "assistant", "content": text}
    return {"choices": [{"message": message, "finish_reason": "stop"}]}


@app.post("/v1/images/generations")
def keyframe(request: ImagePrompt) -> dict:
    # The upstream script is shared by all shots. Match the shot-specific cues.
    prompt = request.prompt.casefold()
    if "雪" in prompt or "snow" in prompt:
        image = ROOT / "snow.jpg"
    elif "灯塔" in prompt or "lighthouse" in prompt:
        image = ART / "coast.jpg"
    elif "霓虹" in prompt or "neon" in prompt:
        image = ART / "city.jpg"
    elif "石拱桥" in prompt or "bridge" in prompt:
        image = ART / "bridge.jpg"
    else:
        raise HTTPException(400, "Try lighthouse, bridge, snow or neon in this local demo.")
    return {"data": [{"b64_json": b64encode(image.read_bytes()).decode("ascii")}]}
