"""Pharmacy worklists entity: look-back window and the patterns that classify notes."""

import re

REFILL_LOOKBACK_DAYS = 180

NO_ALLERGY = re.compile(r"(nil|none|no|na|n/a|nkda|nka|no known( drug)? allerg(y|ies)|not known)",
                         re.ASCII | re.IGNORECASE)
PREGNANCY_NOT_RELEVANT = re.compile(r"(not applicable|n/?a|no|not pregnant|none)",
                                     re.ASCII | re.IGNORECASE)
