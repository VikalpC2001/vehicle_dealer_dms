# App language (English / Gujarati)

The app shows every screen in **English** (default) or **Gujarati**. The user picks the language in the
top bar (or on the login / register pages). The choice is saved in this browser (`localStorage`,
key `app.language`) and the page reloads.

## How it works

- `src/i18n/index.js` — `t()`, `tn()`, `tc()`, `localDigits()`, `getDateLocale()`, `setLanguage()`, `LANGUAGES`.
- `src/i18n/gu/*.js` — the Gujarati dictionary, one file per area, merged by `gu/index.js`. Each file
  maps the **exact English text used in the code** to Gujarati. It is loaded only in Gujarati mode.
- `main.jsx` awaits `loadLanguage()` before it imports the app, so `t()` works **anywhere**, including at
  module level (column lists, option arrays, Zod messages, constants). Nothing re-renders on a language
  change; the page reloads.
- A missing entry falls back to the English text, so nothing breaks; `npm run i18n:check` lists them.
  In dev, `window.__i18nMissing` collects the keys missed while you click around in Gujarati.
- Central fallbacks: `getErrorMessage()` / `parseValidationErrors()` (`lib/authErrors.js`) and the
  `Toaster` pass their text through `t()`, so fixed **server** messages (`gu/server.js`) are translated too.

## Rules for code

```jsx
import { t, tn } from '@/i18n'

<Button>{t('Save references')}</Button>
<Input placeholder={t('Search by name or number')} aria-label={t('Search')} />
toast({ title: t('References saved'), variant: 'success' })
z.string().min(1, t('Name is required'))
const COLUMNS = [{ key: 'reg', label: t('Vehicle No') }]          // module level is fine
t('Up to {amount}', { amount: formatMoney(max) })                  // variables → placeholders
t('{count} vehicles', { count: rows.length })                       // numbers → Gujarati digits
tn('Revoke {name} to reopen it.', { name: <strong>{buyerName}</strong> })  // element inside a sentence
```

**Translate** (wrap in `t()`): all visible text — JSX text, `placeholder`, `title`, `aria-label`, `alt`,
`sr-only` text, labels/descriptions in option and column arrays, toast titles/descriptions, dialog
texts, Zod/validation messages, `Error` messages that reach the screen, empty states, tooltips,
`document.title`, text built for share/print/CSV.

**Do not translate**: values sent to the API, enum values (`'SOLD'`), query keys, route paths, URLs,
CSS classes, `id` / `htmlFor` / `key` / `name` / `data-*`, object keys, comparisons and any string
used in logic, regexes, file names, `console.*`, comments, and **data that comes from the server or the
user** (names, vehicle numbers, tag names, notes). A fixed system label that comes from the server may
be wrapped at display time (`t(status.label)`) when it is always one of a known set.

**Sentences, not fragments.** Never join translated pieces (`t('Up to') + ' ' + amount`): Gujarati word
order differs. Use one key with `{placeholders}`. Keep the English key exactly as the English UI
showed it before (same capitals, punctuation, `…`), so English mode is unchanged.

**One meaning per key.** When the same English word means two things (`Open` the status vs. `Open` a
file), keep the English and add a context: `tc('file', 'Open')` shows "Open" in English and uses the
Gujarati entry `'file|Open'`. Plain `t('Open')` keeps the common meaning.

**Numbers on screen** use Gujarati digits: use `formatDate` / `formatDateTime` / `formatCurrency`
(`lib/utils`) and `formatMoney` (`lib/payments`), `localDigits(x)` for any other shown number, and
`getDateLocale()` instead of a hard-coded `'en-IN'` in `Intl` calls. Identifiers keep 0–9: vehicle
numbers, mobile numbers, OTPs, Aadhaar/PAN, deal numbers, IDs, and every input box value.

**Name clash.** A file that imports `t` must not use `t` as a variable or callback parameter
(`tags.map((t) => …)`): rename those (`tag`, `task`, `item`). `npm run i18n:check` flags it.

## Gujarati glossary (use these, so every screen says the same)

Polite imperative for buttons (`… કરો`). Keep these as English letters: RTO, RC, PUC, PAN, OTP, ID, PDF,
Excel, WhatsApp, GST, KYC. Keep the app name in English.

