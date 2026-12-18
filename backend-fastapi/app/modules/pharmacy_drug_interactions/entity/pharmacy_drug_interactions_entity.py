"""Drug-interaction entity: table, severities and the starter list."""

TABLE = "pharmacy_drug_interactions"
MEDICINES = "pharmacy_medicines"
SEVERITIES = ("Major", "Moderate", "Minor")
RANK = {"Major": 0, "Moderate": 1, "Minor": 2}
FIELDS = ("ingredientA", "ingredientB", "severity", "effect", "advice", "source", "isActive")
# pharmacy.drug-interactions.ts STARTER_INTERACTIONS: (A, B, severity, effect, advice).
STARTER = (
    ("isotretinoin", "doxycycline", "Major",
     "Raised intracranial pressure (pseudotumor cerebri) reported with the combination.",
     "Avoid together; check with the prescriber."),
    ("isotretinoin", "minocycline", "Major",
     "Raised intracranial pressure (pseudotumor cerebri) reported with the combination.",
     "Avoid together; check with the prescriber."),
    ("isotretinoin", "tetracycline", "Major",
     "Raised intracranial pressure (pseudotumor cerebri) reported with the combination.",
     "Avoid together; check with the prescriber."),
    ("isotretinoin", "vitamin a", "Major",
     "Additive vitamin A toxicity.",
     "Avoid vitamin A supplements during isotretinoin therapy."),
    ("methotrexate", "trimethoprim", "Major",
     "Increased risk of bone-marrow suppression.",
     "Avoid together; check with the prescriber."),
    ("methotrexate", "sulfamethoxazole", "Major",
     "Increased risk of bone-marrow suppression.",
     "Avoid together; check with the prescriber."),
    ("spironolactone", "potassium chloride", "Major",
     "Risk of hyperkalaemia.",
     "Avoid potassium supplements unless the prescriber monitors levels."),
    ("sildenafil", "nitroglycerin", "Major",
     "Severe drop in blood pressure.",
     "Do not dispense together."),
    ("sildenafil", "isosorbide", "Major",
     "Severe drop in blood pressure.",
     "Do not dispense together."),
    ("simvastatin", "clarithromycin", "Major",
     "Raised statin levels; risk of muscle damage (rhabdomyolysis).",
     "Avoid together; check with the prescriber."),
    ("simvastatin", "itraconazole", "Major",
     "Raised statin levels; risk of muscle damage (rhabdomyolysis).",
     "Avoid together; check with the prescriber."),
    ("warfarin", "fluconazole", "Major",
     "Raised warfarin effect; bleeding risk.",
     "Check with the prescriber; INR monitoring needed."),
    ("hydroxychloroquine", "azithromycin", "Moderate",
     "Additive QT prolongation.",
     "Use with caution; check with the prescriber."),
    ("clopidogrel", "omeprazole", "Moderate",
     "Reduced antiplatelet effect of clopidogrel.",
     "Prefer another acid reducer; check with the prescriber."),
)
