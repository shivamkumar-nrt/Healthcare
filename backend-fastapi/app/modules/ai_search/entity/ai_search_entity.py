"""AI search entity: the tools the model may pick, and limits. It never writes a query: it picks one of these."""

_ISO_DATE = ('A calendar date as YYYY-MM-DD. Resolve relative words ("today", "kal", "is hafte")'
             " against the current date given in the system prompt.")


def _tool(name: str, description: str, properties: dict, required: list) -> dict:
    return {"name": name, "description": description,
            "input_schema": {"type": "object", "properties": properties, "required": required}}


def _text(description: str) -> dict:
    return {"type": "string", "description": description}


TOOLS = [
    _tool("appointments_lookup",
          "Count and list appointments over a date range. Use for questions about bookings,"
          " schedules, cancellations, no-shows, or how busy a doctor or a day is — \"aaj kitne"
          " appointments hain\", \"kal Dr Haresh ke kitne patients hain\", \"is hafte kitne cancel"
          " hue\".",
          {"dateFrom": _text(f"Start of the range. {_ISO_DATE}"),
           "dateTo": _text("End of the range, inclusive. Same as dateFrom for a single day."
                           f" {_ISO_DATE}"),
           "doctorName": _text("Only when the question names a doctor. Free text as the user said"
                               " it; it is matched against the doctor list."),
           "status": {"type": "string",
                      "enum": ["scheduled", "confirmed", "checked_in", "in_consultation",
                               "completed", "cancelled", "no_show"],
                      "description": "Only when the question is about one status."}},
          ["dateFrom", "dateTo"]),
    _tool("queue_status",
          "Who is waiting right now. Use for questions about the live queue or tokens — 'abhi"
          " queue me kitne log hain', 'kaun wait kar raha hai'.",
          {"date": _text(f"Defaults to today. {_ISO_DATE}")}, []),
    _tool("patients_lookup",
          "Find patients by name, phone or ID. Use when the question is about a person rather than"
          " a day — 'Prashant ka number kya hai', 'kaun se patient ka naam Meera hai'.",
          {"search": _text("Name, phone number or patient ID as the user said it.")}, ["search"]),
    _tool("billing_summary",
          "Today's collection and outstanding invoices. Use for money questions — 'aaj ka"
          " collection kitna hua', 'kitne invoice pending hain'.", {}, []),
]

DEFAULT_MODEL = "claude-opus-5"
MAX_ROWS = 12
