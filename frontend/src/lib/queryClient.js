import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

// When the session has ended, forget the user. The layout then shows the sign-in page.
function onError(error) {
  if (error.status !== 401 || !queryClient.getQueryData(['me'])) return;
  queryClient.clear();
  queryClient.setQueryData(['me'], null);
  toast.info(error.message);
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({
    onError,
    // Any saved change can complete or reopen a notification.
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['notifications'] }); },
  }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Only a lost connection or a server fault is worth another try.
      retry: (count, error) => count < 2 && (error.status === 0 || error.status >= 500),
    },
  },
});
