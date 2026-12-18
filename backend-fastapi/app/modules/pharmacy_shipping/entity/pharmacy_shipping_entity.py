"""Pharmacy shipping entity: tables, status machine and message templates."""

COURIERS = "pharmacy_couriers"
DELIVERIES = "pharmacy_deliveries"
STATUSES = ("booked", "in_transit", "out_for_delivery", "delivered", "rto", "lost")
MOVES = ("in_transit", "out_for_delivery", "delivered", "rto", "lost")
ACTIVE = ("booked", "in_transit", "out_for_delivery")
TRANSITIONS = {"booked": ("in_transit", "out_for_delivery", "delivered", "rto", "lost"),
               "in_transit": ("out_for_delivery", "delivered", "rto", "lost"),
               "out_for_delivery": ("in_transit", "delivered", "rto", "lost")}
LABELS = {"booked": ("shipped", "भेज दिया गया है"), "in_transit": ("in transit", "रास्ते में है"),
          "out_for_delivery": ("out for delivery today", "आज डिलीवरी के लिए निकल चुका है"),
          "delivered": ("delivered", "पहुँचा दिया गया है"),
          "rto": ("returned to us", "हमें वापस आ गया है"),
          "lost": ("reported lost", "खो गया है")}
TEMPLATES = {
    "en": ("Your parcel is {{shipmentStatus}} — {{deliveryCode}}",
           "Hello {{patientName}},\nYour parcel from {{clinicName}} is {{shipmentStatus}}.\n"
           "Courier: {{courierName}}, AWB: {{awbNumber}}\nExpected by: {{expectedBy}}\n"
           "Track it: {{trackingUrl}}"),
    "hi": ("आपका पार्सल {{shipmentStatus}} — {{deliveryCode}}",
           "नमस्ते {{patientName}},\n{{clinicName}} से आपका पार्सल {{shipmentStatus}}।\n"
           "कूरियर: {{courierName}}, AWB: {{awbNumber}}\nअपेक्षित: {{expectedBy}}\n"
           "ट्रैक करें: {{trackingUrl}}")}
MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec")
PROBE = "AWBPROBE0123456789"
COURIER_LIMIT = 200
SHIPMENT_LIMIT = 500
