"""NestJS exposes no HTTP routes for ai-rag; the empty router keeps the module loader happy."""

from fastapi import APIRouter

router = APIRouter()
