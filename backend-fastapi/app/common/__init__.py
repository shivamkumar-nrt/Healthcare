"""Cross-cutting request pipeline, in the NestJS order.

guards/        throttle, JWT auth, tenant match, permissions, subscription
interceptors/  response envelope, request body limit
filters/       exception handlers (ApiError, validation, HTTP, unhandled)
pipes/         request validation and pagination/query parsing
"""
