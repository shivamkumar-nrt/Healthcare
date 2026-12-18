"""Patient portal records: clinic zone, duration vocabulary and the SQL doctor-join fragments."""

import re
from zoneinfo import ZoneInfo

CLINIC_ZONE = ZoneInfo("Asia/Kolkata")
SHOWN_PLANS = ("ADVISED", "CONVERTED", "EXPIRED")
FINAL = ("Report Ready", "Report Sent", "Delivered")
WORDS = {"half": 0.5, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
          "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12,
          "fifteen": 15, "twenty": 20, "thirty": 30}
DURATION = re.compile(r"(?:for\s+|x\s*)?([0-9]+(?:\.[0-9]+)?|[a-z]+)\s*"
                       r"(days?|d|din|weeks?|wks?|w|months?|mths?|m|years?|yrs?)?\.?")
DOCTOR = (' LEFT JOIN users {0} ON {0}.id = {1} AND {0}."deletedAt" IS NULL'
           ' LEFT JOIN user_profiles {0}p ON {0}p."userId" = {0}.id AND {0}p."deletedAt" IS NULL')


def columns(alias: str) -> str:
    return (f' {alias}.id AS {alias}id, {alias}.email AS {alias}email,'
            f' {alias}p."firstName" AS {alias}first, {alias}p."lastName" AS {alias}last')
