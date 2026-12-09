import { useErro } from "../components/avisos";
import "./Agenda.css";
import { useEffect, useMemo, useState } from "react";
import { API_URL } from "../config";
import AtendimentoFinanceiro from "../components/AtendimentoFinanceiro"; // CUIDARE_AGENDA_FINANCEIRO_V1
import PainelAgendaInteligente, { dataLocal, limparTexto } from "../components/PainelAgendaInteligente"; // CUIDARE_AGENDA_INTELIGENTE_V2

const STATUS_LABELS = {
  agendado: "Agendado",
  confirmado: "Confirmado",
  em_atendimento: "Em atendimento",
  concluido: "Concluído",
  cancelado: "Cancelado",
  faltou: "Faltou",
};

function formatarData(data) {
  if (!data) return "";

  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

function obterToken() {
  return localStorage.getItem("cuidare_token");
}

function Agenda({
  dataInicial,
  onAbrirFinanceiro,
  onVoltar,
  onNovoAgendamento,
  onEditarAgendamento,
  onVisualizarAgendamento,
  onAbrirProntuario, // CUIDARE_AGENDA_PRONTUARIO_V1
}) {
  const hoje = dataLocal(); // Data local do navegador; evita virada antecipada em UTC.

  const [dataSelecionada, setDataSelecionada] = useState(() => dataInicial || hoje);
  const [agendamentos, setAgendamentos] = useState([]);
  const [pacientes, setPacientes] = useState([]);
  const [servicos, setServicos] = useState([]);
  const [usuarios, setUsuarios] = useState([]);

  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useErro();
  const [registrandoPresenca, setRegistrandoPresenca] = useState(null);
  const [resumoFinanceiro, setResumoFinanceiro] = useState(null);
  const [erroFinanceiro, setErroFinanceiro] = useErro();
  const [carregandoFinanceiro, setCarregandoFinanceiro] = useState(false);
  const [gerandoCobranca, setGerandoCobranca] = useState(null);

  async function atualizarResumoFinanceiro(data = dataSelecionada) {
    if (!onAbrirFinanceiro) return;
    setCarregandoFinanceiro(true);
    setErroFinanceiro("");
    try {
      const token = obterToken();
      if (!token) throw new Error("Acesso expirado. Entre novamente no Cuidare.");
      const resposta = await fetch(
        `${API_URL}/agenda-financeiro/resumo?data=${encodeURIComponent(data)}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      const corpo = await resposta.json();
      if (!resposta.ok) {
        throw new Error(
          typeof corpo.detail === "string" ? corpo.detail
          : "Não foi possível consultar as cobranças da Agenda."
        );
      }
      setResumoFinanceiro(corpo);
    } catch (error) {
      setResumoFinanceiro(null);
      setErroFinanceiro(error.message || "Falha ao consultar o Financeiro.");
    } finally {
      setCarregandoFinanceiro(false);
    }
  }

  async function gerarCobrancaAgenda(agendamento) {
    if (!onAbrirFinanceiro || gerandoCobranca !== null) return;
    const valor = resumoFinanceiro?.atendimentos?.[String(agendamento.id)]?.valor_proposto;
    if (!Number.isFinite(Number(valor)) || Number(valor) <= 0) return;
    const preco = Number(valor).toLocaleString("pt-BR", {
      style: "currency", currency: "BRL"
    });
    const confirmou = window.confirm(
      `Gerar cobrança de ${preco} para o atendimento #${agendamento.id}?\n\n` +
      "Confirme antes que não existe cobrança manual deste atendimento. " +
      "Esta ação registra somente a conta a receber, não o pagamento."
    );
    if (!confirmou) return;

    setGerandoCobranca(agendamento.id);
    setErroFinanceiro("");
    try {
      const resposta = await fetch(
        `${API_URL}/agenda-financeiro/agendamentos/${agendamento.id}/cobranca`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${obterToken()}` },
        }
      );
      const corpo = await resposta.json();
      if (!resposta.ok) {
        throw new Error(
          typeof corpo.detail === "string" ? corpo.detail : "Não foi possível gerar a cobrança."
        );
      }
      if (!corpo.conta?.id) throw new Error("A cobrança não retornou identificação.");
      onAbrirFinanceiro(corpo.conta.id, dataSelecionada);
    } catch (error) {
      setResumoFinanceiro(null);
      setErroFinanceiro(error.message || "Falha ao gerar cobrança.");
    } finally {
      setGerandoCobranca(null);
    }
  }

  useEffect(() => {
    if (onAbrirFinanceiro) atualizarResumoFinanceiro(dataSelecionada);
  }, [dataSelecionada]);
  const [buscaPaciente, setBuscaPaciente] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroModalidade, setFiltroModalidade] = useState("todos");

  async function carregarDados() {
    try {
      setCarregando(true);
      setErro("");

      const token = obterToken();

      if (!token) {
        throw new Error("Token de acesso não encontrado.");
      }

      const headers = {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      };

      const [
        agendamentosResponse,
        pacientesResponse,
        servicosResponse,
        usuariosResponse,
      ] = await Promise.all([
        fetch(`${API_URL}/agendamentos`, { headers }),
        fetch(`${API_URL}/pacientes`, { headers }),
        fetch(`${API_URL}/servicos`, { headers }),
        fetch(`${API_URL}/usuarios/profissionais`, { headers }),
      ]);

      if (
        !agendamentosResponse.ok ||
        !pacientesResponse.ok ||
        !servicosResponse.ok ||
        !usuariosResponse.ok
      ) {
        const respostas = [
          ["agendamentos", agendamentosResponse],
          ["pacientes", pacientesResponse],
          ["servicos", servicosResponse],
          ["usuarios", usuariosResponse],
        ];

        const respostaComErro = respostas.find(
          ([, response]) => !response.ok
        );

        if (respostaComErro) {
          const [nomeEndpoint, response] = respostaComErro;
          let detalhe = "";

          try {
            const dadosErro = await response.json();
            detalhe =
              typeof dadosErro?.detail === "string"
                ? ` ${dadosErro.detail}`
                : "";
          } catch {
            // Mantém a mensagem padrão caso a API não retorne JSON.
          }

          throw new Error(
            `Erro ao carregar ${nomeEndpoint}: HTTP ${response.status}.${detalhe}`
          );
        }

        throw new Error("Não foi possível carregar os dados da Agenda.");
      }

      const [
        agendamentosData,
        pacientesData,
        servicosData,
        usuariosData,
      ] = await Promise.all([
        agendamentosResponse.json(),
        pacientesResponse.json(),
        servicosResponse.json(),
        usuariosResponse.json(),
      ]);

      setAgendamentos(
        Array.isArray(agendamentosData) ? agendamentosData : []
      );
      setPacientes(Array.isArray(pacientesData) ? pacientesData : []);
      setServicos(Array.isArray(servicosData) ? servicosData : []);
      setUsuarios(Array.isArray(usuariosData) ? usuariosData : []);
    } catch (error) {
      console.error("Erro ao carregar Agenda:", error);

      setErro(
        error?.message ||
          "Não foi possível carregar a Agenda. Verifique se a API está funcionando."
      );
    } finally {
      setCarregando(false);
    }
  }

  async function registrarPresenca(agendamento) {
    if (agendamento.status === "concluido") {
      return;
    }

    if (["cancelado", "faltou"].includes(agendamento.status)) {
      return;
    }

    try {
      setRegistrandoPresenca(agendamento.id);
      setErro("");

      const token = obterToken();

      if (!token) {
        throw new Error("Token de acesso não encontrado.");
      }

      const response = await fetch(
        `${API_URL}/agendamentos/${agendamento.id}`,
        {
          method: "PUT",
          headers: {
            Accept: "application/json",
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            status: "concluido",
          }),
        }
      );

      let dados = null;

      try {
        dados = await response.json();
      } catch {
        // Mantém a mensagem padrão caso a API não retorne JSON.
      }

      if (!response.ok) {
        throw new Error(
          typeof dados?.detail === "string"
            ? dados.detail
            : "Não foi possível registrar a presença."
        );
      }

      setAgendamentos((anteriores) =>
        anteriores.map((item) =>
          item.id === agendamento.id
            ? { ...item, ...dados, status: "concluido" }
            : item
        )
      );
      if (onAbrirFinanceiro) await atualizarResumoFinanceiro(dataSelecionada);
    } catch (error) {
      console.error("Erro ao registrar presença:", error);
      setErro(
        error?.message || "Não foi possível registrar a presença."
      );
    } finally {
      setRegistrandoPresenca(null);
    }
  }

  useEffect(() => {
    carregarDados();
  }, []);

  const agendamentosDoDia = useMemo(() => {
    return agendamentos
      .filter(
        (agendamento) =>
          agendamento.data === dataSelecionada && agendamento.ativo
      )
      .sort((a, b) => a.hora_inicio.localeCompare(b.hora_inicio));
  }, [agendamentos, dataSelecionada]);

  const agendamentosVisiveis = useMemo(() => {
    const busca = limparTexto(buscaPaciente.trim());
    const nomes = new Map(pacientes.map((p) => [String(p.id), p.nome]));
    const modalidades = new Map(
      servicos.map((s) => [String(s.id), s.modalidade_pilates])
    );
    return agendamentosDoDia.filter((item) => {
      const nome = limparTexto(nomes.get(String(item.paciente_id)) || "");
      if (busca && !nome.includes(busca)) return false;
      // CUIDARE_AGENDA_ATALHOS_V3
      if (filtroStatus === "agendados_confirmados") {
        if (!["agendado", "confirmado"].includes(item.status)) return false;
      } else if (filtroStatus !== "todos" && item.status !== filtroStatus) {
        return false;
      }
      if (filtroModalidade !== "todos") {
        const atual = modalidades.get(String(item.servico_id));
        if (filtroModalidade === "outros") {
          if (atual === "grupo" || atual === "individual") return false;
        } else if (atual !== filtroModalidade) return false;
      }
      return true;
    });
  }, [agendamentosDoDia, pacientes, servicos, buscaPaciente, filtroStatus, filtroModalidade]);

  const filtrosAtivos =
    Boolean(buscaPaciente.trim()) ||
    filtroStatus !== "todos" ||
    filtroModalidade !== "todos";

  // CUIDARE_TURNO_GRADE_V1 — grade das 06h às 21h, incluindo eventuais horários extras.
  const faixasAgenda = useMemo(() => {
    // CUIDARE_AGENDA_FILTRO_FAIXAS_V4
    const todas = new Set(
      filtrosAtivos
        ? []
        : Array.from({ length: 16 }, (_, i) => String(i + 6).padStart(2, "0"))
    );
    const fonte = filtrosAtivos ? agendamentosVisiveis : agendamentosDoDia;
    fonte.forEach((item) => {
      const h = String(item.hora_inicio || "").slice(0, 2);
      if (/^\d{2}$/.test(h) && Number(h) < 24) todas.add(h);
    });
    return [...todas].sort((a, b) => Number(a) - Number(b));
  }, [agendamentosDoDia, agendamentosVisiveis, filtrosAtivos]);

  function buscarPaciente(id) {
    return pacientes.find((paciente) => paciente.id === id);
  }

  function buscarServico(id) {
    return servicos.find((servico) => servico.id === id);
  }

  function buscarProfissional(id) {
    return usuarios.find((usuario) => usuario.id === id);
  }

  return (
    <div className="agenda-page">
      <header className="agenda-header">
        <div>
          <span className="agenda-eyebrow">AGENDA</span>
          <h1>Agenda de atendimentos</h1>
          <p>
            Organize os horários, pacientes, serviços e profissionais da Cuidare.
          </p>
        </div>

        <div className="agenda-header-actions">
          {onVoltar && (
            <button
              type="button"
              className="agenda-secondary-button"
              onClick={onVoltar}
            >
              Voltar
            </button>
          )}

          <button
            type="button"
            className="agenda-primary-button"
            onClick={onNovoAgendamento}
          >
            + Novo agendamento
          </button>
        </div>
      </header>

      <section className="agenda-toolbar">
        <div className="agenda-date-control">
          <label htmlFor="agenda-data">Data</label>
          <input
            id="agenda-data"
            type="date"
            value={dataSelecionada}
            onChange={(event) => setDataSelecionada(event.target.value)}
          />
        </div>

        <div className="agenda-day-info">
          <strong>{formatarData(dataSelecionada)}</strong>
          <span>
            {agendamentosDoDia.length}{" "}
            {agendamentosDoDia.length === 1 ? "atendimento" : "atendimentos"}
          </span>
        </div>
      </section>

      <PainelAgendaInteligente
        dia={dataSelecionada}
        onDiaMudar={setDataSelecionada}
        agendamentos={agendamentosDoDia}
        servicos={servicos}
        profissionais={usuarios}
        busca={buscaPaciente}
        onBuscaMudar={setBuscaPaciente}
        status={filtroStatus}
        onStatusMudar={setFiltroStatus}
        modalidade={filtroModalidade}
        onModalidadeMudar={setFiltroModalidade}
        quantidadeExibida={agendamentosVisiveis.length}
        onAtualizar={() => {
          carregarDados();
          if (onAbrirFinanceiro) atualizarResumoFinanceiro(dataSelecionada);
        }}
        carregando={carregando}
      />

      {erro && <div className="agenda-error">{erro}</div>}
      {onAbrirFinanceiro && carregandoFinanceiro && (
        <p className="agenda-financeiro-estado">Atualizando situação financeira dos atendimentos...</p>
      )}
      {onAbrirFinanceiro && erroFinanceiro && (
        <div className="agenda-error" role="alert">
          Financeiro indisponível nesta consulta. {erroFinanceiro}
        </div>
      )}

      <section className="agenda-content">
        {carregando ? (
          <div className="agenda-empty">
            <div className="agenda-empty-icon">◷</div>
            <strong>Carregando agenda...</strong>
            <p>Aguarde enquanto buscamos os atendimentos.</p>
          </div>
        ) : filtrosAtivos && agendamentosVisiveis.length === 0 ? (
          <div className="agenda-empty" role="status">
            <strong>Nenhum atendimento nesta seleção.</strong>
            <p>Não há pacientes com esses filtros na data escolhida.</p>
            <button
              type="button"
              className="agenda-primary-button"
              onClick={() => {
                setFiltroStatus("todos");
                setBuscaPaciente("");
                setFiltroModalidade("todos");
              }}
            >
              Mostrar todos os atendimentos
            </button>
          </div>
        ) : (
          <div className="agenda-grade">
            {faixasAgenda.map((faixa) => {
              const agendamentosNaFaixa = agendamentosDoDia.filter(
                (a) => String(a.hora_inicio || "").slice(0, 2) === faixa
              );
              const itens = agendamentosVisiveis.filter(
                (a) => String(a.hora_inicio || "").slice(0, 2) === faixa
              );
              const ativos = agendamentosNaFaixa.filter(
                (a) => !["cancelado", "faltou"].includes(a.status)
              ).length;
              return (
                <section className="agenda-faixa" key={faixa}>
                  <div className="agenda-faixa-horario">
                    <strong>{faixa}:00</strong>
                    <span>{filtrosAtivos
                      ? (itens.length + (itens.length === 1 ? " resultado" : " resultados"))
                      : ativos > 0
                        ? (ativos + (ativos === 1 ? " atendimento" : " atendimentos"))
                        : "Sem atendimentos ativos"}</span>
                  </div>
                  <div className="agenda-faixa-conteudo">
                    {itens.length === 0 ? (
                      filtrosAtivos ? (
                        <div className="agenda-faixa-sem-resultado">
                          Nenhum atendimento corresponde aos filtros neste horário.
                        </div>
                      ) : (
                        <button type="button" className="agenda-faixa-livre"
                          onClick={onNovoAgendamento}>
                          + Consultar horário para agendar
                        </button>
                      )
                    ) : (
                      <div className="agenda-list">
                        {itens.map((agendamento) => {
              const paciente = buscarPaciente(agendamento.paciente_id);
              const servico = buscarServico(agendamento.servico_id);
              const profissional = buscarProfissional(agendamento.profissional_id);
              const podeRegistrarPresenca = ![
                "concluido",
                "cancelado",
                "faltou",
              ].includes(agendamento.status);

              return (
                <article className="agenda-card" key={agendamento.id}>
                  <div className="agenda-time">
                    <strong>
                      {agendamento.hora_inicio
                        ? agendamento.hora_inicio.slice(0, 5)
                        : "--:--"}
                    </strong>
                    <span>
                      até {agendamento.hora_fim
                        ? agendamento.hora_fim.slice(0, 5)
                        : "--:--"}
                    </span>
                  </div>

                  <div className="agenda-card-main">
                    <div className="agenda-card-top">
                      <h2>
                        {paciente?.nome || `Paciente #${agendamento.paciente_id}`}
                      </h2>
                      <span
                        className={`agenda-status agenda-status-${agendamento.status}`}
                      >
                        {STATUS_LABELS[agendamento.status] || agendamento.status}
                      </span>
                    </div>

                    <div className="agenda-details">
                      <span>
                        <strong>Serviço:</strong>{" "}
                        {servico?.nome || `Serviço #${agendamento.servico_id}`}
                      </span>
                      <span>
                        <strong>Profissional:</strong>{" "}
                        {profissional?.nome ||
                          `Usuário #${agendamento.profissional_id}`}
                      </span>
                      {agendamento.tipo_atendimento && (
                        <span>
                          <strong>Tipo:</strong>{" "}
                          {agendamento.tipo_atendimento === "cortesia"
                            ? "Cortesia"
                            : agendamento.tipo_atendimento === "plano"
                              ? "Plano"
                              : agendamento.tipo_atendimento === "avulsa"
                                ? "Avulsa"
                                : agendamento.tipo_atendimento === "experimental"
                                  ? "Experimental"
                                  : "Normal"}
                        </span>
                      )}
                    </div>

                    {agendamento.tipo_atendimento === "cortesia" &&
                      (agendamento.motivo_cortesia ||
                        agendamento.campanha_cortesia) && (
                        <p className="agenda-observacoes">
                          {agendamento.motivo_cortesia &&
                            `Motivo: ${agendamento.motivo_cortesia}`}
                          {agendamento.motivo_cortesia &&
                            agendamento.campanha_cortesia &&
                            " • "}
                          {agendamento.campanha_cortesia &&
                            `Campanha: ${agendamento.campanha_cortesia}`}
                        </p>
                      )}

                    {agendamento.observacoes && (
                      <p className="agenda-observacoes">
                        {agendamento.observacoes}
                      </p>
                    )}
                  </div>

                  {onAbrirFinanceiro &&
                      resumoFinanceiro?.data === dataSelecionada &&
                      resumoFinanceiro?.atendimentos?.[String(agendamento.id)] && (
                        <AtendimentoFinanceiro
                          agendamento={agendamento}
                          dados={resumoFinanceiro.atendimentos[String(agendamento.id)]}
                          carregando={carregandoFinanceiro}
                          gerando={gerandoCobranca === agendamento.id}
                          onGerar={() => gerarCobrancaAgenda(agendamento)}
                          onAbrirConta={(contaId) => onAbrirFinanceiro(contaId, dataSelecionada)}
                        />
                      )}
                  <div className="agenda-card-actions">
                    {podeRegistrarPresenca && (
                      <button
                        type="button"
                        onClick={() => registrarPresenca(agendamento)}
                        disabled={registrandoPresenca === agendamento.id}
                      >
                        {registrandoPresenca === agendamento.id
                          ? "Registrando..."
                          : "✓ Presença"}
                      </button>
                    )}

                    {agendamento.status === "concluido" && (
                      <span className="agenda-presenca-registrada">
                        ✓ Presente
                      </span>
                    )}

                    {onVisualizarAgendamento && (
                      <button
                        type="button"
                        onClick={() => onVisualizarAgendamento(agendamento.id)}
                      >
                        Visualizar
                      </button>
                    )}

                    {onEditarAgendamento && (
                      <button
                        type="button"
                        onClick={() => onEditarAgendamento(agendamento.id)}
                      >
                        Editar
                      </button>
                    )}

                    {onAbrirProntuario && agendamento.paciente_id && (
                      <button
                        type="button"
                        className="agenda-prontuario-atalho"
                        onClick={() => onAbrirProntuario(agendamento)}
                        title="Consultar prontuario do paciente deste agendamento"
                      >
                        Abrir prontuário
                      </button>
                    )}
                  </div>
                </article>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default Agenda;
