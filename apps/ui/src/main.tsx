import '@fontsource/outfit/latin-400.css';
import '@fontsource/outfit/latin-500.css';
import '@fontsource/outfit/latin-600.css';
import '@fontsource/outfit/latin-700.css';
import './style.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Staff } from './staff/Staff';
import { Student } from './student/Student';

const staff = location.pathname.startsWith('/staff');
document.title = staff ? 'Acadmate for schools' : 'Acadmate exam';
createRoot(document.getElementById('root')!).render(<StrictMode>{staff ? <Staff /> : <Student />}</StrictMode>);
