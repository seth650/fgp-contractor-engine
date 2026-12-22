import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import V1App from './v1/V1App.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <V1App />
  </StrictMode>,
)

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
