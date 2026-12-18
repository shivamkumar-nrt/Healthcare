"""Pharmacy management business logic: delegates to the pharmacy operators service."""

from fastapi import Request

from app.common.guards.auth import User
from app.modules.pharmacy_operators.service import pharmacy_operators_service as operators


def get_management(request: Request, user: User) -> dict:
    return operators.get_management(request, user)


def update_management(request: Request, user: User, body: dict) -> dict:
    return operators.update_management(request, user, body)
