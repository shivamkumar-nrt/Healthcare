"""Security setting constants."""

TABLE = "security_settings"
NUMBERS = {
    "minPasswordLength": (6, 32),
    "passwordExpirationDays": (1, 365),
    "preventPasswordReuseCount": (0, 24),
    "rememberDeviceDays": (1, 365),
}
KEYS = ("minPasswordLength", "requireUppercase", "requireLowercase", "requireNumbers",
        "requireSpecialChars", "allowedSpecialChars", "passwordExpirationDays",
        "preventPasswordReuseCount", "require2FA", "allow2FAApp", "allow2FASMS",
        "allow2FAEmail", "rememberDeviceDays")
