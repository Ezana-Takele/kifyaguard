import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { CounterPage } from './pages/CounterPage';
import { OwnerPage } from './pages/OwnerPage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/counter" element={<CounterPage />} />
        <Route path="/owner" element={<OwnerPage />} />
        <Route path="*" element={<Navigate to="/counter" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
