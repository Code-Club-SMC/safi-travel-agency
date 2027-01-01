# Phase 3: Lists, vendors and charges

## Shared lists

All use a dialog for add and edit. Row actions are edit and delete.

| Page | List columns | Form fields |
|---|---|---|
| Countries | country name, country code | Country name*, Country code* |
| Cities | city name, city code, country | City name*, City code*, Country* [list] |
| Credit terms | term name, term and unit, description | Term name*, Term*, Term unit* [list] (Day, Week, Month: only Day was seen, **Check live**), Description |
| Customer types | name, description | Customer type name*, Description. The images have Travel Agent and Corporate Client |
| Visit types | name, description, sale invoice prefix, refund invoice prefix, block visit type | Title*, Description, Sale invoice prefix*, Refund invoice prefix*, Block visit type |
| Booking categories | name, description, category type | Title*, Description, Category type* [list] (General, Insurance, Visa, Transport, Hotel, Ticket) |
| Ticket types | category name | Category name* (International, Domestic) |
| Flight class categories | category name | Category name* (Economy, Premium Economy, Business) |
| Flight classes | flight class name, category, description | Class name*, Category* [list], Description |
| GDS | code, name, description | Code*, Name*, Description (Galileo, Amadeus, Abacus, Web) |
| IATA numbers | name, description | IATA title*, Description |
| Rooms | room name, description | Room name*, Description (Sharing, Quad, Triple, Double, Single) |
| Room views | room name, description | Room view*, Description |
| Vehicles | name, make, model, registration number, description | Name*, Make, Model, Registration no.*, Description |
| Transport sectors | title, description | Title*, Description |
| Visa types | name, description | Name*, Description |
| Tour documents | title, description | Tour document title*, Description |
| Working shifts | name, description | Working shift title*, Details |

### Dynamic fields
Extra fields the agency adds to bookings.
- **List:** label, unique code, values, type, field mapping, actions.
- **Form:** Label*, Type* [list] (Numeric, Combo, Text), Unique ID*, Value*, Field mapping [list], Vendor ticks (Ticket, Hotel, Visa, Transport, General, Insurance), Lock.
- **Ours:** for a Combo, Value holds the choices with commas between them. For the other types it is what a booking starts with. Lock means that staff cannot change it on a booking, so a Combo cannot be locked. Field mapping lists the charge fields: the field shows beside that charge. **Check live.**

### City taxes
- **List:** code, name, amount, actions.
- **Form:** Code*, Name*, Amount*. Receivable ledger: Debit is fixed to $CUSTOMER, Credit [list]. Payable ledger: Debit [list], Credit is fixed to $SUPPLIER.
- **Ours:** an empty account means the same account as the fare. The lists leave out $CUSTOMER and $SUPPLIER, which would count a party twice. A new amount needs a reason.

## Charges

### Charge fields and formulas (ours)
Not in the images; the names appear in dropdowns and bookings. A field has: name, service, order, customer side, supplier side, and whether it adds to or takes away from the total. The formulas are PERCENTAGE and WHT AIRLINE. See section 4 of `ACCOUNTING.md`. **Check live.**
- The service, the sides and the refund setting are fixed after saving. A field that is used cannot be deleted, only switched off. The name "." in WizPK's list is left out.

### Service templates (ours)
One each for ticket, hotel, transport, visa, insurance and other services. A template sets which charge fields appear, their order, and the default accounts. **Check live.**
- The accounts use the charge allocation below, without a vendor and with one set for invoices and refunds. A charge can be ticked only when every side it uses has accounts.

### Fixed charge fields
Two columns: charge fields and available charge fields, with Save. Empty in the images, so its use is **inferred**: it names the charge that plays each part the system works with (main charge of each service, commission, extra bed, kept back on a refund). **Check live.**

### Other payable charge fields
A table of every charge field with an "Other payable" tick, and Save.
- **Ours:** a ticked field also needs the account that is owed.

### Charge allocation (shared by vendors, customers, suppliers and sales officers)
- **Table:** title, type, field, formula, customer debit, customer credit, supplier debit, supplier credit, customer value, supplier value, actions.
- **Form:** Vendor [list], Type* [list] (International, Domestic; tickets only), Field* [list], Formula [list] (PERCENTAGE, WHT AIRLINE).
- Customer side and supplier side, each with: Activated, Exclude customer or Exclude supplier, Debit* [list], Credit* [list], Value. The account lists start with $CUSTOMER and $SUPPLIER. A side that is not activated is disabled.
- The vendor label follows the tab: Airline, Hotel, Transport, Visa, General, Insurance.

## Vendors

Six pages: airline, hotel, transport, visa, insurance, general. **List:** code, title, short name, details, actions (edit, delete).

| Section | Fields |
|---|---|
| General information | Code*, Title*, Short name, Details |
| Address | Address 1, Address 2, State, Zip or postal code, Country [list], City [list, by country], Fax, Phone 1, Phone 2 |
| Airline information (airline only) | Character code*, Digit code*, IATA airline, Auto generate ticket with the next ticket number |
| Hotel information (hotel only) | Rank, Distance, Rate basis |
| Contact person | Table: name, designation, phone, actions. Dialog: Name*, Designation*, Email, Phone, Fax |
| Vendor fields | Tabs International and Domestic (airline only), and a switch between invoice charges and refund charges. Uses the charge allocation above, without a vendor |

Airline and hotel have five sections and the others four, so all six use the stepper.
