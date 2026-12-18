"""Ops reports constants: cost columns to redact, sum columns and ignored audit keys."""

RECOVERY_COSTS = ("writtenOffValue", "returnedValue", "settledValue", "unrecoveredValue")
RECOVERY_SUMS = ("writtenOffValue", "writtenOffQty", "returnedValue", "returnedQty",
                 "settledValue")
AUDIT_IGNORED = ("updatedAt", "createdAt", "deletedAt", "version")
MOVEMENT_CLASSES = ("fast", "medium", "slow", "non-moving", "never-sold")
