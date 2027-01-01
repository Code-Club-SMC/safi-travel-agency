import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX, Upload } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Field } from '@/components/Fields';
import { Page, Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useCan } from '@/hooks/useMe';
import { api } from '@/lib/api';

const MOST = 50;
export function UploadMir() {
  const can = useCan();
  const queryClient = useQueryClient();
  const [files, setFiles] = useState([]);
  const [problem, setProblem] = useState('');
  const [round, setRound] = useState(0); // a new round empties the file box
  const send = useMutation({
    mutationFn: async () => api('/uploads/mir', { method: 'POST', body: { files: await Promise.all(files.map(async (file) => ({ name: file.name, text: await file.text() }))) } }),
    onSuccess: async (results) => {
      const failed = results.filter((one) => !one.done).length;
      setFiles([]);
      setRound(round + 1);
      if (failed) toast.warning(`${results.length - failed} read, ${failed} not read. The reasons are listed on the page.`);
      else toast.success(`${results.length} ${results.length === 1 ? 'file' : 'files'} read`);
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
    },
    onError: (error) => { if (error.status !== 401) setProblem(error.fields ? Object.values(error.fields)[0] : error.message); },
  });
  function choose(list) {
    const chosen = [...list];
    setProblem(chosen.length > MOST ? `Choose at most ${MOST} files at a time.` : '');
    setFiles(chosen.length > MOST ? [] : chosen);
  }
  return (
    <Page title="Upload MIR files">
      <Section title="Files" description="A MIR file is what Galileo writes when a ticket is issued. Each file becomes a draft invoice for the default customer. Nothing is posted: check every draft, choose its customer, and then post it.">
        {can('upload-mir:create')
          ? (
            <>
              <Field key={round} label="Choose files" required error={problem} hint={files.length ? `${files.length} ${files.length === 1 ? 'file is' : 'files are'} chosen.` : 'You can choose several at once.'} className="mb-5 max-w-xl">
                {(attributes) => <Input {...attributes} type="file" accept=".mir" multiple onChange={(event) => choose(event.target.files)} />}
              </Field>
              <Button disabled={!files.length || send.isPending} onClick={() => send.mutate()}><Upload /> {send.isPending ? 'Uploading…' : 'Upload all'}</Button>
            </>
          )
          : <p>You do not have the right to upload files.</p>}
      </Section>
      {send.data && (
        <Section title="Result">
          <ul className="max-w-3xl" role="status">
            {send.data.map((one) => (
              <li key={one.name} className="flex items-start gap-3 border-b py-2 text-sm">
                {one.done ? <CircleCheck className="size-5 shrink-0 text-primary" aria-label="Done" /> : <CircleX className="size-5 shrink-0 text-destructive" aria-label="Failed" />}
                <span className="font-semibold">{one.name}</span>
                <span>{one._id && <Link to={`/sale-invoices/${one._id}`} className="text-primary underline-offset-4 hover:underline">{one.number}</Link>} {one.message}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Page>
  );
}
