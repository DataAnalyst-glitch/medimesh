import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import App, { readTheme } from './App.jsx';
import Gadget from './Gadget.jsx';
import './styles.css';

// One bundle serves two modules: the full page and the dashboard gadget. The Forge module type decides.
// The page has its own theme toggle. The gadget follows Jira's own light/dark setting: view.theme.enable() makes Jira
// set data-color-mode on <html>, and we mirror it into data-theme (the attribute our CSS variables use).
function useJiraTheme(enabled) {
  const [mode, setMode] = useState('light');
  useEffect(() => {
    if (!enabled) return undefined;
    const read = () => setMode(document.documentElement.getAttribute('data-color-mode') === 'dark' ? 'dark' : 'light');
    view.theme.enable().then(read).catch(() => {});
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-color-mode'] });
    read();
    return () => observer.disconnect();
  }, [enabled]);
  return mode;
}

function Root() {
  const [type, setType] = useState(null);
  useEffect(() => {
    view.getContext().then((c) => setType(c?.extension?.type || 'page')).catch(() => setType('page'));
  }, []);
  const gadget = type === 'jira:dashboardGadget';
  const jiraMode = useJiraTheme(gadget);
  const theme = gadget ? jiraMode : readTheme();
  // Written after Jira's own attribute handling so our CSS variables win.
  useEffect(() => { document.documentElement.setAttribute('data-theme', theme); });
  if (!type) return null;
  return gadget ? <Gadget theme={theme} /> : <App />;
}

createRoot(document.getElementById('root')).render(<Root />);
