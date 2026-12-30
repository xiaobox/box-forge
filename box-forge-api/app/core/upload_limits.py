"""Shared media upload size limits.

These are user-facing product limits and provider preflight limits, not object
storage limits. Keep UI metadata, upload-url validation, and worker validation
on the same numbers.
"""

MAX_IMAGE_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MiB（default image/reference image）
MAX_STRICT_IMAGE_INPUT_BYTES = 10 * 1024 * 1024  # Providers that document ≤10MB images
MAX_MEDIUM_IMAGE_INPUT_BYTES = 20 * 1024 * 1024  # Providers that document ≤20MB images
MAX_LARGE_IMAGE_INPUT_BYTES = 30 * 1024 * 1024  # Providers that document ≤30MB images (MiniMax-H3)
MAX_AVATAR_IMAGE_UPLOAD_BYTES = MAX_STRICT_IMAGE_INPUT_BYTES  # Kling Avatar image2video
MAX_VIDEO_UPLOAD_BYTES = 200 * 1024 * 1024  # 200 MiB（reference video）
MAX_AUDIO_UPLOAD_BYTES = 100 * 1024 * 1024  # 100 MiB（Vidu/LipSync audio）
MAX_AVATAR_AUDIO_UPLOAD_BYTES = 5 * 1024 * 1024  # Kling Avatar sound_file: ≤5MB

DEFAULT_IMAGE_INPUT_MIME_TYPES = ("image/jpeg", "image/png", "image/webp")
STRICT_JPEG_PNG_IMAGE_MIME_TYPES = ("image/jpeg", "image/png")
# Stable legacy provider contract, independent of future global upload additions.
LEGACY_IMAGE_INPUT_MIME_TYPES = (*DEFAULT_IMAGE_INPUT_MIME_TYPES, "image/bmp")
# Upload API accepts every image MIME that any supported provider slot may consume.
# Per-model slot validation still decides whether a specific generation can use it.
IMAGE_UPLOAD_MIME_TYPES = (*LEGACY_IMAGE_INPUT_MIME_TYPES, "image/gif", "image/tiff")
