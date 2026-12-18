"""Validation of the dictated audio upload."""

from app.common.filters.errors import ApiError, bad_request
from app.modules.ipd_ai.entity.ipd_ai_entity import MAX_AUDIO_BYTES, AUDIO_TYPES, GENERIC_TYPES, MPEG_TYPES


def audio_type(declared: str | None, filename: str, data: bytes) -> str | None:
    """A file that claims to be MP3 must start like one."""
    declared = (declared or "").strip().lower()
    mpeg = data[:3] == b"ID3" or (len(data) >= 3 and data[0] == 0xFF and data[1] & 0xE0 == 0xE0)
    if declared in AUDIO_TYPES:
        if declared in MPEG_TYPES:
            return "audio/mpeg" if mpeg else None
        return {"audio/m4a": "audio/x-m4a", "audio/wave": "audio/wav",
                "audio/x-wav": "audio/wav"}.get(declared, declared)
    name = (filename or "").replace("\\", "/").split("/")[-1]
    stem, dot, extension = name.rpartition(".")
    extension = f".{extension.strip().lower()}" if dot and stem else ""
    if declared in GENERIC_TYPES and extension in (".mp3", ".mpeg", ".mpga") and mpeg:
        return "audio/mpeg"
    return None


def checked_audio(file: tuple | None, multipart: bool) -> tuple[bytes, str]:
    """readAudioUpload, over the file the router already read."""
    if not multipart:
        raise bad_request("Request is not multipart")
    if file is None:
        raise bad_request("No audio file uploaded")
    filename, declared, data = file
    if len(data) > MAX_AUDIO_BYTES:
        raise ApiError(413, "Audio file is too large. Maximum size is 14 MB.")
    if not data:
        raise bad_request("Uploaded audio file is empty")
    mime = audio_type(declared, filename, data)
    if not mime:
        raise bad_request("Unsupported audio format")
    return data, mime
