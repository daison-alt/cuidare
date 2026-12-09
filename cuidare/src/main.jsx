import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import CentralAvisos from './components/CentralAvisos.jsx'

import RecuperacaoSenha from './RecuperacaoSenha.jsx'

const recuperando = new URLSearchParams(window.location.search).has('recuperar-senha')
const token = recuperando ? new URLSearchParams(window.location.hash.slice(1)).get('token') : null
if (recuperando && window.location.hash) {
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {recuperando ? <RecuperacaoSenha token={token} /> : <App />}
    <CentralAvisos />
  </StrictMode>,
)
