import { useParams } from 'react-router';
import { CardLinks } from '@/components/CardLinks';
import { Page } from '@/components/Page';
import { useMe } from '@/hooks/useMe';
import { menuFor } from '@/lib/menu';
import { NotFound } from '@/pages/NotFound';

// The pages of one module in the sidebar, as cards.
export function Module() {
  const { data: me } = useMe();
  const { name } = useParams();
  const group = menuFor(me).find((item) => item.path === `/modules/${name}`);
  if (!group) return <NotFound />;
  return <Page title={group.title}><CardLinks links={group.pages} /></Page>;
}
