import { useState } from "react";
import { API_URL } from "./config";
import "./Login.css";

export default function RecuperacaoSenha({ token }) {
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [concluido, setConcluido] = useState(false);

  async function enviar(evento) {
    evento.preventDefault();
    const campos = new FormData(evento.currentTarget);
    const senha = campos.get("senha");
    if (token && senha !== campos.get("confirmacao")) {
      setMensagem("As senhas precisam ser iguais.");
      return;
    }
    setOcupado(true);
    setMensagem("");
    try {
      const rota = token ? "redefinir-senha" : "recuperar-senha";
      const resposta = await fetch(`${API_URL}/auth/${rota}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(token ? { token, senha } : { email: campos.get("email").trim() }),
      });
      const dados = await resposta.json();
      if (!resposta.ok) {
        setMensagem(typeof dados.detail === "string" ? dados.detail : "Confira os dados ou solicite um novo link.");
        return;
      }
      setConcluido(true);
      setMensagem(dados.mensagem);
    } catch {
      setMensagem("Não foi possível conectar ao Cuidare. Tente novamente.");
    } finally {
      setOcupado(false);
    }
  }

  return (
    <main className="login-page login-ref-v2" style={{ display: "grid", gridTemplateColumns: "1fr", placeItems: "center" }}>
      <section className="login-card recuperacao-card">
        <h1>{token ? "Escolha sua nova senha" : "Recuperar senha"}</h1>
        <p className="recuperacao-ajuda">{token ? "Crie uma senha exclusiva para sua conta." : "Informe o e-mail cadastrado. Abra o link recebido no computador da clínica."}</p>
        {!concluido && <form onSubmit={enviar}>
          {token ? <>
            <label className="login-field">Nova senha (mínimo de 8 caracteres)
              <input type="password" name="senha" autoComplete="new-password" minLength={8} required />
            </label>
            <label className="login-field">Confirme a nova senha
              <input type="password" name="confirmacao" autoComplete="new-password" required />
            </label>
          </> : <label className="login-field">E-mail cadastrado
            <input type="email" name="email" autoComplete="email" required />
          </label>}
          <button className="login-button" disabled={ocupado}>
            {ocupado ? "Aguarde..." : token ? "Salvar nova senha" : "Enviar link por e-mail"}
          </button>
        </form>}
        <p className="recuperacao-status" role="status">{mensagem}</p>
        <a href={window.location.pathname}>Voltar ao Cuidare</a>
      </section>
    </main>
  );
}
