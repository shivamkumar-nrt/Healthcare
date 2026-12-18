"""The query string as Fastify hands it to a DTO: a repeated key becomes a list."""

from fastapi import Request


def query_object(request: Request) -> dict:
    values: dict[str, list[str]] = {}
    for key, value in request.query_params.multi_items():
        values.setdefault(key, []).append(value)
    return {k: v[0] if len(v) == 1 else v for k, v in values.items()}
