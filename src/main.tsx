import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './ui/styles.css'

// Ask Safari to keep the data from being evicted; the result does not matter.
void Promise.resolve(navigator.storage?.persist?.()).catch(() => {})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
