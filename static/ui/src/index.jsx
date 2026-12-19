import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import App, { readTheme } from './App.jsx';
import Gadget from './Gadget.jsx';
import './styles.css';

// One bundle serves two modules: the full page and the dashboard gadget. The Forge module type decides.
function Root() {
  const [type, setType] = useState(null);
  useEffect(() => {
    view.getContext().then((c) => setType(c?.extension?.type || 'page')).catch(() => setType('page'));
  }, []);
  const theme = readTheme();
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); }, [theme]);
  if (!type) return null;
  return type === 'jira:dashboardGadget' ? <Gadget theme={theme} /> : <App />;
}

createRoot(document.getElementById('root')).render(<Root />);
