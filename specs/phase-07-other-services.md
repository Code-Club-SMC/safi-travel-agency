# Phase 7: Other services

Each is a part of the sale invoice, with the exchange rates, charges and summary described for tickets in phase 6. Row actions are view, edit, duplicate and delete.

## Pages

**Ours, all services:** WizPK's Template list held one template for each service, so the form has no Template field. A new booking starts as in WizPK: costing option Pax, room quantity 1, extra bed 0, status Confirm, a 13-digit booking number, and the customer's print name as booking name.

### Hotels
- **List:** booking number, check-in, check-out, customer total, supplier total, status, actions.
- **Details:** Template* [list], Check-in*, Check-out*, Supplier* [list], Hotel* [list], Room* [list], Room view* [list], Packages, Booking number* (filled in), Hotel voucher no., Nights (from the dates), Costing option [list] (Pax, Bed, Room), Room qty*, Extra bed qty, Booking status* [list] (Confirm, Pending), Category [list], Booking name*, Adjustment date, Remarks.
- **Charges:** Receivable room charge and bed charge, payable room charge and bed charge; these fill H.CHR and H.E.CHR by the costing option, as section 4 of `ACCOUNTING.md` says. The form shows the calculation before saving.
- **Paxes:** add one or all. Table: name, pax type, PP issued, remove.
- **Flight details:** Add. Table: sector, flight date, ETD, ETA, flight no., arrival date, action. The add form is not in the images. **Check live.**

### Transport
- **List:** booking number, booking name, customer total, supplier total, status, actions.
- **Details:** Template*, Supplier*, Car rental* [list], Vehicle* [list], Sector [list], Booking number*, Reference no., Category [list], Booking name, Adjustment date, Remarks.
- **Charges:** T.CRG. **Paxes:** add one or all. Table: name, pax type, remove.
- **Ours, all optional:** vehicle quantity, pickup date and time, and flight no. The vouchers print them, but the form in the images has no field for them. **Check live.**

### Visas
- **List:** booking number, template, supplier, vendor, customer total, supplier total, status, actions.
- **Details:** Template*, Supplier*, Visa agency* [list], Visa type* [list], Booking number*, Reference no., Visa apply date, Expiry date, Visa package, Adjustment date, Category [list], Remarks.
- **Expiry date** stays disabled until the visa apply date is chosen.
- **Charges:** Receivable adult, child and infant rates; payable adult, child and infant rates; these fill V.CHR. **Paxes:** as transport.

### Insurance
- **List:** the same as visas.
- **Details:** Template*, Supplier*, Insurance vendor* [list], Pax* [list], Booking date, Policy no., Departure date, Travel country [list], Booking number, Reference no., Beneficiary name, Beneficiary relation, Coverage, Category [list], Adjustment date, Remarks.
- **Charges:** I.CHR.

### Other services
- **List:** pax, booking number, template, customer total, supplier total, status, actions.
- **Details:** Template*, Supplier*, Vendor* [list], Pax* [list], Date*, Booking number, Reference no., Category [list], Stock item no., Adjustment date, Remarks.
- **Charges:** O.CHR.

### Public voucher page (QR code)
The hotel, Umrah and service vouchers carry a QR code that opens the voucher without a login. The page itself is not in the images. **Check live.** **Ours:** the link holds a long random key, shows no prices and only the end of each passport number, and can be switched off. Contacts and guest dates typed on a voucher are printed, not saved.

## Reports

### Master productivity
- **Filters:** From*, To*, Customer, Supplier, Product (each service).
- **Columns:** Invoice date and no., company, branch, cost centre, sales, SPO, working shift, product, pax name, sector, category, customer, print name, pax quantity, ticket or document no., airline, supplier; gross sales, total refund and net sales, each with receivable, payable, income.
- **Order and totals:** Supplier total. Cost centre and working shift stay empty: an invoice has neither. Refund columns come in phase 8.

### Proposed visa daily sales
- **Filters:** From*, To*, Submission from and to dates, Visa type, Currency type.
- **Columns:** No., receipt date, submission date, invoice no., self or agent, applicant name, passport no., visa type, visa fee, commission, CC charges, total sale, contact no., email.
- **Order and totals:** Total. Signatures: received by, prepared by, director.

### Umrah hotel voucher
- **Filters:** Invoice number*, Branch*.
- **Columns:** Heading: voucher no., agent reference, date, PNR. Guests: no., name, passport no., date. Flights: flight no., sector, departure date and time, arrival date and time. Hotels: name, city, check in, check out, nights, room type, quantity, view, hotel no. Transport: sector or route, vehicle, date, pickup time, flight no.
- **Order and totals:** Guest counts (adult, child, infant, total); QR code with Save; terms and conditions; two contact lines; booking date, package name, sales person, user. The Umrah footer from preferences.

### Hotel voucher
- **Filters:** Invoice number*.
- **Columns:** Heading: voucher no., customer, date and time, PNR. Guests: no., name, passport no., nationality, group no. Hotels: name, city, check in, check out, nights, room type, room view, meal type, voucher no.
- **Order and totals:** QR code with Save; sales person; terms and conditions; contacts, which can be added or removed before printing; booking date.

### Hotel check-in
- **Filters:** From, To, Check in date, Check out date, Customer, Supplier, Passenger name, Hotel, Room, Currency type.
- **Columns:** Invoice date and no., customer, pax, voucher no., adults, children, infants, total pax, hotel, check in, check out, nights, room type, room quantity, extra beds, supplier, receivable, received.
- **Order and totals:** Total.

### Service voucher
- **Filters:** Invoice number*.
- **Options:** A tick for each of hotel, transport, visa, insurance and general.
- **Columns:** Heading as the hotel voucher. Passengers: no., name, passport no., nationality, pax type, group no. Visas: name, passport no., visa no., type, date. Flights: flight no., sector, departure and arrival dates and times. Hotels: name, city, check in, check out, nights, room type, quantity, meal type, view. Transport: route, vehicle, quantity, date, pickup, remarks. Insurance: passenger, pax type, vendor, policy no., travel country, coverage. Other: date, category, reference no., remarks.
- **Order and totals:** QR code with Save; sales person; notes and terms; contacts; booking date.
