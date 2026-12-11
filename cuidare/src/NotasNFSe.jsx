import NfsePreparacao from "./NfsePreparacao";
import { useMensagem, mensagemEhErro } from "./components/avisos";
import { useCallback, useEffect, useState } from "react";
import { API_URL } from "./config";
import { dataBrasilia } from "./dataHora";
import "./NotasNFSe.css";
const PORTAL = "https://www.nfse.gov.br/EmissorNacional/";

function moeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function dataBR(data) {
  return dataBrasilia(data);
}

function statusStyle(status) {
  if (status === "Emitida" || status === "Registrada no portal") {
    return {
      background: "#d1e7dd",
      color: "#0f5132",
    };
  }

  if (status === "Erro") {
    return {
      background: "#f8d7da",
      color: "#842029",
    };
  }

  return {
    background: "#fff3cd",
    color: "#664d03",
  };
}

export default function NotasNFSe({ onVoltar }) {
  const [selecionada, selecionar] = useState(null);
  const [salvando, setSalvando] = useState(false);
  const [erroRegistro, setErroRegistro] = useState("");
  const [notas, setNotas] = useState([]);
  const [carregando, setCarregando] = useState(true);
  const [mensagem, setMensagem] = useMensagem();

  const carregarNotas = useCallback(async () => {
    try {
      const response = await fetch(`${API_URL}/recibos`);

      if (!response.ok) {
        throw new Error("Não foi possível carregar as notas.");
      }

      const data = await response.json();
      setNotas(Array.isArray(data) ? data : []);
    } catch (error) {
      console.error(error);
      setMensagem("Erro ao carregar as notas.");
    } finally {
      setCarregando(false);
    }
  }, [setMensagem]);

  useEffect(() => {
    carregarNotas();
  }, [carregarNotas]);

  async function registrar(event) {
    event.preventDefault();
    const campos = new FormData(event.currentTarget);
    setSalvando(true);
    setErroRegistro("");
    try {
      const response = await fetch(`${API_URL}/recibos/${selecionada}/registro-portal`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          numero_nfse: campos.get("numero").trim(),
          chave_nfse: campos.get("chave").trim().toUpperCase(),
        }),
      });
      const dados = await response.json();
      if (!response.ok) throw new Error(typeof dados.detail === "string"
        ? dados.detail : "Confira o número e a chave da NFS-e.");
      setNotas(lista => lista.map(nota => nota.id === dados.id ? dados : nota));
      selecionar(null);
      setMensagem("NFS-e do Portal Nacional registrada no Cuidare.");
    } catch (error) {
      setErroRegistro(error.message || "Falha ao registrar. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }
  return (
    <div
      style={{
        padding: "28px",
        maxWidth: "1400px",
        margin: "0 auto",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: "22px",
        }}
      >
        <div>
          <h2 style={{ margin: 0 }}>Notas / NFS-e</h2>
          <p
            style={{
              margin: "6px 0 0",
              color: "#6c757d",
            }}
          >
            O preparo não é uma nota fiscal. Emita no Portal Nacional e registre aqui o número e a chave da nota emitida.
            {" "}<a href="https://www.nfse.gov.br/EmissorNacional/" target="_blank" rel="noopener noreferrer">Abrir Portal Nacional ↗</a>
          </p>
        </div>

        <button
          onClick={onVoltar}
          style={{
            padding: "10px 16px",
            border: "1px solid #ddd",
            background: "#fff",
            borderRadius: "8px",
            cursor: "pointer",
          }}
        >
          Voltar
        </button>
      </div>

      {mensagem && !mensagemEhErro(mensagem) && (
        <div
          style={{
            padding: "12px 14px",
            marginBottom: "18px",
            borderRadius: "8px",
            background: "#f1f3f5",
          }}
        >
          {mensagem}
        </div>
      )}

      <div
        style={{
          background: "#fff",
          border: "1px solid #e9ecef",
          borderRadius: "12px",
          overflow: "hidden",
        }}
      >
        <NfsePreparacao />
        {carregando ? (
          <div style={{ padding: "30px", textAlign: "center" }}>
            Carregando notas...
          </div>
        ) : notas.length === 0 ? (
          <div
            style={{
              padding: "50px",
              textAlign: "center",
              color: "#6c757d",
            }}
          >
            Nenhuma NFS-e cadastrada.
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                borderCollapse: "collapse",
                minWidth: "1000px",
              }}
            >
              <thead>
                <tr
                  style={{
                    background: "#f8f9fa",
                    textAlign: "left",
                  }}
                >
                  <th style={{ padding: "14px" }}>NFS-e</th>
                  <th style={{ padding: "14px" }}>Paciente</th>
                  <th style={{ padding: "14px" }}>Serviço</th>
                  <th style={{ padding: "14px" }}>Valor</th>
                  <th style={{ padding: "14px" }}>Preparo</th>
                  <th style={{ padding: "14px" }}>Status</th>
                  <th style={{ padding: "14px" }}>Ação</th>
                </tr>
              </thead>

              <tbody>
                {notas.map((nota) => (
                  <tr
                    key={nota.id}
                    style={{
                      borderTop: "1px solid #edf0f2",
                    }}
                  >
                    <td style={{ padding: "14px", fontWeight: 700 }}>
                      {nota.numero_nfse || `Preparo #${nota.id}`}
                    </td>

                    <td style={{ padding: "14px" }}>
                      <strong>{nota.paciente_nome}</strong>

                      <div
                        style={{
                          fontSize: "12px",
                          color: "#6c757d",
                        }}
                      >
                        CPF: {nota.paciente_cpf || 'Não informado'}
                      </div>
                    </td>

                    <td style={{ padding: "14px" }}>
                      {nota.servico_descricao}
                    </td>

                    <td style={{ padding: "14px", fontWeight: 700 }}>
                      {moeda(nota.valor)}
                    </td>

                    <td style={{ padding: "14px" }}>
                      {dataBR(nota.data_emissao)}
                    </td>

                    <td style={{ padding: "14px" }}>
                      <span
                        style={{
                          ...statusStyle(nota.status_nfse),
                          padding: "5px 9px",
                          borderRadius: "6px",
                          fontWeight: 600,
                        }}
                      >
                        {nota.status_nfse === "Pendente" ? "Aguardando emissão" : nota.status_nfse}
                      </span>
                    </td>

                    <td style={{ padding: "14px", minWidth: "200px" }}>
                      {nota.chave_nfse ? (
                        <span style={{ overflowWrap: "anywhere" }}>{nota.chave_nfse}</span>
                      ) : ["Pendente", "Erro", "Simulação antiga"].includes(nota.status_nfse) && (
                        selecionada === nota.id ? (
                          <form onSubmit={registrar} className="nfse-registro-form">
                            <p>Preencha apenas após emitir a nota no Portal Nacional.</p>
                            <label>Número da NFS-e
                              <input name="numero" inputMode="numeric" pattern="[0-9]{1,20}" required />
                            </label>
                            <label>Chave de acesso do portal
                              <input name="chave" pattern="[a-zA-Z0-9]{50}" minLength={50} maxLength={50}
                                title="Cole os 50 caracteres da chave de acesso." required />
                            </label>
                            {erroRegistro && <span role="alert">{erroRegistro}</span>}
                            <button className="nfse-acao nfse-acao-principal" disabled={salvando}>{salvando ? "Salvando…" : "Salvar registro"}</button>
                            <button className="nfse-acao" type="button" disabled={salvando} onClick={() => selecionar(null)}>Voltar</button>
                          </form>
                        ) : (
                          <div className="nfse-acoes">
                            <a className="nfse-acao nfse-acao-principal" href={PORTAL} target="_blank" rel="noopener noreferrer">Emitir no Portal Nacional ↗</a>
                            <button className="nfse-acao" type="button" disabled={salvando} onClick={() => { setErroRegistro(""); selecionar(nota.id); }}>Registrar NFS-e emitida</button>
                          </div>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
