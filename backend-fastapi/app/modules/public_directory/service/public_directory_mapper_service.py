"""public-directory.mapper.ts: allow-listed public views for the platform-wide directory.

Doctors arrive as dicts: `id`, `tenantId`, `tenant` (id, name, slug), `profile` (the user_profiles
row), `branchRef` (the home branch row or None) and `departmentRef` (its name or None).
"""

import json
import math
import os
import re
from pathlib import Path

from app.core.public_branch import (
    JS_SPACE, PUBLIC_BRANCH_TYPES, format_branch_address, js_trim,
)

DEFAULT_DIRECTORY_COLOR = "#2596be"
UNSET_APP_NAMES = {"klinivate"}
UNSET_TAGLINES = {"admin dashboard"}
UPLOAD_PREFIX = "/public/uploads/"
MAX_LIST_ITEMS = 12
MAX_ITEM_LENGTH = 300
GENDER_LABELS = {"male": "Male", "female": "Female", "other": "Other"}

_SPACES = re.compile(f"[{JS_SPACE}]+")
_HEX_COLOR = re.compile(r"#[0-9a-f]{3,8}", re.IGNORECASE)
HTTP_URL = re.compile(r"https?://[^\s\"'<>]+", re.IGNORECASE)
_HTTPS_URL = re.compile(r"https://[^\s\"'<>]+", re.IGNORECASE)
_LINE_BREAK = re.compile(r"\r?\n")
_SAMPLE_SECTIONS = {
    section["sectionKey"]: section["content"]
    for section in json.loads(
        (Path(__file__).parents[2] / "cms_landing" / "defaults.json").read_text("utf-8"))["sections"]
}


