"""Appearance setting constants."""

import re

TABLE = "appearance_settings"
FONT_FAMILIES = ("system", "inter", "poppins", "ibm-plex-sans", "roboto", "open-sans",
                 "work-sans", "nunito-sans", "source-sans-3")
FONT_WEIGHTS = (300, 400, 500, 600, 700)
DENSITIES = ("comfortable", "compact")
CARD_COLOR_SOURCES = ("service", "category", "status", "doctor")
CATEGORIES = ("OPD", "Surgery", "Teleconsultation", "Procedure")
STATUSES = ("Scheduled", "Confirmed", "Waiting", "Engaged", "Checked Out", "Cancelled",
            "Not Available", "Pre-Op")
VISIT_NATURES = ("New Consultation", "Follow-up", "Procedure")
COLORS_MAX = 500
HEX = re.compile(r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})")
