# AGENTS.md

## What this project is

A back-office web app for Safi Travel Agency. Staff will use it to record sales (tickets, hotels, transport, visas, insurance), refunds, customer receipts and supplier payments, and to run accounting reports. It will fully replace WizPK, the third-party system the agency uses today. It is not a booking engine.

## Stack and code style

- MERN: MongoDB, Express, React, Node.js. The client uses Vite, React Query, Tailwind and the JavaScript version of shadcn/ui; the server uses Mongoose.
- JavaScript only. No TypeScript: no `.ts` or `.tsx` files, no `tsconfig`, and no TypeScript project templates.
- Write simple, straightforward, readable code. Prefer clear names and plain functions over clever or abstract code.
- Do not take shortcuts or rush: handle errors and validation properly, finish what you start, and check that it works before calling it done.

## Replies to the user

- Be direct, concise and easy to read. Avoid verbosity.
- Do not put code references (file paths with line numbers, function names, snippets) in replies unless the user asks.

## Roadmap and decisions

- Read `ROADMAP.md` and `DECISIONS.md` before starting work.
- Log every project decision in `DECISIONS.md` in the same change that acts on it: date, decision, reason. Record only what the user decided or approved. If a decision changes, add a new entry and mark the old one as replaced; do not delete it.
- Update `ROADMAP.md` when work is finished or the plan changes.

## Accounting

- `ACCOUNTING.md` is the rulebook. Read it before any work that touches money.
- After changing `ACCOUNTING.md`, run `node specs/check-accounting.js ACCOUNTING.md`. It must print PASS.
- Ask the `accountant` agent for the exact entries before building a money feature, and have it check the result afterwards. The work is not finished until it returns PASS.
- Every payment, of any type, is a receipt. No other screen records money by itself.
- Every amount change is kept and visible: old amount, new amount, who, when and why.
- Opening balances count everywhere a balance is used.

## Interface

- **Colours:** white background, navy `#0A2F4A` for navigation and headings, deep sea blue `#056FA6` for buttons and links, logo blue `#068BCC` for large shapes and highlights only (it is too light behind small white text). The accent is orange: `#C2410C` on white, `#F28C28` on navy. Use it sparingly.
- **Forms:** up to three sections on one page. More than three uses the stepper: numbered steps with a title and short description down the left, fields on the right, Cancel at the bottom left, Previous and Next at the bottom right. On small screens the steps move to the top. Check each step before moving on, and keep entered data when going back.
- **Required fields:** marked `*`; other fields say "(optional)".
- **Scrollbars:** thin everywhere, set once globally.
- **Navigation:** the sidebar has one link for each module, which opens its pages as cards without icons. There is no top bar: only the bell, in the corner. What users do for themselves is under Settings.
- **Motion:** forms, dialogs and popups open and close smoothly in about 200 ms. Respect the reduced-motion setting.
- **Toasts:** top centre of the page, in four types: error, warning, success, info.
- **Errors:** say what is wrong and how to fix it, beside the field when there is one. Never show server, database or stack trace text; log it on the server.

## State of the repo

- Phases 1 to 10 are built: `backend/` (Express) and `frontend/` (React). See `ROADMAP.md` for what comes next. There is no CI yet.
- **First setup:** `npm install` in both folders, copy `backend/.env.example` to `backend/.env` and fill it in, then run `npm run seed`.
- **Run it:** `npm run dev` in `backend/` and in `frontend/`. The app opens at http://localhost:5173.
- **Check it:** `npm test` in `backend/`; `npm run lint` and `npm run build` in `frontend/`.
- The database is `safi` in the MongoDB on port 27017, which must run as a replica set. Other projects have databases there too: touch only `safi`, and the `safi_test_…` databases that the tests make and remove.
- For browser tests, point `MONGO_URL` at a separate database. The audit trail cannot be erased, so test records in the real one stay forever.

## Building the next pages

