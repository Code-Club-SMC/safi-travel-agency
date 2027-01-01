# Phase 1: Foundation

## Pages

### Login
Username*, Password* (show or hide), Sign in, Forgot password.
- **Ours:** Forgot password tells the user to ask an administrator, who sets a new one on the user form.
- WizPK's login also has a group of companies (GOC) list, and each agency has its own address.

### User menu and profile
Name, Group of company, Company [list], Branch name [list], Reporting branches (tick all or some). The chosen branch is where new documents are saved. The ticked branches are the ones reports cover.

### Change password
Email address*, Password*, Confirm password*.
- **Ours:** also ask for the current password.

### Users
- **List:** username, email address, phone number, status, actions (edit). No delete.
- **Form, 11 sections, so it uses the stepper:**

| Section | Fields |
|---|---|
| Basic information | Username (fixed after saving), Display name*, Email address*, Phone number, Password, Confirm password*, User role* [list], Active |
| Assign branch | Company [list]; two tables, available and assigned: company name, branch name |
| Assign groups | Group name, description, assign |
| Assign resources | Resource name, category, and ticks for Create, View, Update, Delete, Lock, Unlock; tick all |
| Assign customers | Branch, then customers to assign |
| Assign suppliers | Branch, then suppliers to assign |
| Assign voucher type | Branch [list]; title, prefix, assign |
| Sale invoice type | Branch [list], then invoice types |
| Assign signature | Ticks: Signature 1, Signature 2, Signature 3 (the branch's signatures this user may print) |
| Email setting | Username*, Password*, Sent from*, Host*, Port*, Invoice format*, Tour invoice format*, Mail subject*, Mail body* |
| User role | Role* [list]. Its options were not shown, so ours repeats the role from Basic information. **Check live** |

- Assign voucher type works since phase 2. Assign customers and suppliers become usable when those lists exist (phase 4).
- **Ours:** the email password is encrypted and never shown again. The email section is needed only when "This user sends invoices by email" is ticked. When editing, the email address can be corrected and a new password set; WizPK fixes both.
- **Ours:** nobody can give, or take over, rights they do not have. Only an administrator can create or change an administrator.

### User groups and rights
- **List:** group name, description, actions (edit, view, delete).
- **Form:** Group name*, Group priority*, Description, and the same resource table as above with search and tick all. At least one resource is required.
- WizPK lists about 190 resources. Ours are the pages and reports in `SCREENS.md`.

### Branch images
Branch* [list], Logo 1, Logo 2, Signature 1, Signature 2, Signature 3. Each is an image upload with a preview.

### Company and branch setup (ours)
Not in the images. Needed by profile, rights and printing: group of company, company, branch code and name, address, phone, licence number, NTN, IATA number, currency.

## Reports

### Audit trail
- **Filters:** From*, To*, User, Reference number.
- **Columns:** No., branch, date and time, module, reference no., action (Created, Modified, Deleted), username, remarks.
- **Ours:** WizPK writes one long sentence. Ours lists each changed field with its old and new value, and the reason.
