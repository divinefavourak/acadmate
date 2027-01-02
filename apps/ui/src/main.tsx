import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-700.css';
import './style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Own } from './own/Own';
import { Staff } from './staff/Staff';
import { Student } from './student/Student';

const staff = location.pathname.startsWith('/staff');
const own = location.pathname === '/own';
document.title = own ? 'Acadmate' : staff ? 'Acadmate for schools' : 'Acadmate exam';
createRoot(document.getElementById('root')!).render(<StrictMode>{own ? <Own /> : staff ? <Staff /> : <Student />}</StrictMode>);
