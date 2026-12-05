import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import '@fontsource-variable/inter'
import './styles/base.css'
import './styles/civic.css'
import './styles/interaction.css'
import './styles/accountUsability.css'
import App from './App'

const container = document.getElementById('root')
if (!container) throw new Error('Falta el contenedor de UrbanGo.')

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
)
