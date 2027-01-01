import { useState } from 'react';

// Holds the values and the messages of one form.
export function useForm(initial) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState({});

  function set(name, value) {
    setValues((current) => ({ ...current, [name]: value }));
    setErrors((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== name && !key.startsWith(`${name}.`))));
  }

  // Shows the messages and moves to the first field that needs attention.
  function fail(fields) {
    setErrors(fields);
    setTimeout(() => document.querySelector('[aria-invalid="true"]')?.focus(), 50);
  }

  return { values, errors, set, fail, setValues };
}

// Returns a message for each required field that is empty.
export function missing(values, labels) {
  return Object.fromEntries(Object.entries(labels)
    .filter(([name]) => !String(values[name] ?? '').trim())
    .map(([name, label]) => [name, `${label} is required.`]));
}
