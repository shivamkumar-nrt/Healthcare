"""E-way bill request validation schemas."""

import re

from app.core.dto import Field
from app.core.pharmacy_http import choice, date_field, text_field, uuid_field, whole
from app.modules.pharmacy_eway_bills.entity.pharmacy_eway_bills_entity import DOCUMENT_TYPES, MODES

PERIOD = {"dateFrom": date_field("dateFrom", True), "dateTo": date_field("dateTo", True)}
_TRANSPORTER = re.compile(r"[0-9A-Z]{15}")
_NUMBER = re.compile(r"[0-9]{12}")
PREPARE = {
    "documentType": choice("documentType", DOCUMENT_TYPES),
    "documentId": uuid_field("documentId"),
    "transportMode": choice("transportMode", tuple(MODES)),
    "distanceKm": whole("distanceKm", 1, 4000, False),
    "vehicleNo": text_field("vehicleNo", 20), "transporterName": text_field("transporterName", 120),
    "transporterId": Field((lambda v: isinstance(v, str) and bool(_TRANSPORTER.fullmatch(v)),
                            "The transporter ID is a 15-character GSTIN or TRANSIN."),
                           optional=True)}
RECORD = {"ewayBillNo": Field((lambda v: isinstance(v, str) and bool(_NUMBER.fullmatch(v)),
                               "An e-way bill number is 12 digits.")),
          "ewayBillDate": date_field("ewayBillDate"), "validUpto": date_field("validUpto", True)}
