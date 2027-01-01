import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { SearchField } from '@/components/AccountField';
import { SelectField, TextField } from '@/components/Fields';
import { LoadError, Loading } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { missing, useForm } from '@/hooks/useForm';
import { useSave } from '@/hooks/useSave';
import { api } from '@/lib/api';
import { openWhatsApp, openWhatsAppWeb } from '@/lib/whatsapp';

const REFRESH = ['whatsapp-messages'];
// Which ready-made messages are about whom.
const PARTY_OF = { 'Customer payment': 'customer', 'Money to give back': 'customer', Invoice: 'customer', 'Supplier payment': 'supplier' };

// Writes a WhatsApp message, or sends one that was saved. `start` is null, or what is known already: { party, use, invoice } for a new one, or { message } with the id of a saved one.
export function MessageDialog({ start, onClose }) {
  const [last, setLast] = useState(start); // keeps the content while the dialog closes
  if (start && start !== last) setLast(start);
  return (
    <Dialog open={Boolean(start)} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">{last && <Content key={JSON.stringify(last)} start={last} onClose={onClose} />}</DialogContent>
    </Dialog>
  );
}

function Content({ start, onClose }) {
  const [opened, setOpened] = useState(null); // the message that is waiting in WhatsApp
  if (opened) return <Confirm message={opened} onClose={onClose} />;
  return (
    <>
      <DialogHeader>
        <DialogTitle>WhatsApp message</DialogTitle>
        <DialogDescription>You can change the text. WhatsApp opens with it ready, and you press send there. Fields marked * are required.</DialogDescription>
      </DialogHeader>
      {start.message ? <SavedMessage id={start.message} onOpened={setOpened} onClose={onClose} /> : <NewMessage start={start} onOpened={setOpened} onClose={onClose} />}
    </>
  );
}

function SavedMessage({ id, ...more }) {
  const [readAt] = useState(() => Date.now()); // the amount is checked again each time this opens
  const { data, error, refetch } = useQuery({ queryKey: ['whatsapp-messages', id, readAt], queryFn: () => api(`/whatsapp-messages/${id}`), staleTime: Infinity, gcTime: 0 });
  if (error) return <LoadError error={error} retry={refetch} />;
  if (!data) return <Loading />;
  if (data.state !== 'waiting') return <p className="py-4">This message was already {data.state} by {data.closedBy}.</p>;
  return <MessageForm message={{ _id: id, version: data.__v }} base={{ current: data.current }} first={data} notes={data.warning ? [{ note: data.warning }] : []} {...more} />;
}

function NewMessage({ start: { party = '', use = '', invoice = '' }, ...more }) {
  const options = useQuery({ queryKey: ['whatsapp-messages', 'options'], queryFn: () => api('/whatsapp-messages/options') });
  const [chosen, setChosen] = useState({ template: '', party });
  const templates = (options.data?.templates ?? []).filter((one) => (use ? one.use === use || one.use === 'General' : one.use !== 'Invoice'));
  const template = templates.find((one) => one._id === chosen.template) ?? (use ? templates.find((one) => one.use === use) : undefined);
  const partyKind = PARTY_OF[template?.use];
  const isReady = Boolean(template && (invoice || chosen.party || !partyKind));
  const draft = useQuery({
    queryKey: ['whatsapp-messages', 'draft', template?._id, chosen.party, invoice], enabled: isReady, staleTime: Infinity, gcTime: 0, retry: false,
    queryFn: () => api(`/whatsapp-messages/draft?${new URLSearchParams({ template: template._id, party: chosen.party, invoice })}`),
  });
  if (options.error) return <LoadError error={options.error} retry={options.refetch} />;
  if (!options.data) return <Loading />;
  if (!templates.length) return <p className="py-4">There is no ready-made message for this yet. Add one on the Ready-made messages page.</p>;

  // The form of these two fields only, so that a change of either fills in the text again.
  const picker = {
    values: { template: template?._id ?? '', party: chosen.party }, errors: draft.error?.fields ?? {},
    set: (name, value) => setChosen((now) => {
      const next = { ...now, [name]: value };
      const kind = PARTY_OF[templates.find((one) => one._id === next.template)?.use];
      return kind && next.party && options.data.parties.find((one) => one._id === next.party)?.kind !== kind ? { ...next, party: '' } : next;
    }),
  };
  const parties = options.data.parties.filter((one) => !partyKind || one.kind === partyKind);
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <SelectField form={picker} name="template" label="Message" required options={templates.map(({ _id, name }) => ({ value: _id, label: name }))} />
        {!party && !invoice && template && <SearchField form={picker} name="party" label="Customer or supplier" required={Boolean(partyKind)} emptyLabel={partyKind ? undefined : 'Somebody else'} options={parties.map(({ _id, code, name }) => ({ _id, code, title: name }))} />}
      </div>
      {draft.error && (draft.error.fields && !party ? null : <p role="alert" className="text-destructive">{draft.error.fields?.party ?? draft.error.message}</p>)}
      {draft.isFetching && <Loading />}
      {draft.data && !draft.isFetching
        ? <MessageForm key={draft.dataUpdatedAt} base={{ template: template._id, party: chosen.party, invoice, amount: draft.data.amount }} first={{ ...draft.data, number: draft.data.numbers[0]?.number ?? '' }} numbers={draft.data.numbers} notes={draft.data.notes} {...more} />
        : <DialogFooter><Button type="button" variant="outline" onClick={more.onClose}>Cancel</Button></DialogFooter>}
    </>
  );
}

