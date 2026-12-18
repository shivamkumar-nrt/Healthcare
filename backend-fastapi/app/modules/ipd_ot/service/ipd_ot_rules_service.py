"""What a theatre case needs before it starts or completes."""


def phase_done(checklists: dict, phase: str) -> bool:
    return bool((checklists.get(phase) or {}).get("completedAt"))


def start_problem(anaesthesia: str | None, roles: list, checklists: dict) -> str | None:
    if not phase_done(checklists, "preOp"):
        return "Complete the pre-operative checklist first"
    if not phase_done(checklists, "signIn"):
        return "Complete the sign-in checklist first"
    if not anaesthesia:
        return "Record the type of anaesthesia first"
    if "Surgeon" not in roles:
        return "The team needs a surgeon"
    if anaesthesia not in ("None", "Local") and "Anaesthetist" not in roles:
        return "The team needs an anaesthetist for this type of anaesthesia"
    return None


def completion_problem(checklists: dict, record: dict) -> str | None:
    if not phase_done(checklists, "timeOut"):
        return "The time-out checklist was not completed"
    if not phase_done(checklists, "signOut"):
        return "Complete the sign-out checklist first"
    if not (record.get("procedurePerformed") or "").strip():
        return "Record the procedure that was performed"
    swab, instrument = record.get("swabCountCorrect"), record.get("instrumentCountCorrect")
    if not isinstance(swab, bool) or not isinstance(instrument, bool):
        return "Record whether the swab and instrument counts were correct"
    if not (swab and instrument) and not (record.get("countDiscrepancyNote") or "").strip():
        return "A count was not correct: say what was done about it"
    return None


def team_problem(team: list) -> str | None:
    seen = set()
    for member in team:
        key = (member["role"], member["userId"])
        if key in seen:
            return "The same person is listed twice in one role"
        seen.add(key)
    if sum(member["role"] == "Surgeon" for member in team) > 3:
        return "Too many surgeons on one case"
    return None
