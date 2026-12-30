import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import './index.css';
import './ios.css';
import App from './App';
import { IosInstallBanner } from './components/IosInstallBanner';
import { IosVisitorTracker } from './components/IosVisitorTracker';

// Activate iOS Liquid Glass platform styling
document.documentElement.setAttribute('data-platform', 'ios');

registerSW({ immediate: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="ios-shell">
      <div className="bg-black safe-pt">
        <IosInstallBanner />
      </div>
      <App />
      <IosVisitorTracker />
    </div>
  </StrictMode>
);
