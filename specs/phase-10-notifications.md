# Phase 10: Notifications

The payment gateway pages of WizPK (0398-0402, 7281-7285) are left out: the owner does not need them. See `DECISIONS.md`, 2026-12-28.

## Pages

### Notifications (ours)
- **Bell** in the header of every page, with the number of open notifications. It shows the newest ones and a link to the page.
- **List:** what is to be done, amount, since when, due or overdue, last reminder, buttons to do it. Tabs: To do, Done. Filter by kind, and search. One for each customer or supplier, with the amount of each branch under it.
- **Kinds:** customer payment, supplier payment, money to give back, cheque to clear, WhatsApp message to send, fault in the books.
- **A notification stays highlighted until the work is done.** Opening it changes nothing. It is marked as done by the system itself, and it comes back when the work is undone, for example when a cheque bounces.
- Seen by administrators, and by users with the right to notifications and to the page where the work is done.

### WhatsApp messages (ours)
- **Form:** Message* [list of ready-made messages], Send to*, WhatsApp number*, Text* (filled in and editable). Buttons: Cancel, Save for later, Send on WhatsApp.
- **Send on WhatsApp** opens the WhatsApp app with the message ready, or WhatsApp Web when there is no app. Staff press send there: we have no WhatsApp API, so the system cannot send by itself or see that it was sent.
- Until staff confirm that it was sent, administrators have the notification: Message regarding "[message]" to [receiver] on [number].
- **Can be started from:** a notification about a customer or supplier, a sale invoice, and the messages page.
- **List:** date, message, receiver, number, status (To send, Sent, Cancelled), sent by.

### Ready-made messages (ours)
- **List:** name, used for, text, active. **Form:** Name*, Used for* [list], Text*, Active.
- Words such as {name} and {amount} are filled in when a message is written.

### Email invoices
- **Filter:** From date*, To date, Invoice type* (Sale and others), Invoice type [list], Invoice number, Filter.
- **Mail settings:** Format* [list].
- **Table:** branch code, invoice no., customer, invoice status, invoice total, with ticks to choose. Send, Cancel.
- WizPK calls this page Notification and repeats the "Invoice type" label. The second one probably means Booking or Quotation. **Check live.**
- Sending uses the email setting of the user (phase 1). **Ours:** the date and address of the last email of each invoice.
