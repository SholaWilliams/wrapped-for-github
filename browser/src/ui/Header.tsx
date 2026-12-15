// Loopfolio B01: the shared header. The same on every page: mark and wordmark at the left, the public pages in the middle,
// one action at the right. On a phone the pages move into a menu dialog.
import { headerLinks } from '../shell/routes.ts';
import { Link, closeMenu, openMenu, useMenuOpen, usePathname } from '../shell/router.tsx';
import { Dialog } from './Dialog.tsx';
import { Icon } from './Icon.tsx';
import { Mark } from './Mark.tsx';

export function Header() {
  const path = usePathname();
  const menuOpen = useMenuOpen();
  const inApp = path === '/app' || path === '/app/';
  return (
    <header className="site-header">
      <Link href="/" className="wordmark" aria-label="loopfolio home"><Mark /><span>loopfolio</span></Link>
      <nav className="site-nav" aria-label="Main">
        {headerLinks.map(route => <Link key={route.path} href={route.path}>{route.label}</Link>)}
      </nav>
      <div className="header-end">
        {inApp ? <Link href="/" className="pill pill-quiet">Leave app</Link>
          : <Link href="/app" className="pill">Open app <Icon name="out" /></Link>}
        <button type="button" className="icon-button menu-button" aria-label="Menu" aria-haspopup="dialog" aria-expanded={menuOpen} onClick={openMenu}>
          <Icon name="menu" />
        </button>
      </div>
      <Dialog open={menuOpen} className="menu" labelledBy="menu-title" onClose={closeMenu}>
        <h2 id="menu-title" className="sr-only">Menu</h2>
        <nav aria-label="Menu">
          <Link href="/">Home</Link>
          {headerLinks.map(route => <Link key={route.path} href={route.path}>{route.label}</Link>)}
          <Link href={inApp ? '/' : '/app'}>{inApp ? 'Leave app' : 'Open app'}</Link>
        </nav>
        <button type="button" className="icon-button" aria-label="Close menu" onClick={closeMenu}><Icon name="close" /></button>
      </Dialog>
    </header>
  );
}
