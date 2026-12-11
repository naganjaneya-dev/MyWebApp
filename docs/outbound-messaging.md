# SMS and WhatsApp messaging

The Messages page is available to Principal and Front Office accounts. It sends one campaign at a time through Twilio and records a result for every unique guardian number. Only current students and guardian contacts with notifications enabled are included. A campaign is limited to 500 valid numbers; choose a grade to narrow a larger audience.

Add these values to the backend environment, then restart the API:

```text
TWILIO_ACCOUNT_SID=your-account-sid
TWILIO_AUTH_TOKEN=your-auth-token
TWILIO_SMS_FROM=+15551234567
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
MESSAGING_DEFAULT_COUNTRY_CODE=+91
```

The Twilio account SID and auth token are shared by SMS and WhatsApp. Configure the sender for each channel you intend to use. WhatsApp senders must be enabled for the Twilio account. `MESSAGING_DEFAULT_COUNTRY_CODE` is used to turn a stored 10-digit local number into an international number; set it to the school's calling code when it is not India.

Campaign history reports whether Twilio accepted each message. This is not a carrier delivery receipt. The send endpoint runs provider calls in the API background task and stores campaign state in PostgreSQL.
