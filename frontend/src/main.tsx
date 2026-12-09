import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import App from './App';
import { AuthProvider } from './lib/auth';
import { LangProvider } from './i18n';
import { ConfirmProvider } from './components/ui/overlay';
import { TooltipProvider } from './components/ui/core';
import './index.css';

if (localStorage.getItem('cb.theme') === 'dark') document.documentElement.classList.add('dark');

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (n, e: any) => n < 2 && !(e?.response?.status >= 400 && e?.response?.status < 500),
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider>
          <LangProvider>
            <TooltipProvider delayDuration={300}>
              <ConfirmProvider>
                <App />
              </ConfirmProvider>
            </TooltipProvider>
          </LangProvider>
          <Toaster position="top-right" richColors closeButton toastOptions={{ style: { fontFamily: 'var(--font-sans)' } }} />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
