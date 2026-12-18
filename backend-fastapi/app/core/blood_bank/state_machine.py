"""Port of blood-bank.state-machine.ts. A refused move is a 409 carrying NestJS's message."""

from datetime import datetime

from app.common.filters.errors import ApiError


class InvalidTransitionError(ApiError):
    def __init__(self, entity: str, source: str, target: str):
        super().__init__(409, f"{entity} cannot move from {source} to {target}")
        self.entity, self.source, self.target = entity, source, target


UNIT_TRANSITIONS = {
    "COLLECTED": ("TESTING", "QUARANTINE", "REJECTED"),
    "TESTING": ("QUARANTINE", "REJECTED"),
    "QUARANTINE": ("TESTING", "RELEASED", "REJECTED"),
    "RELEASED": ("PROCESSED", "DISPOSAL_PENDING"),
    "PROCESSED": ("DISPOSAL_PENDING",),
    "REJECTED": ("DISPOSAL_PENDING",),
    # A refused disposal restores the unit to what it was.
    "DISPOSAL_PENDING": ("DISPOSED", "REJECTED", "RELEASED", "PROCESSED"),
    "DISPOSED": (),
}
COMPONENT_TRANSITIONS = {
    "QUARANTINE": ("AVAILABLE", "REJECTED", "EXPIRED", "DISPOSAL_PENDING"),
    "AVAILABLE": ("RESERVED", "QUARANTINE", "TRANSFERRED", "EXPIRED", "DISPOSAL_PENDING"),
    "RESERVED": ("AVAILABLE", "ISSUED", "EXPIRED"),
    "ISSUED": ("TRANSFUSED", "RETURNED"),
    "TRANSFUSED": (),
    # Returned stock is never auto-released: evaluation decides.
    "RETURNED": ("AVAILABLE", "QUARANTINE", "DISPOSAL_PENDING", "EXPIRED"),
    "TRANSFERRED": ("AVAILABLE", "QUARANTINE", "EXPIRED"),
    "EXPIRED": ("DISPOSAL_PENDING",),
    "REJECTED": ("DISPOSAL_PENDING",),
    "DISPOSAL_PENDING": ("DISPOSED", "AVAILABLE", "QUARANTINE", "EXPIRED", "REJECTED",
                         "RETURNED"),
    "DISPOSED": (),
}
REQUEST_TRANSITIONS = {
    "DRAFT": ("SUBMITTED", "CANCELLED"),
    "SUBMITTED": ("PENDING", "APPROVED", "REJECTED", "CANCELLED"),
    "PENDING": ("APPROVED", "REJECTED", "CANCELLED"),
    "APPROVED": ("PARTIALLY_FULFILLED", "FULFILLED", "CANCELLED"),
    # A return reopens the request: fewer units are now fulfilled than before.
    "PARTIALLY_FULFILLED": ("PARTIALLY_FULFILLED", "APPROVED", "FULFILLED", "CANCELLED",
                            "COMPLETED"),
    "FULFILLED": ("PARTIALLY_FULFILLED", "APPROVED", "COMPLETED"),
    "REJECTED": (), "CANCELLED": (), "COMPLETED": (),
}
CROSS_MATCH_TRANSITIONS = {
    "PENDING": ("COMPATIBLE", "INCOMPATIBLE", "CANCELLED"),
    "COMPATIBLE": ("CANCELLED",), "INCOMPATIBLE": (), "CANCELLED": (),
}
TRANSFER_TRANSITIONS = {
    "DRAFT": ("REQUESTED", "CANCELLED"),
    "REQUESTED": ("APPROVED", "REJECTED", "CANCELLED"),
    "APPROVED": ("DISPATCHED", "CANCELLED"),
    "DISPATCHED": ("IN_TRANSIT", "RECEIVED", "REJECTED"),
    "IN_TRANSIT": ("RECEIVED", "REJECTED"),
    "RECEIVED": (), "REJECTED": (), "CANCELLED": (),
}
DISPOSAL_TRANSITIONS = {
    "PENDING": ("UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED"),
    "UNDER_REVIEW": ("APPROVED", "REJECTED", "CANCELLED"),
    "APPROVED": ("DISPOSED", "CANCELLED"),
    "REJECTED": (), "DISPOSED": (), "CANCELLED": (),
}

# A component may be issued only from RESERVED.
ISSUABLE_COMPONENT_STATUSES = ("RESERVED",)
# Items that count toward available stock for a blood group.
STOCK_COMPONENT_STATUSES = ("AVAILABLE",)
# Statuses from which a component can still expire in the bank.
EXPIRABLE_COMPONENT_STATUSES = ("QUARANTINE", "AVAILABLE", "RESERVED", "RETURNED", "TRANSFERRED")


def can_move(table: dict, source: str, target: str) -> bool:
    return target in table.get(source, ())


def _assert(entity: str, table: dict, source: str, target: str) -> None:
    if not can_move(table, source, target):
        raise InvalidTransitionError(entity, source, target)


def assert_unit_transition(source: str, target: str) -> None:
    _assert("Blood unit", UNIT_TRANSITIONS, source, target)


def assert_component_transition(source: str, target: str) -> None:
    _assert("Blood component", COMPONENT_TRANSITIONS, source, target)


def assert_request_transition(source: str, target: str) -> None:
    _assert("Blood request", REQUEST_TRANSITIONS, source, target)


def assert_cross_match_transition(source: str, target: str) -> None:
    _assert("Cross match", CROSS_MATCH_TRANSITIONS, source, target)


def assert_transfer_transition(source: str, target: str) -> None:
    _assert("Blood transfer", TRANSFER_TRANSITIONS, source, target)


def assert_disposal_transition(source: str, target: str) -> None:
    _assert("Blood disposal", DISPOSAL_TRANSITIONS, source, target)


def assert_disposal_restore_target(previous: str | None, restore_to: str, expires_at: datetime,
                                   now: datetime) -> None:
    """A refused disposal restores the status held before the request, and never to
    Available or Quarantine once expired. Datetimes are aware (as `db` rows are)."""
    if previous is None or previous != restore_to:
        raise InvalidTransitionError("Blood component", "DISPOSAL_PENDING", restore_to)
    if restore_to in ("AVAILABLE", "QUARANTINE") and expires_at <= now:
        raise InvalidTransitionError("Blood component", "DISPOSAL_PENDING", "EXPIRED")
    assert_component_transition("DISPOSAL_PENDING", restore_to)
