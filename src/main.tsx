import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/app.css';
import './styles/pack5.css';
import './styles/pack6.css';
import './styles/pack7.css';
import './styles/pack8.css';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary sectionName="TupiniRocket">
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
