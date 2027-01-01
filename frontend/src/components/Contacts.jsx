import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { DataTable } from '@/components/DataTable';
import { RecordForm } from '@/components/RecordForm';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';

const FIELDS = [
  { name: 'name', label: 'Name', required: true },
  { name: 'designation', label: 'Designation', required: true },
  { name: 'email', label: 'Email', maxLength: 200, check: (email) => !/^\S+@\S+\.\S+$/.test(email.trim()) && 'Enter a full email address, like name@example.com.' },
  { name: 'phone', label: 'Phone' },
  { name: 'fax', label: 'Fax' },
];

// The contact persons of a vendor, customer or supplier. They are saved together with it.
export function Contacts({ contacts, onChange, error }) {
  const [editing, setEditing] = useState(null); // { index, opened }
  const [open, setOpen] = useState(false);
  const edit = (index) => { setEditing({ index, opened: Date.now() }); setOpen(true); };
  function save(contact) {
    onChange(editing.index < contacts.length ? contacts.with(editing.index, contact) : [...contacts, contact]);
    setOpen(false);
  }
  return (
    <>
      {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
      <Button type="button" variant="secondary" className="mb-4" onClick={() => edit(contacts.length)}><Plus /> Add contact person</Button>
      <DataTable
        caption="Contact persons"
        empty="There are no contact persons yet."
        rows={contacts}
        rowKey={(contact) => contacts.indexOf(contact)}
        columns={[
          { label: 'Name', value: (contact) => contact.name },
          { label: 'Designation', value: (contact) => contact.designation },
          { label: 'Phone', value: (contact) => contact.phone },
          {
            label: 'Actions',
            className: 'py-1',
            value: (contact) => (
              <div className="-ml-2 flex">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Edit ${contact.name}`} onClick={() => edit(contacts.indexOf(contact))}><Pencil className="text-primary" /></Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${contact.name}`} onClick={() => onChange(contacts.filter((item) => item !== contact))}><Trash2 className="text-destructive" /></Button>
              </div>
            ),
          },
        ]}
      />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
          {editing && <RecordForm key={editing.opened} title="contact person" fields={FIELDS} record={contacts[editing.index]} onSave={save} onClose={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
