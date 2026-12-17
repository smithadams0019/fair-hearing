import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './theme.css';
import { getUiContext, type UiContext } from './bridge';
import { Casebook } from './screens/Casebook';
import { Glance } from './screens/Glance';
import { PortalPanel } from './screens/PortalPanel';
import { ProcedurePanel } from './screens/ProcedurePanel';
import { RuleBook } from './screens/RuleBook';
import { AutomationConfig } from './screens/AutomationConfig';

function App() {
  const [ctx, setCtx] = useState<UiContext | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    getUiContext().then(setCtx).catch((e) => setError(String(e)));
  }, []);
  if (error) return <p role="alert">{error}</p>;
  if (!ctx) return null;
  switch (ctx.moduleKey) {
    case 'fh-casebook':
      return <Casebook />;
    case 'fh-rulebook':
      return <RuleBook />;
    case 'fh-glance':
      return <Glance />;
    case 'fh-portal':
      return <PortalPanel />;
    case 'fh-check-step':
      return <AutomationConfig />;
    default:
      return <ProcedurePanel />;
  }
}

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
