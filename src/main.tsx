import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {loadRustCore} from './game/rustCore';

void loadRustCore();

createRoot(document.getElementById('root')!).render(<App />);