// `base` is what a new message is about, or the amount that a saved one shows now, and `message` is { _id, version } of a saved one.
function MessageForm({ base, message, first, numbers = [], notes, onOpened, onClose }) {
  const form = useForm({ receiver: first.receiver, number: first.number && `+${first.number}`, text: first.text });
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: () => api(message ? `/whatsapp-messages/${message._id}` : '/whatsapp-messages', { method: message ? 'PUT' : 'POST', body: { ...base, ...form.values, version: message?.version } }),
    onError: (error) => { if (error.fields) form.fail(error.fields); if (error.status !== 401 && (!error.fields || error.fields.party)) toast.error(error.fields?.party ?? error.message); },
  });
  async function submit(event) {
    event.preventDefault();
    const isLater = event.nativeEvent.submitter?.value === 'later';
    const problems = missing(form.values, { receiver: 'Send to', number: 'WhatsApp number', text: 'Text' });
    if (Object.keys(problems).length) return form.fail(problems);
    const saved = await save.mutateAsync().catch(() => null); // the message is shown by onError
    if (!saved) return null;
    queryClient.invalidateQueries({ queryKey: REFRESH, refetchType: 'none' });
    queryClient.invalidateQueries({ queryKey: [...REFRESH, 'list'] });
    if (isLater) { toast.success('Message saved. It stays in the notifications until it is sent.'); return onClose(); }
    openWhatsApp(saved.number, saved.text);
    return onOpened(saved);
  }
  const addSentence = (sentence) => form.set('text', `${form.values.text.trim()} ${sentence}`);
  return (
    <form noValidate onSubmit={submit} className="grid gap-5">
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField form={form} name="receiver" label="Send to" required maxLength={100} />
        <TextField form={form} name="number" label="WhatsApp number" required type="tel" maxLength={30} hint={first.number ? 'With the country code.' : 'No number is saved for them. Type one, like 0300 1234567.'} />
        {numbers.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 text-sm sm:col-span-2">
            Saved numbers: {numbers.map(({ label, number }, index) => <Button key={`${number} ${index}`} type="button" size="sm" variant="outline" onClick={() => form.set('number', `+${number}`)}>{label} +{number}</Button>)}
          </div>
        )}
      </div>
      <TextField form={form} name="text" label="Text" required multiline rows={6} maxLength={2000} />
      {notes.map(({ note, sentence }) => (
        <p key={note} className="flex flex-wrap items-start gap-x-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-signal" /> <span className="min-w-0 flex-1">{note}</span>
          {sentence && <Button type="button" variant="link" size="sm" className="h-auto p-0" disabled={form.values.text.includes(sentence)} onClick={() => addSentence(sentence)}>Say this in the text</Button>}
        </p>
      ))}
      <DialogFooter className="sm:justify-between">
        <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button type="submit" value="later" variant="outline" disabled={save.isPending}>Save for later</Button>
          <Button type="submit" disabled={save.isPending}><MessageCircle /> Send on WhatsApp</Button>
        </div>
      </DialogFooter>
    </form>
  );
}

// WhatsApp never tells us whether the message was sent, so staff say it.
function Confirm({ message: { _id, version, number, text }, onClose }) {
  const sent = useSave({ success: 'Marked as sent', refresh: REFRESH, onDone: onClose });
  return (
    <div className="appear grid gap-4">
      <DialogHeader>
        <DialogTitle>Did you send it in WhatsApp?</DialogTitle>
        <DialogDescription>The message to +{number} is ready in WhatsApp. Press send there, then come back here. Until you confirm it, it stays in the notifications.</DialogDescription>
      </DialogHeader>
      <p className="max-h-48 overflow-y-auto border-l-4 border-primary bg-muted px-4 py-3 text-sm whitespace-pre-line">{text}</p>
      <DialogFooter className="sm:justify-between">
        <Button variant="outline" onClick={() => openWhatsAppWeb(number, text)}>Open WhatsApp Web</Button>
        <div className="flex flex-col-reverse gap-2 sm:flex-row">
          <Button variant="outline" onClick={onClose}>Not yet</Button>
          <Button disabled={sent.isPending} onClick={() => sent.mutate({ path: `/whatsapp-messages/${_id}/sent`, method: 'POST', body: { version } })}>Yes, it was sent</Button>
        </div>
      </DialogFooter>
    </div>
  );
}
