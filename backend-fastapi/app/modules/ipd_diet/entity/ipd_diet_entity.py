"""Diet entity: tables, standard diets, meals and nutrition limits."""

TYPES_TABLE = "ipd_diet_types"
ORDERS_TABLE = "ipd_diet_orders"
MEALS_TABLE = "ipd_diet_meals"

STANDARD_DIETS = (
    ("NORMAL", "Normal diet", "Full hospital diet, no restrictions."),
    ("SOFT", "Soft diet", "Soft, easily chewed food."),
    ("FULL_LIQUID", "Full liquid", "Milk, soups, juices, custards."),
    ("CLEAR_LIQUID", "Clear liquid", "Water, clear soups, strained juices, tea."),
    ("DIABETIC", "Diabetic", "Controlled carbohydrate, no added sugar."),
    ("RENAL", "Renal", "Controlled protein, potassium, phosphate and salt."),
    ("CARDIAC", "Cardiac (low salt, low fat)", "Low sodium and low saturated fat."),
    ("HIGH_PROTEIN", "High protein", "Extra protein for healing and recovery."),
    ("LOW_RESIDUE", "Low residue", "Low fibre, for bowel preparation or after bowel surgery."),
    ("BLAND", "Bland", "Non-spicy, non-irritant food."),
)
MEALS = ("Breakfast", "MidMorning", "Lunch", "Evening", "Dinner", "Bedtime")
EATING = ("All", "Most", "Half", "Little")
LIMITS = {"caloriesKcal": (1, 6000), "proteinG": (1, 400), "fluidLimitMl": (1, 10000)}
CHART_DAYS = 7
