import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { installTauriBridge } from '../bridge/tauriBridge';
import './styles/global.scss';

installTauriBridge();

const container = document.getElementById('root');
if (!container) {
  throw new Error('Renderer bootstrap failed: #root element is missing from index.html');
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>
);
