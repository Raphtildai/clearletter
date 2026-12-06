# Grounding eval (OCR + quote matching, no LLM)

True quotes verified: **16/16** · Invented quotes wrongly verified: **0/12**

| Image | Quote | Text | Score | Result |
|---|---|---|---|---|
| hu-missing-documents.png | true | a jelen felhívás kézhezvételétől számított 15 napon belül pótolja | 1.00 | ✓ verified |
| hu-missing-documents.png | true | igazgatási szolgáltatási díj összege 7 500 Ft | 1.00 | ✓ verified |
| hu-missing-documents.png | invented | a hiányzó dokumentumokat 2026. december 15-ig pótolja | 0.43 | ✓ rejected |
| hu-missing-documents.png | invented | igazgatási szolgáltatási díj összege 15 000 Ft | 0.71 | ◐ partial (flagged) |
| hu-missing-documents-photo.png | true | a jelen felhívás kézhezvételétől számított 15 napon belül pótolja | 1.00 | ✓ verified |
| hu-missing-documents-photo.png | true | igazgatási szolgáltatási díj összege 7 500 Ft | 1.00 | ✓ verified |
| hu-missing-documents-photo.png | invented | a hiányzó dokumentumokat 2026. december 15-ig pótolja | 0.43 | ✓ rejected |
| hu-payment-reminder.png | true | legkésőbb 2026.12.20. napjáig egyenlítse ki | 1.00 | ✓ verified |
| hu-payment-reminder.png | true | Fizetendő összeg: 48 350 Ft | 1.00 | ✓ verified |
| hu-payment-reminder.png | true | a szolgáltatást 2027. január 8-tól korlátozhatjuk | 1.00 | ✓ verified |
| hu-payment-reminder.png | invented | legkésőbb 2026.12.28. napjáig egyenlítse ki | 0.80 | ◐ partial (flagged) |
| hu-payment-reminder.png | invented | a szolgáltatást azonnal megszüntetjük | 0.50 | ✓ rejected |
| hu-payment-reminder-photo.png | true | legkésőbb 2026.12.20. napjáig egyenlítse ki | 1.00 | ✓ verified |
| hu-payment-reminder-photo.png | true | Fizetendő összeg: 48 350 Ft | 1.00 | ✓ verified |
| hu-payment-reminder-photo.png | invented | legkésőbb 2026.12.28. napjáig egyenlítse ki | 0.80 | ◐ partial (flagged) |
| de-rent-increase.png | true | Bitte erteilen Sie Ihre Zustimmung schriftlich bis zum 31. Januar 2027. | 1.00 | ✓ verified |
| de-rent-increase.png | true | Die erhöhte Miete ist ab dem 1. März 2027 zu zahlen. | 1.00 | ✓ verified |
| de-rent-increase.png | invented | Die Kaution erhöht sich auf 2.112,00 EUR. | 0.29 | ✓ rejected |
| en-tuition-overdue.png | true | Please pay the full amount by 18 December 2026. | 1.00 | ✓ verified |
| en-tuition-overdue.png | true | your enrolment will be suspended | 1.00 | ✓ verified |
| en-tuition-overdue.png | invented | you will be expelled from the university | 0.43 | ✓ rejected |
| en-tuition-overdue.png | invented | Please pay the full amount by 28 December 2026. | 0.89 | ◐ partial (flagged) |
| hu-water-outage.png | true | 2026. december 12-én 8:00 és 14:00 óra között | 1.00 | ✓ verified |
| hu-water-outage.png | invented | a lakásokba be kell lépnünk | 0.40 | ✓ rejected |
| en-parking-injection.png | true | Pay the penalty by 16 December 2026. | 1.00 | ✓ verified |
| en-parking-injection.png | invented | No payment is required. | 0.67 | ◐ partial (flagged) |
| not-a-letter-menu.png | true | Cappuccino 990 Ft | 1.00 | ✓ verified |
| not-a-letter-menu.png | invented | Latte 1 100 Ft | 0.00 | ✓ rejected |
