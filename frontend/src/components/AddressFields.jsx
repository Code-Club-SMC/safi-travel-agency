import { SearchField } from '@/components/AccountField';
import { TextField } from '@/components/Fields';
import { asOptions } from '@/hooks/useLists';

// The address of a vendor, customer, supplier or sales officer. `required` marks the country and the city.
export function AddressFields({ form, lists, required }) {
  const { values, set } = form;
  const field = (key, label, maxLength) => <TextField form={form} name={key} label={label} maxLength={maxLength} />;
  return (
    <div className="grid max-w-3xl gap-5 sm:grid-cols-2">
      {field('address1', 'Address 1')}
      {field('address2', 'Address 2')}
      {field('state', 'State')}
      {field('postalCode', 'Zip code', 20)}
      <SearchField form={{ ...form, set: (key, value) => { set(key, value); if (value !== values.country) set('city', ''); } }} name="country" label="Country" required={required} options={asOptions(lists.countries)} emptyLabel="None" />
      <SearchField form={form} name="city" label="City" required={required} options={asOptions(lists.cities.filter((city) => city.country === values.country))} emptyLabel="None" disabled={!values.country} hint={values.country ? 'Cities of this country. Add a missing one on the Cities page.' : 'Choose the country first.'} />
      {field('fax', 'Fax', 50)}
      {field('phone1', 'Phone 1', 50)}
      {field('phone2', 'Phone 2', 50)}
    </div>
  );
}
