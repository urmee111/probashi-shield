import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';

// Keeps the guide and safety card usable without internet. Not in development, where it would serve old files.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const register = () => navigator.serviceWorker.register('/sw.js').catch(() => {});
  window.addEventListener('load', register);
  // A slow file from elsewhere can hold the load event back for a long time. Registering twice does no harm.
  setTimeout(register, 5000);
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
