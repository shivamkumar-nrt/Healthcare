"""The words sent to the transcription and structuring models (ipd-ai.ts)."""

ROUND_NOTE, ORDERS = "ipd_round_note", "ipd_orders"
NURSING_NOTE, HANDOVER, DISCHARGE = "ipd_nursing_note", "ipd_handover", "ipd_discharge_summary"
CONDITIONS = ("Improved", "Stable", "Unchanged", "Critical", "Expired")


def _transcription(who: str) -> str:
    return "\n".join([
        f"You are a medical transcriptionist. Transcribe the following audio, which is {who},"
        " verbatim.",
        "Rules:",
        "- Preserve all medical terms, drug names, doses, routes, frequencies and numbers exactly"
        " as spoken.",
        "- If a word is unclear, write [unclear] instead of guessing.",
        "- Do not summarize, interpret or add commentary.",
        "- CRITICAL: write in Latin/Roman script only. If the audio is Hindi or mixed"
        " Hindi-English, transcribe phonetically in Latin script. Never use Devanagari.",
        "Output only the transcript.",
    ])


TRANSCRIPTION = {
    ROUND_NOTE: _transcription("a doctor dictating a ward round note"),
    ORDERS: _transcription("a doctor dictating orders for an in-patient"),
    NURSING_NOTE: _transcription("a nurse dictating a note about an in-patient"),
    HANDOVER: _transcription("a nurse handing a patient over to the next shift"),
    DISCHARGE: _transcription("a doctor dictating a discharge summary for an in-patient"),
}

_JSON_ONLY = "Return a single JSON object and nothing else. No markdown."

_MEDICINE_RULES = "\n".join([
    "For each medicine that the clinician orders (starts, adds or changes), return an object with:",
    'spokenName (as said), strength (e.g. "650 mg", if said), doseAmount (number), doseUnit (mg,'
    " g, mcg, ml, IU, units, tablet, capsule, drop, puff, patch or sachet), route (Oral, IV, IM,"
    " SC, Sublingual, Topical, Inhalation, Nasal, Eye, Ear, Rectal or Per tube), frequency (as"
    ' said, e.g. "twice a day", "BD", "every 8 hours", "SOS"), durationDays (whole number, only'
    " if said), prnIndication (only for as-needed medicines), instructions (only if said),"
    " unclear (true if any part of this line was unclear or inaudible).",
    "Never invent a medicine, dose, route, frequency or duration that was not said. Leave a field"
    " out instead of guessing. Do not include medicines that are only mentioned as already being"
    " given, unless they are changed.",
])

_OTHER_ORDER_RULES = "\n".join([
    'instructions: non-medicine orders as { "orderType": "Diet" | "Nursing" | "Activity" |'
    ' "Consult", "instruction": "..." }.',
    'investigations: tests the clinician asks for as { "name": "...", "note": "..." } (name as'
    " said; note only if something specific was said).",
])


def _context_block(context: dict) -> str:
    lines = [
        "Patient context (for understanding only, never copy it into the result unless it was"
        " said):",
        f"- Admission {context['admissionNumber']}, day {context['dayOfStay']},"
        f" ward {context['ward']}",
        f"- Provisional diagnosis: {context['provisionalDiagnosis'] or 'not recorded'}",
        f"- Allergies: {', '.join(context['allergies']) or 'none recorded'}",
        f"- Active medicines: {'; '.join(context['activeMedicines']) or 'none'}",
        "- Latest vitals: " + ("none recorded" if context["latestVitals"] is None
                               else context["latestVitals"]),
    ]
    if context["recentNotes"]:
        lines += ["- Recent notes:", *(f"  * {note}" for note in context["recentNotes"])]
    if context.get("chartBasis"):
        lines += ["- What the chart already says:", context["chartBasis"]]
    return "\n".join(lines)


def structuring(use_case: str, transcript: str, context: dict) -> str:
    head = [
        "You turn a dictation by a clinician about one in-patient into a structured DRAFT. A"
        " clinician reviews every line before anything is saved.",
        "Extract only what was said. Never add diagnoses, orders, doses or advice of your own.",
        _JSON_ONLY,
    ]
    tail = [_context_block(context), "Transcript:", transcript]
    if use_case == ROUND_NOTE:
        body = [
            'Schema: { "note": { "subjective": "", "objective": "", "assessment": "", "plan": ""'
            ' }, "medicines": [], "instructions": [], "investigations": [] }',
            "note: put what the patient reports in subjective, findings and results in objective,"
            " the clinician's reading in assessment, and what happens next in plan. Use short"
            " clinical sentences in English. Leave a section empty if nothing was said for it.",
            _MEDICINE_RULES, _OTHER_ORDER_RULES]
    elif use_case == ORDERS:
        body = ['Schema: { "medicines": [], "instructions": [], "investigations": [] }',
                _MEDICINE_RULES, _OTHER_ORDER_RULES]
    elif use_case == HANDOVER:
        body = [
            'Schema: { "situation": "", "background": "", "assessment": "", "recommendation":'
            ' "" }',
            "This is a nursing SBAR HANDOVER to the next shift. situation: how the patient is"
            " right now. background: relevant history, what has happened this shift, key"
            " treatments. assessment: the nurse reading of the patient (stability, concerns)."
            " recommendation: what the next nurse should do or watch for. Extract only what the"
            " nurse said; leave a section empty if nothing was said for it. Never add orders,"
            " medicines or advice. Short factual sentences in English."]
    elif use_case == DISCHARGE:
        choices = " | ".join(f'"{c}"' for c in CONDITIONS)
        body = [
            'Schema: { "finalDiagnosis": "", "hospitalCourse": "", "proceduresDone": "",'
            f' "conditionAtDischarge": {choices} | null, "medicines": [{{ "name": "", "dose": "",'
            ' "route": "", "frequency": "", "duration": "", "instructions": "" }], "followUp":'
            ' "", "instructions": "", "redFlags": "" }',
            "This is a DISCHARGE SUMMARY. The doctor dictates what to add or change. Return only"
            " what the doctor SAID: leave every field empty (or null / an empty list) that was not"
            " dictated, because the rest is taken from the chart and the clinician reviews both."
            " Do not copy the chart into the result. medicines: the medicines to take home, as"
            " said. instructions: advice for the patient. redFlags: when to come back at once."
            " Short clinical sentences in English."]
    else:
        body = [
            'Schema: { "category": "Assessment" | "Medication" | "Post-Op" | "Alert" |'
            ' "Handover" | "Progress", "priority": "Normal" | "High", "note": "" }',
            "This is a NURSING note. Extract only what the nurse observed or did. Never infer or"
            ' suggest orders, medicines or diagnoses. Use priority "High" only if the nurse'
            " describes something urgent that needs a colleague to act. note: short factual"
            " sentences in English."]
    return "\n\n".join([*head, *body, *tail])
