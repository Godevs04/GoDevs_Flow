import { SITE_URL } from '@godevsflow/shared/site';
import { useLocation } from 'react-router';

/** Tells search engines the one address of a public page, whichever way it was reached. React puts these into the head. */
export function Canonical() {
  const { pathname } = useLocation();
  const url = `${SITE_URL}${pathname.replace(/\/+$/, '') || '/'}`;
  return <><link rel="canonical" href={url} /><meta property="og:url" content={url} /></>;
}
