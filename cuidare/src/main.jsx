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

// Cada abertura normal do sistema começa na tela de login.
// A página de recuperação não altera a sessão de outra aba.
if (!recuperando) {
  localStorage.removeItem('cuidare_token')
  localStorage.removeItem('cuidare_usuario')
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {recuperando ? <RecuperacaoSenha token={token} /> : <App />}
    <CentralAvisos />
  </StrictMode>,
)
