import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import drivkoLogo from '../images/drivko_logo-nobg.png';
import './index.css';

// Set browser tab favicon dynamically to Drivko Logo
const link = document.querySelector("link[rel*='icon']") || document.createElement('link');
link.type = 'image/png';
link.rel = 'shortcut icon';
link.href = drivkoLogo;
document.getElementsByTagName('head')[0].appendChild(link);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
