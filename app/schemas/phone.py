import re


PHONE_NUMBER_PATTERN = re.compile(r"^(?:\+\d{1,4}\s?)?\d{10}$")


def validate_phone_number(value: str | None) -> str | None:
    """Allow an optional calling code followed by exactly ten local digits."""
    if value is None:
        return None

    phone = value.strip()
    if not PHONE_NUMBER_PATTERN.fullmatch(phone):
        raise ValueError("Enter a 10-digit phone number using digits only.")
    return phone