- **Server:** check input with a schema, save inside one transaction, and record every change in the audit trail in that same transaction. Edits send the record's version, so two people cannot overwrite each other.
- **Rights:** add each new page and report to the server's resource list and to the client's menu, with a line for its card in `frontend/src/lib/pageNotes.js`, and protect both the address and the route.
- **Client:** reuse the shared list, form fields, account field, stepper, confirm dialog, save hook and report page. A small list with one form uses the record page, and a page with one Save uses the settings page. A new report only describes its filters and columns.
- **Ledger:** only the posting service in `backend/src/ledger/` writes ledger entries. It locks the company's books, so money is saved one document at a time. An entry is never edited or deleted: correct it by a reversal and a new entry.
- **Money in code:** amounts are whole paisa, rates are millionths, and dates are `YYYY-MM-DD` text in Pakistan time. Convert and format only with the money helpers.
- **Charges:** the accounts of a booking come only from its charge rows. The booking calculation and the row checks in `backend/src/ledger/` are the only places that read them.
- **Invoices:** the other services use the same invoice, booking and posting code as tickets. Each booking has a ledger entry of its own, and the figures of every posting are kept with it.
- **Services:** the fields of each service are listed once on the server (`backend/src/models/serviceDetails.js`) and once in the client (`frontend/src/lib/serviceForms.js`). Change both together.
- **Public vouchers:** the page behind a QR code needs no login. It never shows a price, shows only the end of a passport number, and its link can be switched off. Anything added to a voucher must keep to this.
- **Sales reports:** read the posted bookings through the shared loader in `backend/src/ledger/sales.js`, never the invoice itself, so a report agrees with the ledger after a correction. The columns of a row must add up to its net amount. In the client, an entry in the list of a report group makes its menu item and its route.
- **Receipts:** what each purpose may post to is decided in one place in `backend/src/ledger/`. New documents are settled only through its allocation functions, and never by changing a due amount.
- **Refunds and voids:** a refund reads the charges that were kept with the sale, never today's settings, except for CC. What is left of a charge is worked out in `backend/src/ledger/refunds.js` only. A void is a mirror and a charge on the sale invoice itself. Reports turn a refund into a minus in the shared sales loader, so a report never does it again.
- **Statements and closing:** both balance sheets, the closing checklist and the nightly check read one function in `backend/src/ledger/financialStatements.js`. Closing posts nothing: earlier profit is always calculated. Whatever changes a closed period goes through `backend/src/ledger/closing.js`.
- **Notifications:** nobody marks one as done or read. `backend/src/ledger/notifications.js` works out from the books what is open, and the stored records are only a history. A new kind is a rule there and a line in the client's list of kinds.
- **Messages and email:** WhatsApp has no API here: the page opens it with the text ready and staff confirm that it was sent. Email uses the setting of the user and only over an encrypted connection. In tests never send for real.
- **Money tests:** start from the invented golden data with `openGolden` in `backend/tests/golden.js`, and extend the golden scenario in each phase. The nightly self-check must find nothing wrong afterwards.
- `docs/wizpk-analysis.md` describes WizPK (CatalystWiz), the third-party back-office accounting and invoicing system the agency uses. Its Angular frontend and API are WizPK's, not this project's.

## Private data: `docs/wizpk-screenshots/`

- This folder contains real customer names, balances and passenger details.
- The PNG images and the folder's `README.md` are tracked in Git, so this repository must stay private. Never make it public or push it to a public remote: the images would remain in the history even if deleted later.
- The PDF and XLSX files in `14-exports/` are not in Git and exist only on the original computer. Never force-add them (`git add -f`), delete or overwrite them, or run `git clean -x` or `git clean -X`.
- Never upload the folder or send its contents to any other external service.
- Never copy record values from it into other tracked files, commit messages, issues, fixtures or seed data. Other docs describe structure only; use invented sample data.

## Screens to build

- The WizPK images are the specification: build every module, page, form, table and field they show. Ignore the names and amounts in them, and never leave something out because a list is empty.
- `SCREENS.md` lists every page and report, its phase and its images. `specs/` lists the fields, columns, filters and buttons of each, one file per phase; read `specs/how-to-read.md` first.
- Before building a page, read its entry in `specs/` and open its images. Check both again before finishing. If they differ, the images win: correct the entry.

## Finding a screen

- `docs/wizpk-screenshots/README.md` (if present) indexes the images and lists what was not captured. It is over 1,000 lines: read the top section, then grep for the page name instead of reading it all.
- File names follow the WizPK route, for example `invoice-ticket-add` or `voucher-journal-vouchers-edit`. WizPK's own misspellings are kept (`subsidiar-account`, `perfomance`), so search for partial words.
- Dropdown options are in `12-dropdowns/`, validation messages in `13-error-messages/`, and PDF/Excel report output in `14-exports/`.

## Using and editing the analysis

- Claims are labelled **Observed** or **Inferred**. Confirm inferred ones before building on them, and keep the labels when editing.
- Entity relationships, posting and locking behaviour, and the debit/credit mapping are inferred. Formulas and ledger entries run on WizPK's server and were never observed.
- WizPK is the agency's live production system. It may be opened only to view it, and only with GET requests. Never create, update, delete, post, lock, send, generate or import anything there: one changed record would upset the agency's financials.
- Never write WizPK login details into any file, and never copy real records from it. Note the structure only.
