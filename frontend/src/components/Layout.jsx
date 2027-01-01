import { Home, Menu, Settings } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router';
import mark from '/favicon.png';
import { LoadError, Loading } from '@/components/Page';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { useMe } from '@/hooks/useMe';
import { menuFor } from '@/lib/menu';
import { cn } from '@/lib/utils';
import { Bell } from '@/pages/notifications/Notifications';

const linkStyle = (isCurrent) => cn(
  'flex items-center gap-3 border-l-4 px-4 py-2.5 text-sm transition-colors lg:py-1.5 duration-200 outline-none focus-visible:bg-navy-light',
  isCurrent ? 'border-signal-on-navy bg-navy-light font-semibold text-white' : 'border-transparent text-white/85 hover:bg-navy-light hover:text-white',
);

// Each module opens a page with its own pages as cards.
function Navigation({ me, onOpen }) {
  const { pathname } = useLocation();
  const isAt = (...paths) => paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  const branch = me.branches.find((item) => item._id === me.branch);
  const link = (path, isCurrent, Icon, text) => (
    <Link key={path} to={path} viewTransition onClick={onOpen} aria-current={isCurrent ? 'page' : undefined} className={linkStyle(isCurrent)}><Icon className="size-4 shrink-0" /><span className="min-w-0">{text}</span></Link>
  );
  return (
    <nav aria-label="Main" className="flex h-full flex-col">
      <Link to="/" onClick={onOpen} className="flex items-center gap-3 px-5 py-4 outline-none focus-visible:bg-navy-light">
        <img src={mark} alt="" className="size-10" />
        <span className="leading-tight font-semibold text-white">Safi Travel<br />& Tours</span>
      </Link>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2">
        {link('/', pathname === '/', Home, 'Home')}
        {menuFor(me).map(({ title, path, icon, pages }) => link(path, isAt(path, ...pages.map((page) => page.path)), icon, title))}
      </div>
      <div className="border-t border-white/15 py-2">
        {link('/settings', isAt('/settings', '/profile', '/change-password'), Settings, <>Settings<span className="block truncate font-normal text-white/70">{me.displayName}, {branch?.name ?? 'no branch'}</span></>)}
      </div>
    </nav>
  );
}

export function Layout() {
  const { data: me, error, refetch } = useMe();
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef(null);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [pathname]);

  if (error) return <div className="p-6"><LoadError error={error} retry={refetch} /></div>;
  if (me === undefined) return <div className="p-6"><Loading /></div>;
  if (me === null) return <Navigate to="/login" replace state={{ from: pathname }} />;

  return (
    <div className="flex h-dvh print:block print:h-auto">
      <aside className="no-print hidden w-64 shrink-0 bg-navy lg:block"><Navigation me={me} /></aside>
      {/* The right side of a wide page is kept free for the bell, so that it never covers anything. */}
      <main ref={mainRef} className="relative min-w-0 flex-1 overflow-y-auto px-4 py-6 lg:pr-16 lg:pl-8 print:overflow-visible print:p-0">
        <Dialog open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogTrigger aria-label="Open the menu" className="no-print absolute top-5 left-3 grid size-10 place-items-center rounded-md text-navy outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50 lg:hidden"><Menu /></DialogTrigger>
          <DialogContent showCloseButton={false} className="inset-y-0 left-0 h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 gap-0 rounded-none border-0 bg-navy p-0 data-[state=closed]:slide-out-to-left data-[state=closed]:zoom-out-100 data-[state=open]:slide-in-from-left data-[state=open]:zoom-in-100">
            <DialogTitle className="sr-only">Menu</DialogTitle>
            <DialogDescription className="sr-only">All modules you can open</DialogDescription>
            <Navigation me={me} onOpen={() => setMenuOpen(false)} />
          </DialogContent>
        </Dialog>
        <div className="no-print absolute top-5 right-3 z-20 lg:fixed lg:right-4"><Bell /></div>
        <Outlet />
      </main>
    </div>
  );
}
