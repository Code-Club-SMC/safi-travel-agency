import { Link } from 'react-router';

// The disc of the logo with a flight route, low on the card so that they stay clear of the text. It is only decoration.
const ART = [
  { disc: [176, 122, 66], route: 'M16 152 C 60 112, 120 92, 204 96' },
  { disc: [104, 176, 74], route: 'M-4 124 C 50 104, 140 108, 204 142' },
  { disc: [206, 160, 100], route: 'M50 152 C 84 118, 140 100, 204 116' },
];

function Art({ index }) {
  const { disc: [x, y, radius], route } = ART[index % ART.length];
  return (
    <svg aria-hidden="true" viewBox="0 0 200 150" fill="none" className="absolute right-0 bottom-0 -z-10 h-[150px] w-[200px]">
      <circle cx={x} cy={y} r={radius} className="origin-center fill-secondary transition-transform duration-200 [transform-box:fill-box] group-hover:scale-110 group-focus-visible:scale-110" />
      <path d={route} strokeWidth="1.5" strokeDasharray="1 7" strokeLinecap="round" className="stroke-brand/50" />
    </svg>
  );
}

// `links` are { title, path, about }.
export function CardLinks({ links }) {
  return (
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
      {links.map(({ title, path, about }, index) => (
        <li key={path}>
          <Link to={path} viewTransition className="group relative isolate flex h-full min-h-32 flex-col gap-1 overflow-hidden rounded-lg border p-5 transition-colors duration-200 outline-none hover:border-primary focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-ring/50">
            <Art index={index} />
            <span className="font-semibold text-balance text-navy">{title}</span>
            <span className="max-w-[26ch] text-sm text-muted-foreground">{about}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
