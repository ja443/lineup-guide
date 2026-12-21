import { createRoot } from 'react-dom/client';
import { App } from './App';
import { setTvViewport } from './native';
import './styles.css';

setTvViewport();
createRoot(document.getElementById('root')!).render(<App />);
