"""Realtime streams: SSE headers and stream timing constants."""

HEARTBEAT_SECONDS = 25
CALENDAR_LIMIT = 100
STREAM_HEADERS = {"Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform",
                  "Connection": "keep-alive", "X-Accel-Buffering": "no"}


# Nest's SseStream (the pharmacy @Sse route) sends these, and a blank line when it opens.
SSE_HEADERS = {"Content-Type": "text/event-stream", "Connection": "keep-alive",
               "Cache-Control": "private, no-cache, no-store, must-revalidate, max-age=0,"
                               " no-transform",
               "Pragma": "no-cache", "Expire": "0", "X-Accel-Buffering": "no"}
