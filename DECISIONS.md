# Decisions

A log of project decisions, newest first. Each entry has a date, the decision and the reason. When a decision changes, add a new entry and mark the old one as replaced.

## 2026-12-31: Ticketing comes first

- **Decision:** Plan and build ticketing next. What to hide or remove from the system waits.
- **Reason:** The project owner wants the full focus on ticketing.

## 2026-12-30: A pasted ticket goes to its booking

- **Decision:** The order is customer, booking, ticket. A pasted confirmation is put on the booking it belongs to. When there is none, the page warns and offers to create the booking there, without losing what was pasted.
- **Reason:** A ticket belongs to a booking, not only to a customer, and staff must not have to paste twice.

## 2026-12-28: Modules open as card pages

- **Decision:** A link in the sidebar opens a page with the pages of that module as cards, instead of a list that unfolds in the sidebar. The cards have a design in the background and no icons.
- **Reason:** Project owner's requirement, with a screenshot as the example.

## 2026-12-28: No top bar

- **Decision:** The top bar is removed, so a page starts at the top of the window. Only the bell stays, in the corner. The profile, the password and signing out are on a Settings page that every user has.
- **Reason:** Project owner's requirement.

## 2026-12-28: The project uses the MongoDB on port 27017

- **Decision:** Development and tests use the MongoDB that is installed on the computer, on port 27017. The project's own MongoDB on port 27018 is no longer used.
- **Reason:** Project owner's requirement. The one on 27018 only ran while its window was open, and the server stopped without it.

## 2026-12-28: Notifications stay until the work is done

- **Decision:** Opening a notification does not mark it as read. It stays highlighted until the work behind it is completed, for example until the customer has paid. It goes to administrators, and to users with access to that module.
- **Reason:** Project owner's requirement. A notification that is cleared by opening it can be forgotten while the money is still open.

## 2026-12-28: WhatsApp messages are sent by hand

- **Decision:** Staff send ready-made, editable messages as reminders. The button opens the WhatsApp app with the message ready, or WhatsApp Web when there is no app. Administrators see each message as a notification: message, receiver and number.
- **Reason:** Project owner's requirement. The agency has no WhatsApp API.

## 2026-12-28: No payment gateway

- **Decision:** The gateway pages of WizPK are not built: gateways, gateway types and payment invoices with PSID. This is an exception to building everything the images show.
- **Reason:** The project owner does not need it.

## 2026-12-25: Open questions wait until the whole system is built

- **Decision:** Build the remaining phases with the recommended answers. All open questions, mainly section 13 of `ACCOUNTING.md`, are answered together at the end, and the system is then adjusted to the answers.
- **Reason:** The project owner wants the complete system first. The recommendations keep their **Recommended** mark until then: this does not approve them.

## 2026-12-24: Nothing is posted before a moved cancellation

- **Decision:** When a document is cancelled after its date was closed, the cancellation takes a later date. The document can then only be posted again on or after that date.
- **Reason:** With an earlier date, both versions would count until the cancellation, and the amount would be doubled. The accountant found this in the phase 2 check, and the owner approved the rule together with fixing the 14 faults.

## 2026-12-24: Phase 2 uses the recommendations in ACCOUNTING.md

- **Decision:** Build the ledger with the recommendations in `ACCOUNTING.md` as they were on this date. Recommendations added while building still need the owner's or the accountant's approval, and keep their **Recommended** mark.
- **Reason:** The owner asked for phase 2 "using the recommendations in ACCOUNTING.md".

## 2026-12-24: Plan approved, tools chosen, phase 1 started

- **Decision:** Start phase 1 of `ROADMAP.md`. Tools: React with Vite, React Query, Tailwind and the JavaScript version of shadcn/ui; Express with Mongoose; Node's built-in test runner. React Query was added by the project owner.
- **Reason:** The owner was asked to approve the plan and these tools, and answered "use react-query and start with phase 1". React Query loads, caches and refreshes the data the pages get from the server.

## 2026-12-24: Compare with the live WizPK system after the phases are built

- **Decision:** Build from the screenshots, all of them. Do not log in to WizPK now. After the phases are built, log in and compare both systems module by module. Only GET requests are allowed there; never create or update a record.
- **Reason:** WizPK is in production, and any changed record would upset the agency's financials.

## 2026-12-24: View the live WizPK system, GET requests only

- **Status:** Replaced by "Compare with the live WizPK system after the phases are built".
- **Decision:** Log in to the live WizPK system and look at every module, using GET requests only.
- **Reason:** The project owner wanted the screens checked against the original system.

## 2026-12-24: The WizPK images are the specification

- **Decision:** Build what the images hold: every module, page, form, table and field. Ignore the names and amounts in them.
- **Reason:** Project owner's requirement. An empty list in the images is not a reason to leave a feature out.

## 2026-12-24: Interface rules

- **Decision:** Use the logo colours (white and sea blue or navy) with one contrasting accent colour. Thin scrollbars everywhere. Forms with more than three sections use a stepper. Forms, dialogs and popups open with smooth animation. Error, warning, success and info messages are toasts at the top centre. Error messages are clear, and no server or database error reaches the screen.
- **Reason:** Project owner's requirement.

## 2026-12-24: Accountant agent

- **Decision:** An accountant agent sets the accounting rules, guides the agents that build money features, and checks their figures.
- **Reason:** Figures must be exact, with no amount over or under counted.

## 2026-12-24: Receipts for every payment

- **Decision:** Every payment in the app, of any transaction type, is recorded as a receipt.
- **Reason:** Project owner's requirement.

## 2026-12-24: Record every amount change

- **Decision:** Every change to an amount, and its progress, is recorded and can be tracked.
- **Reason:** Project owner's requirement.

## 2026-12-24: Opening balances

- **Decision:** Customers, suppliers, agents and similar parties have opening balances, debit or credit, and the rest of the system uses them.
- **Reason:** The agency starts using the app with existing balances.

## 2026-12-24: Phases follow linked modules

- **Decision:** Plan the work in phases that keep linked modules together, with each module followed by its own reports.
- **Reason:** The modules depend heavily on each other.

## 2026-12-23: Private repository with the WizPK screenshots

- **Decision:** Make the GitHub repository private and store the WizPK screenshots in it. The exported PDF and Excel files stay out of Git.
- **Reason:** The project owner wants the screenshots on GitHub, and they show real customer data, so the repository must not be public.

## 2026-12-23: Fully replace WizPK

- **Decision:** The app will fully replace WizPK, the agency's current accounting system.
- **Reason:** Confirmed by the project owner. No further reason was given.

## 2026-12-23: Keep a roadmap and a decision log

- **Decision:** Track the plan in `ROADMAP.md` and log every decision here.
- **Reason:** To keep context and a reference for later work.

## 2026-12-23: Simple, readable code

- **Decision:** Code must be simple, straightforward and readable, with no shortcuts or rushed work.
- **Reason:** Project owner's requirement.

## 2026-12-23: MERN stack without TypeScript

- **Decision:** Use MongoDB, Express, React and Node.js, written in JavaScript only.
- **Reason:** Project owner's requirement.
