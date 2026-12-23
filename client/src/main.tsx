import '@fontsource-variable/figtree'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router'
import { Toaster } from 'sonner'
import { App } from './App.tsx'
import { persistOptions, queryClient } from './query.ts'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <BrowserRouter basename={new URL(document.baseURI).pathname}>
        <App />
      </BrowserRouter>
      <Toaster position="bottom-center" theme="system" />
    </PersistQueryClientProvider>
  </StrictMode>,
)