def site_url(slug) -> str | None:
    """resolveTenantPublicBaseUrl: the clinic's slug as a subdomain of ROOT_DOMAIN."""
    root = (os.environ.get("ROOT_DOMAIN", "").strip()
            or os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN", "").strip())
    slug = js_trim(slug) if isinstance(slug, str) else ""
    if not root or not slug:
        return None
    local = root.startswith("localhost") or "localtest.me" in root
    return f"{'http' if local else 'https'}://{slug}.{root}"


def clean_text(value) -> str | None:
    if not isinstance(value, str):
        return None
    return _SPACES.sub(" ", value).strip(" ") or None


def initials_of(name: str) -> str:
    parts = [part for part in name.split(" ") if part]
    letters = parts[0][0] + parts[-1][0] if len(parts) > 1 else name[:2]
    return letters.upper()


def js_number(value, missing: bool = False) -> float:
    """Number(x) for a JSON value; `missing` is undefined."""
    if missing:
        return math.nan
    if value is None:
        return 0
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, (int, float)):
        return value
    if not isinstance(value, str):
        return math.nan
    text = js_trim(value)
    if not text:
        return 0
    if re.fullmatch(r"0[xX][0-9a-fA-F]+", text):
        return int(text, 16)
    if re.fullmatch(r"0[bB][01]+", text):
        return int(text[2:], 2)
    if re.fullmatch(r"0[oO][0-7]+", text):
        return int(text[2:], 8)
    if re.fullmatch(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?", text):
        return float(text)
    return {"Infinity": math.inf, "+Infinity": math.inf, "-Infinity": -math.inf}.get(text, math.nan)


def whole(value):
    """A float that holds a whole number as an int, so JSON shows 600 and not 600.0."""
    return int(value) if isinstance(value, float) and math.isfinite(value) and value.is_integer() \
        else value


def parse_fee(value):
    """A positive fee as a number; None for blank, zero or non-numeric input."""
    if value is None or value == "":
        return None
    amount = js_number(value)
    return whole(amount) if math.isfinite(amount) and amount > 0 else None


def resolve_hospital_logo(logo_url, url) -> str | None:
    """Only uploaded logos pass, as an absolute URL on the hospital's own site."""
    logo = clean_text(logo_url)
    if not logo or not url or not logo.startswith(UPLOAD_PREFIX) or ".." in logo:
        return None
    return f"{url}{logo}"


def public_app_name(value) -> str | None:
    name = clean_text(value)
    return name if name and name.lower() not in UNSET_APP_NAMES else None


def public_tagline(value) -> str | None:
    tagline = clean_text(value)
    return tagline if tagline and tagline.lower() not in UNSET_TAGLINES else None


def to_hospital_ref(tenant: dict, branding: dict | None) -> dict:
    url = site_url(tenant["slug"])
    branding = branding or {}
    color = clean_text(branding.get("primaryColor"))
    symbol = clean_text(branding.get("currencySymbol"))
    return {
        "slug": tenant["slug"],
        "name": public_app_name(branding.get("appName")) or tenant["name"],
        "logoUrl": resolve_hospital_logo(branding.get("logoUrl"), url),
        "primaryColor": color if color and _HEX_COLOR.fullmatch(color) else DEFAULT_DIRECTORY_COLOR,
        "currencySymbol": symbol[:4] if symbol else "₹",
    }


def to_directory_branch(branch: dict) -> dict:
    return {
        "name": branch["name"],
        "city": clean_text(branch.get("city")),
        "address": format_branch_address(branch),
        "phone": clean_text(branch.get("phone")),
        "email": clean_text(branch.get("email")),
        "operatingHours": clean_text(branch.get("operatingHours")),
        "isPrimary": bool(branch.get("isPrimary")),
    }


def doctor_display_name(doctor: dict) -> str | None:
    profile = doctor.get("profile") or {}
    return clean_text(" ".join(p for p in (profile.get("firstName"), profile.get("lastName")) if p))


def unique_labels(values) -> list[str]:
    """Case-insensitive de-duplication that keeps the first spelling seen."""
    seen: dict[str, str] = {}
    for value in values:
        label = clean_text(value)
        if label and label.lower() not in seen:
            seen[label.lower()] = label
    return list(seen.values())


def clean_list(values) -> list[str]:
    """Trimmed, de-duplicated, capped labels from an array column."""
    return [v[:MAX_ITEM_LENGTH] for v in unique_labels(values or [])][:MAX_LIST_ITEMS]


def split_lines(value) -> list[str]:
    return clean_list(_LINE_BREAK.split(value or ""))


def is_public_branch(branch: dict | None) -> bool:
    return bool(branch and branch.get("isActive") and not branch.get("hostBranchId")
                and branch.get("type") in PUBLIC_BRANCH_TYPES)


def to_directory_doctor(doctor: dict, hospital: dict, consents=frozenset(),
                        practice_branches: list | None = None) -> dict:
    profile = doctor.get("profile") or {}
    practice_branches = practice_branches or []
    home = doctor.get("branchRef")
    # The query only returns doctors with a first name, so the login email is never used.
    name = doctor_display_name(doctor) or "Doctor"
    url = site_url(hospital["slug"])
    return {
        "id": doctor["id"],
        "name": name,
        "initials": initials_of(name),
        "specialization": clean_text(profile.get("specialization")),
        "department": clean_text(doctor.get("departmentRef")) or clean_text(profile.get("department")),
        "designation": clean_text(profile.get("designation")),
        "qualification": clean_text(profile.get("qualification")),
        "experience": clean_text(profile.get("experience")),
        "consultationFee": parse_fee(profile.get("consultationFee")),
        "branch": clean_text((home or {}).get("name")),
        "city": clean_text((home or {}).get("city"))
        or clean_text(practice_branches[0].get("city") if practice_branches else None),
        "cities": unique_labels([(home or {}).get("city"),
                                 *(b.get("city") for b in practice_branches)]),
        "languages": clean_list(profile.get("consultationLanguages") or [])
        if "languages" in consents else [],
        "teleconsultation": bool(profile.get("teleconsultationEnabled")),
        "acceptingNewPatients": profile.get("acceptingNewPatients") is not False,
        "hospital": hospital,
        # The hospital's booking page opens with this doctor already chosen.
        "bookingUrl": f'{url}/book-appointment?doctor={doctor["id"]}&restart=1' if url else None,
    }


def to_doctor_profile_extras(doctor: dict, consents) -> dict:
    """Detail-page fields, each published only under its own staff consent."""
    profile = doctor.get("profile") or {}
    gender = (clean_text(profile.get("gender")) or "").lower()
    review_days = js_number(profile.get("freeReviewWindowDays"))
    years = profile.get("yearsInPractice")
    summary = profile.get("profileSummary")
    return {
        "headline": clean_text(profile.get("professionalHeadline"))
        if "designation_qualifications" in consents else None,
        "summary": ((js_trim(summary) if isinstance(summary, str) else None) or None)
        if "profile_summary" in consents else None,
        "conditionsTreated": clean_list(profile.get("conditionsTreated") or [])
        if "conditions_treated" in consents else [],
        "registrationNumber": clean_text(profile.get("licenseNo"))
        if "council_registration_number" in consents else None,
        "gender": GENDER_LABELS.get(gender) if "gender" in consents and gender else None,
        "yearsInPractice": years if "years_in_practice" in consents
        and isinstance(years, int) and not isinstance(years, bool) and years > 0 else None,
        "publications": split_lines(profile.get("publications"))
        if "memberships_publications_awards" in consents else [],
        "awards": split_lines(profile.get("awards"))
        if "memberships_publications_awards" in consents else [],
        "followUpFee": parse_fee(profile.get("followUpFee")),
        "freeReviewDays": whole(review_days)
        if math.isfinite(review_days) and float(review_days).is_integer() and review_days > 0 else 0,
    }


# ── Same doctor at another hospital ─────────────────────────────────────

_COUNCIL_ALIASES = {
    "nmc": "national", "mci": "national", "nationalmedicalcommission": "national",
    "medicalcouncilofindia": "national", "apmc": "andhrapradesh", "dmc": "delhi",
    "gmc": "gujarat", "hmc": "haryana", "kmc": "karnataka", "mmc": "maharashtra",
    "mpmc": "madhyapradesh", "pmc": "punjab", "rmc": "rajasthan", "tnmc": "tamilnadu",
    "tsmc": "telangana", "upmc": "uttarpradesh", "wbmc": "westbengal",
}
_COUNCIL_FILLER = {"the", "of", "state", "medical", "council", "commission", "board"}


def canonical_council(name) -> str | None:
    words = re.findall(r"[a-z]+", (name or "").lower())
    compact = "".join(words)
    if not compact:
        return None
    if compact in _COUNCIL_ALIASES:
        return _COUNCIL_ALIASES[compact]
    core = "".join(w for w in words if w not in _COUNCIL_FILLER)
    return _COUNCIL_ALIASES.get(core) or core or compact


def normalize_registration_number(value) -> str | None:
    """'R/2009/12345', 'r-2009-12345' and 'R 2009 12345' are the same number."""
    compact = re.sub(r"[^a-z0-9]", "", (value or "").lower())
    return compact if len(compact) >= 3 else None


def council_key(council_name, registration_number) -> str | None:
    council = canonical_council(council_name)
    number = normalize_registration_number(registration_number)
    return f"{council}|{number}" if council and number else None


def doctor_name_key(doctor: dict) -> str | None:
    """First and last name, case, title ('Dr.') and punctuation ignored."""
    profile = doctor.get("profile") or {}
    joined = " ".join(profile.get(k) or "" for k in ("firstName", "lastName")).lower()
    words = re.findall(r"[a-z]+", re.sub(r"^\s*dr\b\.?", "", joined, flags=re.ASCII))
    return " ".join(words) if words else None


# ── Hospital website content (CMS landing) ──────────────────────────────

_MISSING = object()


def _record(value) -> dict:
    return value if isinstance(value, dict) else {}


def _text(value, maximum: int = 600) -> str | None:
    return (clean_text(value) or "")[:maximum] or None if isinstance(value, str) else None


def _same(a, b) -> bool:
    """isDeepStrictEqual for JSON values: 1 is not true, 1 is 1.0."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_same(a[k], b[k]) for k in a)
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_same(x, y) for x, y in zip(a, b))
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return a == b
    return type(a) is type(b) and a == b


def _own_field(section_key: str, content: dict, name: str):
    """A field of a saved section, unless it still holds the product's sample content."""
    value = content.get(name, _MISSING)
    sample = _record(_SAMPLE_SECTIONS.get(section_key)).get(name, _MISSING)
    return _MISSING if sample is not _MISSING and value is not _MISSING and _same(value, sample) \
        else value


def resolve_content_image(value, url) -> str | None:
    """An image the platform page can load: https, or an upload on the hospital site."""
    image = _text(value, 2000)
    if not image or ".." in image:
        return None
    if image.startswith(UPLOAD_PREFIX):
        return f"{url}{image}" if url else None
    return image if _HTTPS_URL.fullmatch(image) else None


def _items(value, build) -> list:
    if not isinstance(value, list):
        return []
    found = (build(_record(item)) for item in value)
    return [item for item in found if item is not None][:MAX_LIST_ITEMS]


def _content_item(item: dict):
    title = item.get("title") if item.get("title") is not None else item.get("name")
    title = _text(title, 120)
    return {"title": title, "description": _text(item.get("description"))} if title else None


def _highlight(item: dict):
    value, label = _text(item.get("value"), 20), _text(item.get("label"), 60)
    return {"value": value, "label": label} if value and label else None


def _testimonial(item: dict):
    name, quote = _text(item.get("name"), 80), _text(item.get("text"), 600)
    rating = js_number(item.get("rating"), "rating" not in item)
    if not (name and quote):
        return None
    ok = math.isfinite(rating) and 1 <= rating <= 5
    return {"name": name, "text": quote, "rating": math.floor(rating + 0.5) if ok else None}


def to_hospital_content(sections: list[dict], url) -> dict:
    by_key = {s["sectionKey"]: _record(s["content"]) for s in sections if s["enabled"]}

    def field(key: str, name: str):
        content = by_key.get(key)
        return _MISSING if content is None else _own_field(key, content, name)

    def pick(key: str, name: str):
        value = field(key, name)
        return None if value is _MISSING else value

    return {
        "heroImage": resolve_content_image(pick("hero", "heroImage"), url),
        "highlights": _items(pick("hero", "stats"), _highlight),
        "servicesTitle": _text(pick("services", "title"), 120),
        "services": _items(pick("services", "items"), _content_item),
        "aboutTitle": _text(pick("about", "title"), 160),
        "aboutText": _text(pick("about", "description"), 2000),
        "aboutImage": resolve_content_image(pick("about", "image"), url),
        "features": _items(pick("about", "features"), _content_item),
        "testimonials": _items(pick("testimonials", "items"), _testimonial),
    }


def like_pattern(value: str) -> str:
    """Escapes LIKE wildcards so user input is matched literally."""
    return "%" + re.sub(r"([\\%_])", r"\\\1", value) + "%"
