/**
 * @file main.tsx
 * @description React application entry point.
 * Mounts the root App component into the #root DOM element created by index.html.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Root element #root not found in document');

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
