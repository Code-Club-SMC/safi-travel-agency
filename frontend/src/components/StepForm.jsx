import { Check, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Section } from '@/components/Page';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

// A form in sections: up to three on one page, and more than three as numbered steps.
export const StepForm = (props) => (props.steps.length > 3 ? <Stepper {...props} /> : <OnePage {...props} />);

function OnePage({ steps, form, cancelTo, saveLabel, onSave, second, pending, footer }) {
  function save(event, send = onSave) {
    event.preventDefault();
    const problems = Object.assign({}, ...steps.map((step) => step.check?.()));
    if (Object.keys(problems).length) form.fail(problems);
    else send();
  }
  return (
    <form noValidate onSubmit={(event) => save(event)}>
      {steps.map(({ title, description, content }) => <Section key={title} title={title} description={description}>{content}</Section>)}
      {footer}
      <div className="mt-8 flex flex-wrap justify-between gap-3 border-t pt-4">
        <Button variant="outline" asChild><Link to={cancelTo} viewTransition>Cancel</Link></Button>
        <div className="flex flex-wrap gap-2">
          {second && <Button type="button" variant="secondary" onClick={(event) => save(event, second.onSave)} disabled={pending}>{second.label}</Button>}
          <Button type="submit" disabled={pending}>{pending ? 'Saving…' : saveLabel}</Button>
        </div>
      </div>
    </form>
  );
}

// Each step is { title, description, fields, check, content }, and `footer` shows on every one.
// `fields` names the fields on the step, and `check` returns a message for each one that is wrong.
// `onSave` returns the server's field messages when it could not save. `second` is { label, onSave }: another way to save, on the last step.
function Stepper({ steps, form, cancelTo, saveLabel, onSave, second, pending, isEdit, footer }) {
  const [current, setCurrent] = useState(0);
  const [reached, setReached] = useState(isEdit ? steps.length - 1 : 0);
  const listRef = useRef(null);

  // Keep the current step in view when the list of steps is longer than the screen.
  useEffect(() => { listRef.current.children[current].scrollIntoView({ block: 'nearest', inline: 'center' }); }, [current]);

  const stepOf = (field) => steps.findIndex((step) => step.fields?.some((name) => field === name || field.startsWith(`${name}.`)));
  const hasError = (index) => Object.keys(form.errors).some((field) => stepOf(field) === index);

  function open(index) {
    setCurrent(index);
    setReached((furthest) => Math.max(furthest, index));
    document.querySelector('main')?.scrollTo({ top: 0 });
  }

  // Moving forward checks every step on the way, and stops at the first one with a problem.
  function passes(from, to) {
    for (let index = from; index < to; index += 1) {
      const problems = steps[index].check?.() ?? {};
      if (Object.keys(problems).length) {
        open(index);
        form.fail(problems);
        return false;
      }
    }
    return true;
  }

  const goTo = (index) => { if (index <= current || passes(current, index)) open(index); };

  async function save(send = onSave) {
    if (!passes(0, steps.length)) return;
    const problems = await send();
    const step = problems ? stepOf(Object.keys(problems)[0]) : -1;
    if (step >= 0) open(step);
  }

  const isLast = current === steps.length - 1;
  const { title, description, content } = steps[current];
  return (
    <form noValidate className="grid gap-x-10 gap-y-6 lg:grid-cols-[17rem_1fr]" onSubmit={(event) => { event.preventDefault(); if (isLast) save(); else goTo(current + 1); }}>
      <ol ref={listRef} className="relative flex gap-1 overflow-x-auto p-1 lg:sticky lg:top-0 lg:max-h-[calc(100dvh-3rem)] lg:flex-col lg:self-start lg:overflow-y-auto lg:border-r lg:pr-6">
        {steps.map((step, index) => {
          const isCurrent = index === current;
          const isDone = index < reached || (isEdit && !isCurrent);
          return (
            <li key={step.title} className="shrink-0">
              <button type="button" onClick={() => goTo(index)} disabled={index > reached + 1} aria-current={isCurrent ? 'step' : undefined} className={cn('flex w-full items-start gap-3 rounded-md p-2 text-left transition-colors duration-200 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default', isCurrent ? 'bg-secondary' : 'enabled:hover:bg-muted')}>
                <span className={cn('grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold transition-colors duration-200', isCurrent && 'border-primary bg-primary text-white', !isCurrent && isDone && 'border-primary text-primary', !isCurrent && !isDone && 'border-input text-muted-foreground', hasError(index) && 'border-destructive bg-white text-destructive')}>
                  {hasError(index) ? <TriangleAlert className="size-4" aria-label="Needs attention" /> : isDone && !isCurrent && !isEdit ? <Check className="size-4" aria-label="Done" /> : index + 1}
                </span>
                <span className={cn(!isCurrent && 'max-lg:sr-only')}>
                  <span className={cn('block text-sm font-semibold whitespace-nowrap', isCurrent || isDone ? 'text-navy' : 'text-muted-foreground')}>{step.title}</span>
                  <span className="hidden text-sm text-muted-foreground lg:block">{step.description}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="flex min-w-0 flex-col">
        <div key={current} className="appear min-h-80">
          <h2 className="mb-1 text-lg font-semibold">{title}</h2>
          <p className="mb-5 text-sm text-muted-foreground">{description}</p>
          {content}
        </div>
        {footer && <div className="mt-8">{footer}</div>}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button variant="outline" asChild><Link to={cancelTo} viewTransition>Cancel</Link></Button>
          <div className="flex flex-wrap gap-2">
            {isEdit && !isLast && <Button type="button" variant="secondary" onClick={() => save()} disabled={pending}>{pending ? 'Saving…' : saveLabel}</Button>}
            <Button type="button" variant="outline" onClick={() => goTo(current - 1)} disabled={current === 0}>Previous</Button>
            {isLast && second && <Button type="button" variant="secondary" onClick={() => save(second.onSave)} disabled={pending}>{second.label}</Button>}
            <Button type="submit" disabled={pending}>{!isLast ? 'Next' : pending ? 'Saving…' : saveLabel}</Button>
          </div>
        </div>
      </div>
    </form>
  );
}
