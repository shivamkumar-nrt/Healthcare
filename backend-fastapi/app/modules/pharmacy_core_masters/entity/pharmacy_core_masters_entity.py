"""Pharmacy catalogue master records: table, kinds and the medicine columns that point at them."""

TABLE = "pharmacy_master_records"
KINDS = ("category", "brand", "division", "manufacturer", "salt", "salt-group", "dosage-form",
         "therapeutic-class", "unit", "substitute-group")
MEASURES = ("count", "volume", "weight")
NESTABLE = frozenset(("category", "therapeutic-class", "salt-group", "division", "brand"))
ITEM_COLUMNS = {
    "category": ("categoryId", "subCategoryId"), "brand": ("brandId",), "division": (),
    "manufacturer": ("manufacturerId",), "salt": ("saltId",), "salt-group": ("saltGroupId",),
    "dosage-form": ("dosageFormId",), "therapeutic-class": ("therapeuticClassId",),
    "unit": ("baseUnitId", "purchaseUnitId", "caseUnitId"),
    "substitute-group": ("substituteGroupId",),
}
TEXT_COLUMNS = {
    "category": (("categoryId", "category"),),
    "manufacturer": (("manufacturerId", "manufacturer"),),
    "salt": (("saltId", "genericName"),),
    "dosage-form": (("dosageFormId", "dosageForm"),),
    "therapeutic-class": (("therapeuticClassId", "therapeuticClass"),),
    "unit": (("baseUnitId", "salesUnitLabel"), ("purchaseUnitId", "purchaseUnitLabel"),
             ("caseUnitId", "caseUnitLabel")),
}
UNITS = (("Tablet", "tab", "count"), ("Capsule", "cap", "count"), ("Millilitre", "ml", "volume"),
         ("Gram", "gm", "weight"), ("Piece", "pc", "count"), ("Vial", "vial", "count"),
         ("Sachet", "sachet", "count"), ("Unit", "unit", "count"))
