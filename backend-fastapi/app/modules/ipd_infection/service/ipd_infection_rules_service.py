"""Infection control rules apart from the queries. Port of ipd-infection.ts."""

import math
import re
from datetime import date

from app.core import ipd_second as db
from app.core.ipd_days import shift
from app.modules.ipd_infection.entity.ipd_infection_entity import (  # noqa: F401
    ACCESS_TARGET_PERCENT, ALIASES, AWARE, COMPANIONS, GROUPS, INFECTION_TYPES, PRECAUTIONS,
    RANK)


def round1(value: float):
    return db.num(math.floor(value * 10 + 0.5) / 10)


def _days(start: str, end: str) -> int:
    return (date.fromisoformat(end) - date.fromisoformat(start)).days


def stay_day(admission_date: str, onset: str) -> int:
    return _days(admission_date, onset) + 1


def acquisition(admission_date: str, onset: str) -> str:
    return "Hospital" if stay_day(admission_date, onset) >= 3 else "Present on admission"


def case_problem(dto: dict, admission_date: str, today: str) -> str | None:
    if dto["infectionType"] == "Other" and len((dto.get("otherType") or "").strip()) < 3:
        return "Name the infection."
    onset = dto["onsetDate"]
    try:
        date.fromisoformat(onset)
    except ValueError:
        return "Onset must be a date (YYYY-MM-DD)."
    if onset > today:
        return "Onset cannot be in the future."
    if onset < shift(admission_date, -30):
        return "Onset cannot be more than 30 days before admission."
    return None


def stay_at_onset(stays: list[tuple[str, str | None]], onset: str) -> int:
    """Index of the latest (start, end) stay covering the onset day; -1 with no stay."""
    if not stays:
        return -1
    covering = [i for i, (start, end) in enumerate(stays)
                if start <= onset and (end is None or end >= onset)]
    if covering:
        return covering[-1]
    return 0 if onset < stays[0][0] else len(stays) - 1


def find_clusters(cases: list, window: int, minimum: int, today: str) -> list:
    groups: dict = {}
    for case in cases:
        if (case["acquisition"] != "Hospital" or case["status"] == "Ruled out"
                or not case["wardId"]):
            continue
        organism = re.sub(r"\s+", " ", (case["organism"] or "").strip())
        key = (str(case["wardId"]), f"organism:{organism.lower()}" if organism
               else f"type:{case['infectionType']}")
        group = groups.setdefault(key, {
            "label": organism or case["infectionType"], "wardId": key[0],
            "wardName": "Ward" if case["wardName"] is None else case["wardName"], "items": []})
        group["items"].append((str(case["onsetDate"]), str(case["id"])))

    clusters = []
    for group in groups.values():
        items = sorted(group["items"])
        current, segments, start = None, [], 0
        for end, (onset, _) in enumerate(items):
            while _days(items[start][0], onset) >= window:
                start += 1
            if end - start + 1 < minimum:
                continue
            if current and start <= current[1]:
                current[1] = end
            else:
                if current:
                    segments.append(current)
                current = [start, end]
        if current:
            segments.append(current)
        for first, last in segments:
            members = items[first:last + 1]
            clusters.append({
                "wardId": group["wardId"], "wardName": group["wardName"], "label": group["label"],
                "caseIds": [i for _, i in members], "firstOnset": members[0][0],
                "lastOnset": members[-1][0], "active": _days(members[-1][0], today) < window})
    clusters.sort(key=lambda c: db.locale_key(c["wardName"]))
    clusters.sort(key=lambda c: (c["active"], c["lastOnset"]), reverse=True)
    return clusters


def antibiotic_of(generic: str | None, therapeutic_class: str | None,
                  tagged: bool) -> tuple[str, str] | None:
    """(name, AWaRe group) from the generic name, or None if it is not an antibiotic."""
    words = re.sub(r"[^a-z]+", " ", (generic or "").lower()).strip()
    padded = f" {words} "
    found: dict[str, tuple] = {}

    def add(canonical, group, at):
        found.setdefault(canonical, (at, canonical, group))

    for alias, canonical in ALIASES.items():
        if (at := padded.find(f" {alias} ")) >= 0:
            add(canonical, AWARE[canonical], at)
    for name, group in AWARE.items():
        if (at := padded.find(f" {name} ")) >= 0:
            add(name, group, at)
    if "benzathine benzylpenicillin" in found:
        found.pop("benzylpenicillin", None)
    if not found:
        if tagged or re.search(r"antibiot|antibacter|antimicrob", therapeutic_class or "", re.I):
            return (generic or "").strip() or "Unnamed antibiotic", "Unclassified"
        return None
    group = max((g for _, _, g in found.values()), key=RANK.get)
    for word, canonical in COMPANIONS.items():
        if (at := padded.find(f" {word} ")) >= 0:
            add(canonical, None, at)
    names = [name for _, name, _ in sorted(found.values(), key=lambda f: f[0])]
    return " + ".join([names[0][:1].upper() + names[0][1:], *names[1:]]), group


