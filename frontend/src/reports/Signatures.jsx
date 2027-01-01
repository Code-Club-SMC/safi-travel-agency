export const SIGNATURES = ['Prepared by', 'Checked by', 'Approved by', 'Received by'];

// Lines to sign on, at the foot of a print-out.
export const Signatures = ({ names = SIGNATURES, preparedBy = '' }) => (
  <div className="mt-14 grid gap-6 text-center" style={{ gridTemplateColumns: `repeat(${names.length}, minmax(0, 1fr))` }}>
    {names.map((name) => <p key={name} className="flex flex-col justify-end"><span className="min-h-5">{name === 'Prepared by' ? preparedBy : ''}</span><span className="border-t border-foreground pt-1">{name}</span></p>)}
  </div>
);
