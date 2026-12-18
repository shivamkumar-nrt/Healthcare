"""PatientsMapper: a `patients` row (dict) to the API shapes."""

from datetime import UTC, datetime

from app.common.interceptors.response import iso_utc


def local_iso(value: datetime | None) -> str | None:
    """A column NestJS fills from a JS Date without the UTC transformer: local wall-clock."""
    return None if value is None else iso_utc(value.astimezone(UTC))


def day(value) -> str | None:
    return value.isoformat() if value else None


def age(date_of_birth) -> int | None:
    if not date_of_birth:
        return None
    born = datetime(date_of_birth.year, date_of_birth.month, date_of_birth.day, tzinfo=UTC)
    epoch = datetime(1970, 1, 1, tzinfo=UTC)
    return abs((epoch + (datetime.now(UTC) - born)).year - 1970)


def list_item(row, stats: dict | None = None) -> dict:
    visits = stats or {"lastVisit": day(row["lastVisit"]), "totalVisits": row["totalVisits"],
                       "nextAppointment": day(row["nextAppointment"])}
    return {
        "id": str(row["id"]),
        "patientNumber": row["patientNumber"],
        "fullName": row["fullName"],
        "email": row["email"],
        "phone": row["phone"],
        "gender": row["gender"],
        "dateOfBirth": day(row["dateOfBirth"]),
        "age": age(row["dateOfBirth"]),
        "bloodGroup": row["bloodGroup"],
        "avatarUrl": row["avatar"],
        "status": row["status"],
        "primaryDoctor": row["primaryDoctor"],
        "branch": row["branch"],
        **visits,
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def detail(row, overrides: dict) -> dict:
    stats = {k: overrides[k] for k in ("lastVisit", "totalVisits", "nextAppointment")}
    data = list_item(row, stats)
    data.update(primaryDoctor=overrides["primaryDoctor"], branch=overrides["branch"])
    for key in ("address", "city", "state", "pincode", "emergencyContact", "emergencyPhone",
                "relationship", "familyRelation", "insuranceProvider", "policyNumber", "notes",
                "alternatePhone", "occupation", "referralSource", "concernDetail",
                "concernDuration", "concernAreaAffected", "pastTreatments", "pregnancyStatus",
                "guardianName", "guardianRelationship", "intakeCompletedByName"):
        data[key] = row[key]
    for key in ("allergies", "medicalHistory", "currentMedications", "concernAreas"):
        data[key] = row[key] if row[key] is not None else []
    for key in ("photoConsentRecord", "photoConsentEducation", "photoConsentMarketing",
                "aiAssistConsent", "aiRecordingConsent", "aiDeclined",
                "intakeDeclarationAccepted"):
        data[key] = bool(row[key])
    data["insuranceExpiry"] = day(row["insuranceExpiry"])
    data["intakeCapturedAt"] = local_iso(row["intakeCapturedAt"])
    for key in ("visitHistory", "prescriptions", "labReports", "invoices", "vitalsHistory"):
        data[key] = overrides[key]
    return data
