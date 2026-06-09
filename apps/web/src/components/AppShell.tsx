import { Outlet } from 'react-router-dom';
import { AppHeader } from './AppHeader';
import './AppShell.css';

/** Casca da aplicação: header persistente (§5) + conteúdo roteado. */
export function AppShell() {
  return (
    <div className="app-shell">
      <AppHeader />
      <main className="app-main">
        <Outlet />
      </main>
    </div>
  );
}
