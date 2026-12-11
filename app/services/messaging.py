import base64
import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from app.core.config import settings


class MessageDeliveryError(Exception):
    """A provider rejected or could not accept one outbound message."""


def channel_is_configured(channel: str) -> bool:
    sender = settings.TWILIO_SMS_FROM if channel == "SMS" else settings.TWILIO_WHATSAPP_FROM
    return bool(settings.TWILIO_ACCOUNT_SID and settings.TWILIO_AUTH_TOKEN and sender)


def normalize_phone(value: str | None) -> str | None:
    if not value:
        return None
    raw = value.strip()
    if raw.startswith("00"):
        raw = "+" + raw[2:]
    digits = re.sub(r"\D", "", raw)
    if raw.startswith("+"):
        normalized = "+" + digits
    elif len(digits) == 10:
        country_code = re.sub(r"\D", "", settings.MESSAGING_DEFAULT_COUNTRY_CODE or "")
        if not country_code:
            return None
        normalized = "+" + country_code + digits
    else:
        return None
    if not re.fullmatch(r"\+[1-9]\d{7,14}", normalized):
        return None
    return normalized


def mask_phone(value: str) -> str:
    return f"{'•' * max(len(value) - 4, 4)}{value[-4:]}"


def send_twilio_message(channel: str, recipient: str, body: str) -> dict:
    if not channel_is_configured(channel):
        raise MessageDeliveryError(f"{channel.title()} is not configured.")

    account_sid = settings.TWILIO_ACCOUNT_SID
    auth_token = settings.TWILIO_AUTH_TOKEN
    sender = settings.TWILIO_SMS_FROM if channel == "SMS" else settings.TWILIO_WHATSAPP_FROM
    if channel == "WHATSAPP":
        if not str(sender).startswith("whatsapp:"):
            sender = f"whatsapp:{sender}"
        if not recipient.startswith("whatsapp:"):
            recipient = f"whatsapp:{recipient}"

    endpoint = f"https://api.twilio.com/2010-04-01/Accounts/{account_sid}/Messages.json"
    payload = urlencode({"From": sender, "To": recipient, "Body": body}).encode("utf-8")
    credentials = base64.b64encode(f"{account_sid}:{auth_token}".encode("utf-8")).decode("ascii")
    request = Request(
        endpoint,
        data=payload,
        headers={
            "Authorization": f"Basic {credentials}",
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urlopen(request, timeout=15) as response:
            result = json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        provider_code = "unknown"
        try:
            provider_code = str(json.loads(error.read().decode("utf-8")).get("code") or "unknown")
        except (ValueError, AttributeError):
            pass
        raise MessageDeliveryError(f"The messaging provider rejected this recipient (code {provider_code}).") from None
    except (URLError, TimeoutError, OSError, ValueError):
        raise MessageDeliveryError("The messaging provider could not be reached.") from None

    return {
        "message_id": result.get("sid"),
        "status": result.get("status"),
    }
