import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

// The signed-in user with their rights and branches, or null when nobody is signed in.
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api('/auth/me').catch((error) => {
      if (error.status === 401) return null;
      throw error;
    }),
  });
}

export function useCan() {
  const { data: me } = useMe();
  return (right) => Boolean(me?.rights.includes(right));
}
