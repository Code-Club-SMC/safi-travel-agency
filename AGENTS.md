# AGENTS.md

## What this project is

A back-office web app for Safi Travel Agency. Staff will use it to record sales (tickets, hotels, transport, visas, insurance), refunds, customer receipts and supplier payments, and to run accounting reports. It will fully replace WizPK, the third-party system the agency uses today. It is not a booking engine.

## Stack and code style

- MERN: MongoDB, Express, React, Node.js.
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

## State of the repo

- Documentation only so far. There is no application code, manifest, build, test, lint or CI. When the first code lands, add its real commands here.
- `docs/wizpk-analysis.md` describes WizPK (CatalystWiz), the third-party back-office accounting and invoicing system the agency uses. Its Angular frontend and API are WizPK's, not this project's.

## Private data: `docs/wizpk-screenshots/`

- This folder contains real customer names, balances and passenger details.
- The PNG images and the folder's `README.md` are tracked in Git, so this repository must stay private. Never make it public or push it to a public remote: the images would remain in the history even if deleted later.
- The PDF and XLSX files in `14-exports/` are not in Git and exist only on the original computer. Never force-add them (`git add -f`), delete or overwrite them, or run `git clean -x` or `git clean -X`.
- Never upload the folder or send its contents to any other external service.
- Never copy record values from it into other tracked files, commit messages, issues, fixtures or seed data. Other docs describe structure only; use invented sample data.

## Finding a screen

- `docs/wizpk-screenshots/README.md` (if present) indexes the images and lists what was not captured. It is over 1,000 lines: read the top section, then grep for the page name instead of reading it all.
- File names follow the WizPK route, for example `invoice-ticket-add` or `voucher-journal-vouchers-edit`. WizPK's own misspellings are kept (`subsidiar-account`, `perfomance`), so search for partial words.
- Dropdown options are in `12-dropdowns/`, validation messages in `13-error-messages/`, and PDF/Excel report output in `14-exports/`.

## Using and editing the analysis

- Claims are labelled **Observed** or **Inferred**. Confirm inferred ones before building on them, and keep the labels when editing.
- Entity relationships, posting and locking behaviour, and the debit/credit mapping are inferred. Formulas and ledger entries run on WizPK's server and were never observed.
- WizPK is the agency's live system and was captured read-only. Do not save, post, lock, send, generate or import anything there unless the user explicitly asks.
