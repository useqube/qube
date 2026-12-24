// Renders one generator machine, large and still, for the profile picture.
import { createRoot } from 'react-dom/client';
import Machine from '../src/chat/Machine.jsx';
import '../src/index.css';

const q = new URLSearchParams(location.search);
const BG = { cream: '#f2e9d8', ink: '#171512', orange: '#e0521b' }[q.get('bg') || 'cream'];

const style = document.createElement('style');
style.textContent = `
  html, body { margin: 0; background: ${BG} !important; overflow: hidden; }
  #frame { width: 1000px; height: 1000px; display: grid; place-items: center; background: ${BG}; }
  .grain, .stage { display: none; }
  /* hold a clean three-quarter view instead of the idle sway */
  .m-body { animation: none !important; transform: rotateX(-22deg) rotateY(-34deg) !important; }
  .m-shadow { background: radial-gradient(closest-side, rgb(0 0 0 / ${q.get('bg') === 'ink' ? 0.55 : 0.25}), transparent) !important; }
`;
document.head.appendChild(style);

createRoot(document.getElementById('root')).render(
  <div id="frame">
    <div style={{ transform: 'translate(-2px, -14px)' }}>
      <Machine kind="qube" state="idle" scale={3.0} screen={{ label: 'QUBE' }} />
    </div>
  </div>
);
setTimeout(() => (window.__done = true), 1500);