| English | Gujarati | English | Gujarati |
|---|---|---|---|
| Dashboard | ડેશબોર્ડ | Vehicle / Vehicles | વાહન / વાહનો |
| Vehicle number | વાહન નંબર | Registration (no.) | રજિસ્ટ્રેશન (નંબર) |
| Process (vehicle record) | પ્રોસેસ | Create process | પ્રોસેસ બનાવો |
| Dealer | ડીલર | Agent | એજન્ટ |
| Super admin | સુપર એડમિન | User / Sub-user | યુઝર / સબ-યુઝર |
| Buyer | ખરીદનાર | Seller | વેચનાર |
| Owner | માલિક | Reference | રેફરન્સ |
| Purchase | ખરીદી | Sale | વેચાણ |
| Purchase price | ખરીદ કિંમત | Sale price | વેચાણ કિંમત |
| Purchase date | ખરીદ તારીખ | Sale date | વેચાણ તારીખ |
| Deal | ડીલ | Deal number | ડીલ નંબર |
| Payment(s) | ચુકવણી / ચુકવણીઓ | Amount | રકમ |
| Pending | બાકી | Paid | ચૂકવેલ |
| Received | મળેલ | Paid now / Received now | હમણાં ચૂકવેલ / હમણાં મળેલ |
| To pay / Still to pay | ચૂકવવાના / હજુ ચૂકવવાના | To receive / Still to receive | મેળવવાના / હજુ મેળવવાના |
| Full payment | પૂરી ચુકવણી | Part payment | અંશતઃ ચુકવણી |
| Due date | નિયત તારીખ | Down payment | ડાઉન પેમેન્ટ |
| Bank | બેંક | Loan | લોન |
| Finance | ફાઇનાન્સ | Settlement | પતાવટ |
| Void (a payment) | રદ કરો | Hold back | રોકી રાખેલ |
| Credit | જમા | Debit | ઉધાર |
| Balance | બેલેન્સ | Ledger / Khata | ખાતાવહી |
| Expense | ખર્ચ | Profit | નફો |
| Status | સ્થિતિ | Open (status) | ચાલુ |
| Sold | વેચાયેલ | Complete | પૂર્ણ |
| Scrap | સ્ક્રેપ | Tag(s) | ટૅગ / ટૅગ્સ |
| Task / Tasks | કાર્ય / કાર્યો | Task board | કાર્ય બોર્ડ |
| Assign / Assignment | સોંપો / સોંપણી | Comment(s) | ટિપ્પણી / ટિપ્પણીઓ |
| History | ઇતિહાસ | Overview | ઝાંખી |
| Document(s) | દસ્તાવેજ / દસ્તાવેજો | Photo(s) | ફોટો / ફોટા |
| Upload | અપલોડ કરો | Scan | સ્કેન કરો |
| Insurance | વીમો | ID proof | ઓળખનો પુરાવો |
| Aadhaar | આધાર | Receipt | રસીદ |
| Tracking number | ટ્રેકિંગ નંબર | Name transfer | નામ ટ્રાન્સફર |
| Chassis number | ચેસિસ નંબર | Engine number | એન્જિન નંબર |
| Fuel | ઇંધણ | Manufacture (year) | ઉત્પાદન (વર્ષ) |
| Model | મોડલ | Colour | રંગ |
| Mobile number | મોબાઇલ નંબર | Other number | બીજો નંબર |
| Email | ઈમેલ | Password | પાસવર્ડ |
| Login / Sign in | લૉગિન / લૉગિન કરો | Logout | લૉગઆઉટ |
| Register | નોંધણી કરો | Verify | ચકાસો |
| Settings | સેટિંગ્સ | Profile | પ્રોફાઇલ |
| Role / Permissions | ભૂમિકા / પરવાનગીઓ | Subscription | સબ્સ્ક્રિપ્શન |
| Request | વિનંતી | Approve / Reject | મંજૂર કરો / નામંજૂર કરો |
| Notification | સૂચના | Bin (recycle bin) | રિસાયકલ બિન |
| Restore | પાછું લાવો | Delete permanently | કાયમ માટે કાઢી નાખો |
| Save / Cancel | સાચવો / રદ કરો | Edit / Delete | ફેરફાર કરો / કાઢી નાખો |
| Add / Remove | ઉમેરો / દૂર કરો | Search | શોધો |
| Close / Back / Next | બંધ કરો / પાછા / આગળ | Optional / Required | વૈકલ્પિક / જરૂરી |
| Name | નામ | Address | સરનામું |
| State / City | રાજ્ય / શહેર | Date | તારીખ |
| Reason | કારણ | Notes | નોંધ |
| Export / Print / Share | એક્સપોર્ટ / પ્રિન્ટ / શેર કરો | Download | ડાઉનલોડ કરો |
| Loading… | લોડ થઈ રહ્યું છે… | Saving… | સાચવી રહ્યા છીએ… |
| Something went wrong | કંઈક ખોટું થયું | Active / Inactive | સક્રિય / નિષ્ક્રિય |

Write natural, simple Gujarati a dealer in Gujarat would use. Common English business words written in
Gujarati letters are fine (ડીલ, લોન, ટૅગ, અપલોડ) when they read more naturally than a formal word.
Dictionary values never contain digits — numbers come in through `{placeholders}`.
