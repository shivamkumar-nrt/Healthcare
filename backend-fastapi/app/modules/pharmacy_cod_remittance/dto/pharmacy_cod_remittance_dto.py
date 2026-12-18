"""Request validation schemas for COD remittances."""

from app.core.pharmacy_http import (choice, date_field, list_of, money, text_field, uuid_field,
                                    whole)
from app.modules.pharmacy_cod_remittance.entity.pharmacy_cod_remittance_entity import MODES, STATUSES

OUTSTANDING = {"branchId": uuid_field("branchId", True)}
LIST = {"page": whole("page", 1), "limit": whole("limit", 1, 100),
        "sortBy": text_field("sortBy", 60), "courierId": uuid_field("courierId", True),
        "status": choice("status", STATUSES, True), "from": date_field("from", True),
        "to": date_field("to", True)}
LINE = {"deliveryId": uuid_field("deliveryId"), "amountRemitted": money("amountRemitted", False)}
CREATE = {"courierId": uuid_field("courierId"),
          "remittanceRef": text_field("remittanceRef", 80, False, 3),
          "remittedOn": date_field("remittedOn"), "mode": choice("mode", MODES, True),
          "bankLedgerId": uuid_field("bankLedgerId", True), "notes": text_field("notes", 1000),
          "lines": list_of("lines", LINE, 1, 300)}
