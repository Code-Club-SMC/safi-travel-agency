import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// The countries, cities, types and services that forms choose from.
export function useLists() {
  return useQuery({ queryKey: ['list-options'], queryFn: () => api('/list-options') });
}

// The charge fields, templates and accounts that charge settings choose from.
export function useCharges(enabled = true) {
  return useQuery({ queryKey: ['charge-options'], queryFn: () => api('/charges/options'), enabled });
}

export const asOptions = (records) => records.map(({ _id, code, name }) => ({ _id, code, title: name }));
