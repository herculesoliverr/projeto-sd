import { Link, Route, Routes } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { AppShell } from './components/AppShell';
import { Card, EmptyState } from './components/ui';
import { Home } from './pages/Home';
import { Request } from './pages/Request';
import { Track } from './pages/Track';
import { History } from './pages/History';
import { Federation } from './pages/Federation';

function NotFound() {
  return (
    <Card>
      <EmptyState
        icon={Compass}
        title="Página não encontrada"
        description={<Link to="/">Voltar ao início</Link>}
      />
    </Card>
  );
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Home />} />
        <Route path="solicitar" element={<Request />} />
        <Route path="acompanhar" element={<Track />} />
        <Route path="historico" element={<History />} />
        <Route path="federacao" element={<Federation />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
