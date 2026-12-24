import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Dashboard from './dashboard/Dashboard.jsx';
import Status from './status/Status.jsx';
import './index.css';

// Pages: the scroll story (/), the dashboard (/dashboard) and live system status (/status).
const path = window.location.pathname.replace(/\/+$/, '');
const Page = path === '/dashboard' ? Dashboard : path === '/status' ? Status : App;

createRoot(document.getElementById('root')).render(
  <React.StrictMode><Page /></React.StrictMode>
);