def _ward(ward_id, name: str) -> dict:
    return {"wardId": ward_id, "wardName": name, "patientDays": 0, "doses": 0,
            "byGroup": dict.fromkeys(GROUPS, 0), "patients": set(), "dot": set()}


def _finish(ward: dict, dot: int, patients: int) -> dict:
    groups, days = ward["byGroup"], ward["patientDays"]
    classified = groups["Access"] + groups["Watch"] + groups["Reserve"]
    return {
        "wardId": ward["wardId"], "wardName": ward["wardName"], "patientDays": days,
        "patientsOnAntibiotics": patients, "doses": ward["doses"], "daysOfTherapy": dot,
        "dotPer1000PatientDays": round1(dot / days * 1000) if days > 0 else None,
        "byGroup": groups,
        "accessPercent": math.floor(groups["Access"] / classified * 100 + 0.5)
        if classified else None,
    }


def stewardship_summary(rows: list, wards: list) -> dict:
    per_ward: dict = {}

    def ensure(ward_id, name):
        return per_ward.setdefault(ward_id or "none", _ward(ward_id, name))

    for ward in wards:
        ensure(ward["wardId"], ward["wardName"])["patientDays"] = round1(ward["patientDays"])
    drugs: dict = {}
    for row in rows:
        antibiotic = antibiotic_of(row["genericName"], row["therapeuticClass"],
                                   row["isAntibiotic"])
        if not antibiotic or row["doses"] <= 0:
            continue
        name, group = antibiotic
        ward = ensure(row["wardId"], "No ward recorded" if row["wardName"] is None
                      else row["wardName"])
        ward["doses"] += row["doses"]
        ward["patients"].add(row["admissionId"])
        key = (row["admissionId"], name, row["day"])
        if key not in ward["dot"]:
            ward["dot"].add(key)
            ward["byGroup"][group] += 1
        drug = drugs.setdefault(name, {"name": name, "group": group, "doses": 0,
                                       "patients": set(), "dot": set()})
        drug["doses"] += row["doses"]
        drug["patients"].add(row["admissionId"])
        drug["dot"].add(key)

    ward_rows = [_finish(w, len(w["dot"]), len(w["patients"])) for w in per_ward.values()]
    ward_rows.sort(key=lambda w: (-w["daysOfTherapy"], db.locale_key(w["wardName"])))
    total = _ward(None, "All wards")
    everyone: set = set()
    dot, days = 0, 0
    for ward in per_ward.values():
        for group in GROUPS:
            total["byGroup"][group] += ward["byGroup"][group]
        everyone |= ward["patients"]
        total["doses"] += ward["doses"]
        dot += len(ward["dot"])
        days += ward["patientDays"]
    total["patientDays"] = round1(days)
    antibiotics = [{"name": d["name"], "group": d["group"], "daysOfTherapy": len(d["dot"]),
                    "doses": d["doses"], "patients": len(d["patients"])} for d in drugs.values()]
    antibiotics.sort(key=lambda d: (-d["daysOfTherapy"], db.locale_key(d["name"])))
    return {"totals": _finish(total, dot, len(everyone)), "wards": ward_rows,
            "antibiotics": antibiotics}


def surveillance_by_ward(cases: list, wards: list) -> list:
    found: dict = {}

    def ensure(ward_id, name):
        return found.setdefault(ward_id or "none", {
            "wardId": ward_id, "wardName": name, "patientDays": 0, "hospitalAcquired": 0,
            "confirmed": 0, "presentOnAdmission": 0, "haiPer1000PatientDays": None})

    for ward in wards:
        ensure(ward["wardId"], ward["wardName"])["patientDays"] = round1(ward["patientDays"])
    for case in cases:
        if case["status"] == "Ruled out":
            continue
        ward = ensure(str(case["wardId"]) if case["wardId"] else None,
                      "No ward recorded" if case["wardName"] is None else case["wardName"])
        if case["acquisition"] == "Hospital":
            ward["hospitalAcquired"] += 1
            ward["confirmed"] += case["status"] == "Confirmed"
        else:
            ward["presentOnAdmission"] += 1
    for ward in found.values():
        if ward["patientDays"] > 0:
            ward["haiPer1000PatientDays"] = round1(
                ward["hospitalAcquired"] / ward["patientDays"] * 1000)
    return sorted(found.values(),
                  key=lambda w: (-w["hospitalAcquired"], db.locale_key(w["wardName"])))
