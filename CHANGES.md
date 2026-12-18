# Changes

## 2026-12-18: payments switched off, all rights reserved

### Payments off on the live site
- New server setting `PAYMENTS_ENABLED`, off by default. While it is off:
  - the PayFast notification route (`/api/billing/payfast/itn`) isn't mounted, so it answers 404;
  - `/api/billing/checkout` and `/api/billing/cancel` answer 404;
  - `/api/plans` and `/api/me` report `paymentsEnabled: false`;
  - plan-limit messages explain the limit but leave out "Upgrade" and the Day Pack.
- The app reads that value from the server and hides the Plans link in the top bar, the pricing and payment-return pages, the "See plans" button on the limit banner, the report's upsell card and upsell lines, every "See plans" link, the Upgrade / Change plan button and the Cancel subscription row.
- Free use works as before. Plan limits still apply, and an admin can still set a user's plan on the For companies page.
- All payment code stays. Set `PAYMENTS_ENABLED=true` with the PayFast values to switch payments back on.
- Two new security checks: payments stay off even with PayFast keys set, and limit messages carry no upgrade line while payments are off (55 checks in all).

### Copyright
- No licence file. README now ends with "Copyright (c) 2026 Kopano Kheswa. All rights reserved."
- `package.json` (root, server, client): `"license": "UNLICENSED"` and `"author": "Kopano Kheswa"`.

### Small fixes
- My plan > Progress shows filler words per minute to one decimal place (it showed long numbers like 1.7999999999999998).
- Setup page privacy line no longer says "Paid plans".

See CHANGES-design.md for the redesign.
