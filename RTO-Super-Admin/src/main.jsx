import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { loadLanguage } from '@/i18n'

// The language dictionary loads BEFORE the app modules, so t() also works at module level (column
// lists, Zod messages, constants). See src/i18n/README.md.
loadLanguage()
  .then(() => import('./App.jsx'))
  .then(({ default: App }) => {
    createRoot(document.getElementById('root')).render(
      <StrictMode>
        <App />
      </StrictMode>,
    )
  })
