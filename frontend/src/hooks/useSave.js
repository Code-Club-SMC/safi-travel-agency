import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '@/lib/api';

// Saves something, says so, and refreshes the data it affects.
// A message about a field goes beside that field; anything else is a toast.
export function useSave({ success, refresh, form, onDone }) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ path, method, body }) => api(path, { method, body }),
    onSuccess: async (data) => {
      await Promise.all(refresh.map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
      toast.success(success);
      data?.warnings?.forEach((warning) => toast.warning(warning, { duration: 10_000 }));
      onDone?.(data);
    },
    onError: (error) => {
      if (error.fields && form) form.fail(error.fields);
      else if (error.status !== 401) toast.error(error.message);
    },
  });
}
