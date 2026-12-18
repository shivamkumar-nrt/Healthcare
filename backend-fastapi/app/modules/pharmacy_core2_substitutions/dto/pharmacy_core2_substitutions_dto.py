"""Request and query validation schemas for substitutions."""

from app.core.dto import Field
from app.core.pharmacy_http import flag, text_field, uuid_field

CREATE = {
    "prescribedMedicineId": uuid_field("prescribedMedicineId"),
    "substituteMedicineId": uuid_field("substituteMedicineId"),
    "isBidirectional": flag("isBidirectional"),
    "notes": text_field("notes", 500),
}
QUERY = {"prescribedMedicineId": uuid_field("prescribedMedicineId", True),
         "includeInactive": Field((lambda v: v in ("true", "false", "1", "0"),
                                  "includeInactive must be a boolean string"),
                                  optional=True)}
OPTIONS = {"prescribedMedicineId": uuid_field("prescribedMedicineId")}
