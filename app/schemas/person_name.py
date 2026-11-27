import unicodedata


_ALLOWED_NAME_PUNCTUATION = {" ", ".", "'", "’", "-", ","}
_DISALLOWED_NAME_ENDINGS = {"'", "’", "-", ","}


def validate_person_name(value: str | None) -> str | None:
    """Normalize and validate a person name without excluding common real names."""
    if value is None:
        return None

    name = " ".join(value.split())
    if not name or not any(character.isalpha() for character in name):
        raise ValueError("Enter a name containing letters.")

    if name[0] in _ALLOWED_NAME_PUNCTUATION or name[-1] in _DISALLOWED_NAME_ENDINGS:
        raise ValueError("A name cannot begin or end with that punctuation mark.")

    valid = all(
        character.isalpha()
        or unicodedata.category(character).startswith("M")
        or character in _ALLOWED_NAME_PUNCTUATION
        for character in name
    )
    if not valid:
        raise ValueError(
            "Use letters, spaces, apostrophes, hyphens, periods, and commas only in a name."
        )
    return name
