import { useEffect, useMemo, useState } from "react";
import "./Financeiro.css";
import RecebimentoLotePilates from "../components/RecebimentoLotePilates"; // CUIDARE_RECEBIMENTO_LOTE_V1
import ConciliacaoFinanceira from "../components/ConciliacaoFinanceira";  // CUIDARE_CONCILIACAO_LEITURA_V1
import { API_URL } from "../config";
import AvisoSistema from "../components/AvisoSistema";
import { prepararSomAviso } from "../components/avisoAudio";
import VisualizadorRecibo from "../components/VisualizadorRecibo";


const STATUS_LABELS = {
  pendente: "Pendente",
  pago: "Pago",
  vencido: "Vencido",
  cancelado: "Cancelado",
};

const FORMAS_PAGAMENTO = {
  dinheiro: "Dinheiro",
  pix: "Pix",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  transferencia: "Transferência",
};

function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function formatarData(data) {
  if (!data) return "-";

  const [ano, mes, dia] = data.split("-");

  if (!ano || !mes || !dia) return data;

  return `${dia}/${mes}/${ano}`;
}

function calcularStatus(lancamento) {
  if (lancamento.status === "pago") {
    return "pago";
  }

  if (lancamento.status === "cancelado") {
    return "cancelado";
  }

  if (
    lancamento.vencimento &&
    new Date(`${lancamento.vencimento}T23:59:59`) < new Date()
  ) {
    return "vencido";
  }

  return "pendente";
}

function normalizarBuscaAluno(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("pt-BR");
}

// CUIDARE_VENCIMENTOS_DIARIOS_V1
function dataLocalFinanceiro() {
  const agora = new Date();
  const ano = agora.getFullYear();
  const mes = String(agora.getMonth() + 1).padStart(2, "0");
  const dia = String(agora.getDate()).padStart(2, "0");
  return [ano, mes, dia].join("-");
}

function saldoEmAberto(conta) {
  if (!conta || conta.ativo === false || ["cancelado", "pago"].includes(conta.status)) return 0;
  return Math.max(0, Math.round((Number(conta.valor || 0) - Number(conta.valor_pago || 0)) * 100) / 100);
}

function Financeiro({ onVoltar, onAbrirCaixa , atalhoDashboard }) { // CUIDARE_INTEGRIDADE_FINANCEIRA_V1
  const [aba, setAba] = useState(() => atalhoDashboard?.aba || "visao-geral");
  // CUIDARE_ATALHOS_DASHBOARD_V1
  const [contaEmFoco, setContaEmFoco] = useState(() => atalhoDashboard?.contaId ?? null);
  const [mostrarConciliacao, setMostrarConciliacao] = useState(false);

  const [contasReceber, setContasReceber] = useState([]);
  const [contasPagar, setContasPagar] = useState([]);

  const [resumoCuidareIA, setResumoCuidareIA] = useState(null);
  const [carregandoCuidareIA, setCarregandoCuidareIA] = useState(false);

  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");

  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [editandoId, setEditandoId] = useState(null);

  const [pagamentoModal, setPagamentoModal] = useState(null);
  const [reciboVisualizacao, setReciboVisualizacao] = useState(null);
  const [recebimentoMultiplo, setRecebimentoMultiplo] = useState(null);
  const [formaPagamentoSelecionada, setFormaPagamentoSelecionada] = useState("");
  const [valorPagamento, setValorPagamento] = useState("");

  const [pagamentosRecebimento, setPagamentosRecebimento] = useState([]);
  const [dataRecebimento, setDataRecebimento] = useState(
    new Date().toLocaleDateString("sv-SE")
  );
  const [observacoesRecebimento, setObservacoesRecebimento] = useState("");
  const [salvandoRecebimento, setSalvandoRecebimento] = useState(false);

  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroCategoria, setFiltroCategoria] = useState("");
  const [filtroVencimento, setFiltroVencimento] = useState(() => atalhoDashboard?.vencimento || "todos");
  const [dataVencimento, setDataVencimento] = useState(dataLocalFinanceiro);
  // CUIDARE_ALUNOS_FINANCEIRO_V1
  const [pacientesFinanceiro, setPacientesFinanceiro] = useState([]);
  const [erroNomesFinanceiro, setErroNomesFinanceiro] = useState(false);
  const [visaoCobrancas, setVisaoCobrancas] = useState(
    () => atalhoDashboard?.pacienteId != null ? "alunos" : atalhoDashboard?.aba === "receber" ? "todas" : "alunos"
  );
  const [alunoSelecionadoId, setAlunoSelecionadoId] = useState(() => atalhoDashboard?.pacienteId != null ? String(atalhoDashboard.pacienteId) : null);
  const [buscaAluno, setBuscaAluno] = useState("");

  const formularioInicial = {
    fornecedor: "",
    descricao: "",
    categoria: "",
    valor: "",
    vencimento: "",
    status: "pendente",
    forma_pagamento: "",
    data_pagamento: "",
    valor_pago: "",
    observacoes: "",
  };

  const [formulario, setFormulario] = useState(formularioInicial);

  async function carregarResumoCuidareIA() {
    try {
      setCarregandoCuidareIA(true);

      const token = localStorage.getItem("cuidare_token");

      if (!token) {
        setResumoCuidareIA(null);
        return;
      }

      const resposta = await fetch(
        `${API_URL}/cuidare-ia/financeiro/resumo`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        }
      );

      if (!resposta.ok) {
        setResumoCuidareIA(null);
        return;
      }

      const dados = await resposta.json();

      setResumoCuidareIA(dados);
    } catch (error) {
      console.error(
        "Erro ao carregar resumo da Cuidare IA:",
        error
      );

      setResumoCuidareIA(null);
    } finally {
      setCarregandoCuidareIA(false);
    }
  }

  async function carregarContas() {
    try {
      setCarregando(true);
      setErro("");

      const [receberResposta, pagarResposta, pacientesResposta] = await Promise.all([
        fetch(`${API_URL}/contas-receber`),
        fetch(`${API_URL}/contas-pagar`),
        fetch(`${API_URL}/pacientes?incluir_inativos=true`).catch(() => null),
      ]);

      if (!receberResposta.ok || !pagarResposta.ok) {
        throw new Error("Não foi possível carregar os lançamentos.");
      }

      const receber = await receberResposta.json();
      const pagar = await pagarResposta.json();

      setContasReceber(Array.isArray(receber) ? receber : []);
      setContasPagar(Array.isArray(pagar) ? pagar : []);
      if (pacientesResposta?.ok) {
        const pacientes = await pacientesResposta.json();
        setPacientesFinanceiro(Array.isArray(pacientes) ? pacientes : []);
        setErroNomesFinanceiro(false);
      } else {
        // A ausência de permissão para ver pacientes não bloqueia as cobranças.
        setErroNomesFinanceiro(true);
      }
    } catch (error) {
      console.error(error);
      setErro("Não foi possível conectar ao módulo financeiro.");
    } finally {
      setCarregando(false);
    }
  }

  useEffect(() => {
    carregarContas();
    carregarResumoCuidareIA();
  }, []);

  function alterarCampo(event) {
    const { name, value } = event.target;

    setFormulario((atual) => ({
      ...atual,
      [name]: value,
    }));
  }

  function limparFormulario() {
    setFormulario(formularioInicial);
    setEditandoId(null);
  }

  function abrirNovoLancamento() {
    if (aba === "visao-geral") {
      setAba("receber");
    }

    limparFormulario();
    setErro("");
    setSucesso("");
    setMostrarFormulario(true);
  }

  function trocarAba(novaAba) {
    setAba(novaAba);
    setContaEmFoco(null);
    setFiltroStatus("todos");
    setFiltroCategoria("");
    setFiltroVencimento("todos");
    setVisaoCobrancas("alunos");
    setAlunoSelecionadoId(null);
    setBuscaAluno("");
    setMostrarFormulario(false);
    limparFormulario();
    setErro("");
    setSucesso("");
  }

  function editarLancamento(conta) {
    setEditandoId(conta.id);

    setFormulario({
      fornecedor: conta.fornecedor || "",
      descricao: conta.descricao || "",
      categoria: conta.categoria || "",
      valor: conta.valor || "",
      vencimento: conta.vencimento || "",
      status: conta.status || "pendente",
      forma_pagamento: conta.forma_pagamento || "",
      data_pagamento: conta.data_pagamento || "",
      valor_pago: conta.valor_pago || "",
      observacoes: conta.observacoes || "",
    });

    setErro("");
    setSucesso("");
    setMostrarFormulario(true);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  async function salvarConta(event) {
    event.preventDefault();
    prepararSomAviso();

    if (
      !formulario.descricao.trim() ||
      !formulario.valor ||
      !formulario.vencimento
    ) {
      setErro("Preencha a descrição, o valor e o vencimento.");
      return;
    }

    if (aba === "pagar" && !formulario.fornecedor.trim()) {
      setErro("Informe o fornecedor da conta a pagar.");
      return;
    }

    if (
      formulario.status === "pago" &&
      (!formulario.data_pagamento || !formulario.valor_pago)
    ) {
      setErro(
        "Para um lançamento pago, informe a data e o valor do pagamento."
      );
      return;
    }

    try {
      setErro("");
      setSucesso("");

      const ehReceber = aba === "receber";

      const endpointBase = ehReceber
        ? `${API_URL}/contas-receber`
        : `${API_URL}/contas-pagar`;

      const corpo = ehReceber
        ? {
            descricao: formulario.descricao.trim(),
            categoria: formulario.categoria.trim() || null,
            valor: Number(formulario.valor),
            vencimento: formulario.vencimento,
            status: formulario.status,
            forma_pagamento: formulario.forma_pagamento || null,
            data_pagamento: formulario.data_pagamento || null,
            valor_pago: formulario.valor_pago
              ? Number(formulario.valor_pago)
              : null,
            observacoes: formulario.observacoes.trim() || null,
          }
        : {
            fornecedor: formulario.fornecedor.trim(),
            descricao: formulario.descricao.trim(),
            categoria: formulario.categoria.trim() || null,
            valor: Number(formulario.valor),
            vencimento: formulario.vencimento,
            status: formulario.status,
            forma_pagamento: formulario.forma_pagamento || null,
            data_pagamento: formulario.data_pagamento || null,
            valor_pago: formulario.valor_pago
              ? Number(formulario.valor_pago)
              : null,
            observacoes: formulario.observacoes.trim() || null,
          };

      const resposta = await fetch(
        editandoId
          ? `${endpointBase}/${editandoId}`
          : endpointBase,
        {
          method: editandoId ? "PUT" : "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(corpo),
        }
      );

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail ||
            "Não foi possível salvar o lançamento."
        );
      }

      if (ehReceber) {
        setContasReceber((atuais) => {
          if (editandoId) {
            return atuais.map((item) =>
              item.id === editandoId ? dados : item
            );
          }

          return [...atuais, dados];
        });
      } else {
        setContasPagar((atuais) => {
          if (editandoId) {
            return atuais.map((item) =>
              item.id === editandoId ? dados : item
            );
          }

          return [...atuais, dados];
        });
      }

      limparFormulario();
      setMostrarFormulario(false);

      setSucesso(
        editandoId
          ? "Lançamento atualizado com sucesso."
          : "Lançamento cadastrado com sucesso."
      );

      setTimeout(() => {
        setSucesso("");
      }, 3500);
    } catch (error) {
      console.error(error);
      setErro(error.message || "Erro ao salvar lançamento.");
    }
  }

  function registrarPagamento(conta) {
    setErro("");
    setSucesso("");

    setPagamentoModal(conta);

    if (aba === "receber") {
      const total = Number(conta.valor || 0);
      const recebido = Number(conta.valor_pago || 0);
      const pendente = Math.max(0, total - recebido);

      setPagamentosRecebimento([
        {
          forma_pagamento: "",
          valor: pendente > 0 ? pendente.toFixed(2) : "",
        },
      ]);

      setDataRecebimento(
        new Date().toLocaleDateString("sv-SE")
      );

      setObservacoesRecebimento("");

      setFormaPagamentoSelecionada("");
      setValorPagamento("");
      return;
    }

    // Fluxo antigo de CONTAS A PAGAR preservado.
    setFormaPagamentoSelecionada(
      conta.forma_pagamento || ""
    );

    setValorPagamento(
      conta.valor_pago != null
        ? String(conta.valor_pago)
        : String(conta.valor || "")
    );
  }

  function adicionarFormaRecebimento() {
    setPagamentosRecebimento((atuais) => [
      ...atuais,
      {
        forma_pagamento: "",
        valor: "",
      },
    ]);
  }

  function removerFormaRecebimento(index) {
    setPagamentosRecebimento((atuais) =>
      atuais.filter((_, indice) => indice !== index)
    );
  }

  function atualizarFormaRecebimento(
    index,
    campo,
    valor
  ) {
    setPagamentosRecebimento((atuais) =>
      atuais.map((item, indice) =>
        indice === index
          ? {
              ...item,
              [campo]: valor,
            }
          : item
      )
    );
  }

  async function confirmarRecebimento() {
    if (!pagamentoModal) {
      return;
    }

    const conta = pagamentoModal;

    const totalConta = Number(conta.valor || 0);
    const jaRecebido = Number(conta.valor_pago || 0);
    const pendente = Math.max(
      0,
      totalConta - jaRecebido
    );

    if (pendente <= 0) {
      setErro(
        "Esta conta já está totalmente recebida."
      );
      return;
    }

    if (!dataRecebimento) {
      setErro(
        "Informe a data do recebimento."
      );
      return;
    }

    if (!pagamentosRecebimento.length) {
      setErro(
        "Adicione pelo menos uma forma de pagamento."
      );
      return;
    }

    const formas = pagamentosRecebimento.map(
      (item) => item.forma_pagamento.trim()
    );

    const formaInvalida = formas.some(
      (forma) => !FORMAS_PAGAMENTO[forma]
    );

    if (formaInvalida) {
      setErro(
        "Selecione uma forma de pagamento para cada linha."
      );
      return;
    }

    const formasDuplicadas =
      new Set(formas).size !== formas.length;

    if (formasDuplicadas) {
      setErro(
        "Não é permitido repetir a mesma forma de pagamento neste recebimento."
      );
      return;
    }

    const pagamentos = pagamentosRecebimento.map(
      (item) => ({
        forma_pagamento:
          item.forma_pagamento.trim(),
        valor: Number(
          String(item.valor).replace(",", ".")
        ),
      })
    );

    const valorInvalido = pagamentos.some(
      (item) =>
        !Number.isFinite(item.valor) ||
        item.valor <= 0
    );

    if (valorInvalido) {
      setErro(
        "Informe um valor válido em cada forma de pagamento."
      );
      return;
    }

    const totalRecebimento =
      pagamentos.reduce(
        (total, item) =>
          total + item.valor,
        0
      );

    const diferenca =
      Math.round(
        (totalRecebimento - pendente) *
          100
      ) / 100;

    if (diferenca > 0) {
      setErro(
        `O recebimento não pode ultrapassar o valor pendente de ${formatarMoeda(
          pendente
        )}.`
      );
      return;
    }

    if (totalRecebimento <= 0) {
      setErro(
        "O valor do recebimento deve ser maior que zero."
      );
      return;
    }

    const confirmar = window.confirm(
      `Confirmar recebimento?\\n\\n` +
      `${conta.descricao}\\n` +
      `Pendente atual: ${formatarMoeda(pendente)}\\n` +
      `Recebimento: ${formatarMoeda(totalRecebimento)}\\n` +
      `Restante: ${formatarMoeda(
        Math.max(
          0,
          pendente - totalRecebimento
        )
      )}`
    );

    if (!confirmar) {
      return;
    }

    try {
      setErro("");
      setSucesso("");
      setSalvandoRecebimento(true);

      const resposta = await fetch(
        `${API_URL}/contas-receber/${conta.id}/recebimentos`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            data_recebimento:
              dataRecebimento,
            pagamentos,
            observacoes:
              observacoesRecebimento.trim() ||
              null,
          }),
        }
      );

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail ||
            "Não foi possível registrar o recebimento."
        );
      }

      // ------------------------------------------------------
      // NFS-e - CRIAR A PARTIR DO RECEBIMENTO
      // ------------------------------------------------------

      try {
        const respostaNFSe = await fetch(
          `${API_URL}/recibos/recebimento/${dados.id}`,
          {
            method: "POST",
          }
        );

        if (!respostaNFSe.ok) {
          const erroNFSe = await respostaNFSe.text();
          console.error("Erro ao criar NFS-e:", erroNFSe);
        } else {
          console.log(
            `🟢 NFS-e preparada para o recebimento #${dados.numero_recibo}`
          );
        }
      } catch (erroNFSe) {
        console.error(
          "Erro de comunicação ao preparar NFS-e:",
          erroNFSe
        );
      }

      // ------------------------------------------------------
      // Abre o recibo dentro do Cuidare para visualizar e imprimir.
      // ------------------------------------------------------

      if (!dados.id) {
        throw new Error(
          "Recebimento salvo, mas o identificador do recibo não foi retornado."
        );
      }

      setReciboVisualizacao({
        id: dados.id,
        numero: dados.numero_recibo || String(dados.id).padStart(6, "0"),
      });

      // Recarrega a conta para obter o saldo/status
      // atualizados pelo backend.
      const respostaContas = await fetch(
        `${API_URL}/contas-receber`
      );

      if (!respostaContas.ok) {
        throw new Error(
          "Recebimento salvo, mas não foi possível atualizar a lista de contas."
        );
      }

      const contasAtualizadas =
        await respostaContas.json();

      setContasReceber(
        Array.isArray(contasAtualizadas)
          ? contasAtualizadas
          : []
      );

      setPagamentoModal(null);
      setFormaPagamentoSelecionada("");
      setValorPagamento("");
      setPagamentosRecebimento([]);
      setObservacoesRecebimento("");

      setSucesso(
        `Recebimento registrado com sucesso. Recibo #${dados.numero_recibo}.`
      );

      setTimeout(() => {
        setSucesso("");
      }, 5000);
    } catch (error) {
      console.error(error);

      setErro(
        error.message ||
          "Erro ao registrar recebimento."
      );
    } finally {
      setSalvandoRecebimento(false);
    }
  }

  async function confirmarPagamento() {
    if (!pagamentoModal) {
      return;
    }

    // NOVO FLUXO:
    // Contas a Receber utiliza a estrutura de
    // recebimentos parciais/múltiplos.
    if (aba === "receber") {
      await confirmarRecebimento();
      return;
    }

    // FLUXO ORIGINAL DE CONTAS A PAGAR.
    // Não alterar esta lógica.
    const tipo = "pagamento";

    const formaLimpa =
      formaPagamentoSelecionada.trim();

    if (!FORMAS_PAGAMENTO[formaLimpa]) {
      setErro(
        "Selecione a forma de pagamento."
      );
      return;
    }

    const valorPago = Number(
      String(valorPagamento).replace(",", ".")
    );

    if (
      !Number.isFinite(valorPago) ||
      valorPago <= 0
    ) {
      setErro("Informe um valor válido.");
      return;
    }

    const conta = pagamentoModal;

    const confirmar = window.confirm(
      `Confirmar ${tipo}?\\n\\n` +
      `${conta.descricao}\\n` +
      `Valor: ${formatarMoeda(valorPago)}\\n` +
      `Forma: ${FORMAS_PAGAMENTO[formaLimpa]}`
    );

    if (!confirmar) {
      return;
    }

    const dataAtual = new Date()
      .toISOString()
      .slice(0, 10);

    try {
      setErro("");
      setSucesso("");

      const endpoint =
        `${API_URL}/contas-pagar/${conta.id}`;

      const corpo = {
        fornecedor: conta.fornecedor || "",
        descricao: conta.descricao,
        categoria: conta.categoria || null,
        valor: Number(conta.valor),
        vencimento: conta.vencimento,
        status: "pago",
        forma_pagamento: formaLimpa,
        data_pagamento: dataAtual,
        valor_pago: valorPago,
        observacoes: conta.observacoes || null,
      };

      const resposta = await fetch(endpoint, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(corpo),
      });

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail ||
            "Não foi possível registrar o pagamento."
        );
      }

      setContasPagar((atuais) =>
        atuais.map((item) =>
          item.id === conta.id
            ? dados
            : item
        )
      );

      setPagamentoModal(null);
      setFormaPagamentoSelecionada("");
      setValorPagamento("");

      setSucesso(
        "Pagamento registrado com sucesso."
      );

      setTimeout(() => {
        setSucesso("");
      }, 3500);
    } catch (error) {
      console.error(error);

      setErro(
        error.message ||
          "Erro ao registrar pagamento."
      );
    }
  }

  async function excluirLancamento(conta) {
    const tipo =
      aba === "receber"
        ? "conta a receber"
        : "conta a pagar";

    const confirmar = window.confirm(
      `Deseja realmente desativar esta ${tipo}?\n\n${conta.descricao}`
    );

    if (!confirmar) {
      return;
    }

    try {
      setErro("");
      setSucesso("");

      const endpoint =
        aba === "receber"
          ? `${API_URL}/contas-receber/${conta.id}`
          : `${API_URL}/contas-pagar/${conta.id}`;

      const resposta = await fetch(endpoint, {
        method: "DELETE",
      });

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail ||
            "Não foi possível desativar o lançamento."
        );
      }

      if (aba === "receber") {
        setContasReceber((atuais) =>
          atuais.filter((item) => item.id !== conta.id)
        );
      } else {
        setContasPagar((atuais) =>
          atuais.filter((item) => item.id !== conta.id)
        );
      }

      setSucesso("Lançamento desativado com sucesso.");

      setTimeout(() => {
        setSucesso("");
      }, 3500);
    } catch (error) {
      console.error(error);
      setErro(
        error.message ||
          "Erro ao desativar lançamento."
      );
    }
  }

  const listaAtual =
    aba === "receber"
      ? contasReceber
      : contasPagar;

  const nomesAlunos = useMemo(
    () => new Map(
      pacientesFinanceiro.map((p) => [
        String(p.id),
        p.nome || "Paciente #" + p.id,
      ])
    ),
    [pacientesFinanceiro]
  );

  function nomeAlunoPorId(id) {
    if (id == null) return "Sem paciente vinculado";
    return nomesAlunos.get(String(id)) || "Paciente #" + id;
  }

  const categorias = useMemo(() => {
    const valores = listaAtual
      .map((conta) => conta.categoria)
      .filter(Boolean);

    return [...new Set(valores)].sort((a, b) =>
      a.localeCompare(b, "pt-BR")
    );
  }, [listaAtual]);

  const listaFiltrada = useMemo(() => {
    return listaAtual.filter((conta) => {
      const status = calcularStatus(conta);

      const passouStatus =
        filtroStatus === "todos" ||
        (filtroStatus === "em_aberto" ? saldoEmAberto(conta) > 0 : status === filtroStatus);

      const passouCategoria =
        !filtroCategoria ||
        conta.categoria === filtroCategoria;

      const passouAluno =
        aba !== "receber" ||
        visaoCobrancas !== "alunos" ||
        alunoSelecionadoId === null ||
        String(conta.paciente_id ?? "sem-aluno") === alunoSelecionadoId;

      const hoje = dataLocalFinanceiro();
      const passouVencimento =
        filtroVencimento === "todos" ||
        (filtroVencimento === "hoje" && conta.vencimento === hoje) ||
        (filtroVencimento === "data" &&
          Boolean(dataVencimento) &&
          conta.vencimento === dataVencimento) ||
        (filtroVencimento === "atrasados" &&
          Boolean(conta.vencimento) &&
          conta.vencimento < hoje &&
          status !== "pago" &&
          status !== "cancelado");

      return passouStatus && passouCategoria && passouAluno && passouVencimento;
    });
  }, [
    listaAtual,
    filtroStatus,
    filtroCategoria,
    filtroVencimento,
    dataVencimento,
    aba,
    visaoCobrancas,
    alunoSelecionadoId,
  ]);

  const gruposAlunos = useMemo(() => {
    const grupos = new Map();
    if (aba !== "receber") return [];

    for (const conta of listaFiltrada) {
      const id = String(conta.paciente_id ?? "sem-aluno");
      if (!grupos.has(id)) {
        grupos.set(id, {
          id,
          nome: conta.paciente_id == null
            ? "Sem paciente vinculado"
            : nomesAlunos.get(id) || "Paciente #" + id,
          quantidade: 0,
          pendentes: 0,
          valorPendente: 0,
        });
      }

      const grupo = grupos.get(id);
      grupo.quantidade += 1;
      const status = calcularStatus(conta);
      const saldo = Math.max(
        0,
        Number(conta.valor || 0) - Number(conta.valor_pago || 0)
      );

      if (status !== "pago" && status !== "cancelado" && saldo > 0) {
        grupo.pendentes += 1;
        grupo.valorPendente += saldo;
      }
    }

    return [...grupos.values()].sort((a, b) =>
      a.nome.localeCompare(b.nome, "pt-BR", { sensitivity: "base" })
    );
  }, [listaFiltrada, nomesAlunos, aba]);

  const resumoReceber = useMemo(() => {
    let pendente = 0;
    let recebido = 0;
    let vencido = 0;
    let cancelado = 0;

    contasReceber.forEach((conta) => {
      const valor = Number(conta.valor || 0);
      const status = calcularStatus(conta);

      if (status === "pago") {
        recebido += Number(
          conta.valor_pago ||
            conta.valor ||
            0
        );
      }

      if (status === "pendente") {
        pendente += valor;
      }

      if (status === "vencido") {
        vencido += valor;
      }

      if (status === "cancelado") {
        cancelado += valor;
      }
    });

    return {
      pendente,
      recebido,
      vencido,
      cancelado,
    };
  }, [contasReceber]);

  const resumoPagar = useMemo(() => {
    let pendente = 0;
    let pago = 0;
    let vencido = 0;
    let cancelado = 0;

    contasPagar.forEach((conta) => {
      const valor = Number(conta.valor || 0);
      const status = calcularStatus(conta);

      if (status === "pago") {
        pago += Number(
          conta.valor_pago ||
            conta.valor ||
            0
        );
      }

      if (status === "pendente") {
        pendente += valor;
      }

      if (status === "vencido") {
        vencido += valor;
      }

      if (status === "cancelado") {
        cancelado += valor;
      }
    });

    return {
      pendente,
      pago,
      vencido,
      cancelado,
    };
  }, [contasPagar]);

  const saldoPrevisto =
    resumoReceber.pendente -
    resumoPagar.pendente;

  const saldoRealizado =
    resumoReceber.recebido -
    resumoPagar.pago;

  const totalVencido =
    resumoReceber.vencido +
    resumoPagar.vencido;

  const totalCancelado =
    resumoReceber.cancelado +
    resumoPagar.cancelado;

  function renderResumoAba() {
    if (aba === "receber") {
      return (
        <>
          <div className="financeiro-resumo-card">
            <span>A RECEBER</span>

            <strong>
              {formatarMoeda(
                resumoReceber.pendente
              )}
            </strong>

            <small>
              Contas pendentes
            </small>
          </div>

          <div className="financeiro-resumo-card">
            <span>RECEBIDO</span>

            <strong>
              {formatarMoeda(
                resumoReceber.recebido
              )}
            </strong>

            <small>
              Contas pagas
            </small>
          </div>

          <div className="financeiro-resumo-card">
            <span>VENCIDO</span>

            <strong>
              {formatarMoeda(
                resumoReceber.vencido
              )}
            </strong>

            <small>
              Valores em atraso
            </small>
          </div>

          <div className="financeiro-resumo-card">
            <span>CANCELADO</span>

            <strong>
              {formatarMoeda(
                resumoReceber.cancelado
              )}
            </strong>

            <small>
              Lançamentos cancelados
            </small>
          </div>
        </>
      );
    }

    return (
      <>
        <div className="financeiro-resumo-card">
          <span>A PAGAR</span>

          <strong>
            {formatarMoeda(
              resumoPagar.pendente
            )}
          </strong>

          <small>
            Contas pendentes
          </small>
        </div>

        <div className="financeiro-resumo-card">
          <span>PAGO</span>

          <strong>
            {formatarMoeda(
              resumoPagar.pago
            )}
          </strong>

          <small>
            Contas pagas
          </small>
        </div>

        <div className="financeiro-resumo-card">
          <span>VENCIDO</span>

          <strong>
            {formatarMoeda(
              resumoPagar.vencido
            )}
          </strong>

          <small>
            Valores em atraso
          </small>
        </div>

        <div className="financeiro-resumo-card">
          <span>CANCELADO</span>

          <strong>
            {formatarMoeda(
              resumoPagar.cancelado
            )}
          </strong>

          <small>
            Lançamentos cancelados
          </small>
        </div>
      </>
    );
  }

  function renderVisaoGeral() {
    const pendencias = [
      ...contasReceber.filter((c) => saldoEmAberto(c) > 0).map((conta) => ({ conta, tipo: "receber" })),
      ...contasPagar.filter((c) => saldoEmAberto(c) > 0).map((conta) => ({ conta, tipo: "pagar" })),
    ].sort((a, b) => (a.conta.vencimento || "9999").localeCompare(b.conta.vencimento || "9999"));

    function abrirPendencias(tipo, contaId = null) {
      trocarAba(tipo);
      setFiltroStatus("em_aberto");
      if (tipo === "receber") setVisaoCobrancas("todas");
      setContaEmFoco(contaId);
    }

    return (
      <>
        {atalhoDashboard?.pendencias && (
          <section className="financeiro-overview-section financeiro-pendencias-dashboard">
            <div className="financeiro-section-title">
              <div>
                <span>CONSULTA DO DASHBOARD</span>
                <h2>Contas em aberto</h2>
              </div>
            </div>
            <div className="financeiro-pendencias-atalhos">
              <button type="button" className="financeiro-secondary-button" onClick={() => abrirPendencias("receber")}>
                Cobranças em aberto
              </button>
              <button type="button" className="financeiro-secondary-button" onClick={() => abrirPendencias("pagar")}>
                Despesas em aberto
              </button>
            </div>
            {carregando ? <p>Carregando pendências...</p> : pendencias.length === 0 ? (
              <p>Nenhuma conta em aberto.</p>
            ) : (
              <div className="financeiro-pendencias-lista">
                {pendencias.map(({ conta, tipo }) => (
                  <button type="button" className="financeiro-pendencia-item" key={tipo + "-" + conta.id}
                    onClick={() => abrirPendencias(tipo, conta.id)}>
                    <span>{tipo === "receber" ? "Receber" : "Pagar"} · {calcularStatus(conta) === "vencido" ? "Vencida" : "Pendente"}</span>
                    <strong>{conta.descricao || "Lançamento #" + conta.id}</strong>
                    <small>{formatarData(conta.vencimento)}</small>
                    <b>{formatarMoeda(saldoEmAberto(conta))}</b>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        <section className="financeiro-overview-grid">

          <div className="financeiro-overview-card">
            <span>RECEITAS RECEBIDAS</span>

            <strong>
              {formatarMoeda(
                resumoReceber.recebido
              )}
            </strong>

            <small>
              Valores efetivamente recebidos
            </small>
          </div>

          <div className="financeiro-overview-card">
            <span>DESPESAS PAGAS</span>

            <strong>
              {formatarMoeda(
                resumoPagar.pago
              )}
            </strong>

            <small>
              Valores efetivamente pagos
            </small>
          </div>

          <div className="financeiro-overview-card destaque">
            <span>SALDO REALIZADO</span>

            <strong>
              {formatarMoeda(
                saldoRealizado
              )}
            </strong>

            <small>
              Recebimentos menos pagamentos
            </small>
          </div>

          <div className="financeiro-overview-card">
            <span>SALDO PREVISTO</span>

            <strong>
              {formatarMoeda(
                saldoPrevisto
              )}
            </strong>

            <small>
              Valores pendentes a receber menos a pagar
            </small>
          </div>

        </section>

        <section className="financeiro-ia-card">

          <div className="financeiro-ia-header">

            <div>
              <span className="financeiro-ia-label">
                CUIDARE IA
              </span>

              <h2>
                Controle de consumo da Inteligência Artificial
              </h2>

              <p>
                Acompanhe o consumo mensal, o limite financeiro
                e a situação da integração da Cuidare IA.
              </p>
            </div>

            <div
              className={`financeiro-ia-status ${
                !resumoCuidareIA
                  ? "indisponivel"
                  : !resumoCuidareIA.ativa
                  ? "desativada"
                  : resumoCuidareIA.percentual_utilizado >= 100
                  ? "bloqueada"
                  : resumoCuidareIA.percentual_utilizado >= 80
                  ? "alerta"
                  : "ativa"
              }`}
            >
              {!resumoCuidareIA
                ? "INDISPONÍVEL"
                : !resumoCuidareIA.ativa
                ? "DESATIVADA"
                : resumoCuidareIA.percentual_utilizado >= 100
                ? "LIMITE ATINGIDO"
                : resumoCuidareIA.percentual_utilizado >= 80
                ? "ATENÇÃO"
                : "ATIVA"}
            </div>

          </div>

          {carregandoCuidareIA ? (

            <div className="financeiro-ia-carregando">
              Carregando informações da Cuidare IA...
            </div>

          ) : resumoCuidareIA ? (

            <>

              <div className="financeiro-ia-grid">

                <div className="financeiro-ia-item">
                  <span>CONSUMO DO MÊS</span>

                  <strong>
                    {formatarMoeda(
                      resumoCuidareIA.consumo_mes
                    )}
                  </strong>

                  <small>
                    Consumo registrado no mês atual
                  </small>
                </div>

                <div className="financeiro-ia-item">
                  <span>LIMITE MENSAL</span>

                  <strong>
                    {formatarMoeda(
                      resumoCuidareIA.limite_mensal
                    )}
                  </strong>

                  <small>
                    Limite configurado para a Cuidare IA
                  </small>
                </div>

                <div className="financeiro-ia-item">
                  <span>UTILIZAÇÃO</span>

                  <strong>
                    {Number(
                      resumoCuidareIA.percentual_utilizado || 0
                    ).toLocaleString("pt-BR", {
                      maximumFractionDigits: 1,
                    })}
                    %
                  </strong>

                  <small>
                    Alerta em 80% e bloqueio em 100%
                  </small>
                </div>

                <div className="financeiro-ia-item">
                  <span>MODO</span>

                  <strong>
                    {resumoCuidareIA.modo === "teste"
                      ? "Teste"
                      : "Real"}
                  </strong>

                  <small>
                    {resumoCuidareIA.modo === "teste"
                      ? "Nenhum custo financeiro é gerado"
                      : "Consumo real da Cuidare IA"}
                  </small>
                </div>

              </div>

              <div className="financeiro-ia-barra">

                <div
                  className="financeiro-ia-barra-preenchimento"
                  style={{
                    width: `${Math.min(
                      Number(
                        resumoCuidareIA.percentual_utilizado || 0
                      ),
                      100
                    )}%`,
                  }}
                />

              </div>

              <div className="financeiro-ia-rodape">

                <div>
                  <strong>Financeiro</strong>

                  <span>
                    {resumoCuidareIA.despesa_financeira_gerada
                      ? `Conta a pagar #${resumoCuidareIA.conta_pagar_id}`
                      : resumoCuidareIA.modo === "teste"
                      ? "Modo Teste: nenhuma despesa gerada"
                      : "Nenhuma despesa gerada neste mês"}
                  </span>
                </div>

                <small>
                  {resumoCuidareIA.observacao}
                </small>

              </div>

            </>

          ) : (

            <div className="financeiro-ia-vazio">
              Não foi possível carregar o resumo da Cuidare IA.
            </div>

          )}

        </section>

        <section className="financeiro-overview-section">

          <div className="financeiro-section-title">
            <div>
              <span>
                RESUMO FINANCEIRO
              </span>

              <h2>
                Situação atual
              </h2>
            </div>
          </div>

          <div className="financeiro-overview-lines">

            <div>
              <span>
                Contas a receber pendentes
              </span>

              <strong>
                {formatarMoeda(
                  resumoReceber.pendente
                )}
              </strong>
            </div>

            <div>
              <span>
                Contas a pagar pendentes
              </span>

              <strong>
                {formatarMoeda(
                  resumoPagar.pendente
                )}
              </strong>
            </div>

            <div>
              <span>
                Total vencido
              </span>

              <strong>
                {formatarMoeda(
                  totalVencido
                )}
              </strong>
            </div>

            <div>
              <span>
                Total cancelado
              </span>

              <strong>
                {formatarMoeda(
                  totalCancelado
                )}
              </strong>
            </div>

          </div>

        </section>

        <section className="financeiro-acoes-card">

          <div>
            <span>
              ATALHOS
            </span>

            <h2>
              Gestão financeira
            </h2>

            <p>
              Acesse rapidamente os lançamentos
              financeiros da clínica.
            </p>
          </div>

          <div className="financeiro-acoes">

            <button
              type="button"
              className="financeiro-secondary-button"
              onClick={() =>
                trocarAba("receber")
              }
            >
              Ver contas a receber
            </button>

            <button
              type="button"
              className="financeiro-primary-button"
              onClick={() => {
                trocarAba("pagar");
                setTimeout(() => {
                  setMostrarFormulario(true);
                }, 0);
              }}
            >
              Nova conta a pagar
            </button>

          </div>

        </section>
      </>
    );
  }

  function renderLista() {
    const listaDetalhada = contaEmFoco == null
      ? listaFiltrada
      : listaFiltrada.filter((conta) => String(conta.id) === String(contaEmFoco));
    const gruposVisiveis = gruposAlunos.filter((grupo) =>
      normalizarBuscaAluno(grupo.nome).includes(normalizarBuscaAluno(buscaAluno))
    );

    return (
      <section className="financeiro-lista">

        <div className="financeiro-section-title">

          <div>
            <span>
              {aba === "receber"
                ? "CONTAS A RECEBER"
                : "CONTAS A PAGAR"}
            </span>

            <h2>
              Lançamentos
            </h2>
          </div>

          <span>
            {listaDetalhada.length}{" "}
            {listaDetalhada.length === 1
              ? "lançamento"
              : "lançamentos"}
          </span>

        </div>

        <div className="financeiro-vencimento-bar">
          <div className="financeiro-vencimento-titulo">
            <strong>
              {aba === "receber" ? "Cobranças por vencimento" : "Despesas por vencimento"}
            </strong>
            <span>Encontre rapidamente o que vence em cada dia.</span>
          </div>

          <div className="financeiro-vencimento-opcoes">
            <button
              type="button"
              className={filtroVencimento === "todos" ? "ativo" : ""}
              aria-pressed={filtroVencimento === "todos"}
              onClick={() => setFiltroVencimento("todos")}
            >
              Todas as datas
            </button>
            <button
              type="button"
              className={filtroVencimento === "hoje" ? "ativo" : ""}
              aria-pressed={filtroVencimento === "hoje"}
              onClick={() => {
                setFiltroVencimento("hoje");
                if (aba === "receber") setVisaoCobrancas("todas");
              }}
            >
              Vencem hoje
            </button>
            <button
              type="button"
              className={filtroVencimento === "atrasados" ? "ativo" : ""}
              aria-pressed={filtroVencimento === "atrasados"}
              onClick={() => {
                setFiltroVencimento("atrasados");
                if (aba === "receber") setVisaoCobrancas("todas");
              }}
            >
              Em atraso
            </button>
            <label className="financeiro-vencimento-data">
              Escolher data
              <input
                type="date"
                value={dataVencimento}
                onChange={(event) => {
                  setDataVencimento(event.target.value);
                  setFiltroVencimento(event.target.value ? "data" : "todos");
                  if (event.target.value && aba === "receber") setVisaoCobrancas("todas");
                }}
                onClick={() => {
                  if (dataVencimento) {
                    setFiltroVencimento("data");
                    if (aba === "receber") setVisaoCobrancas("todas");
                  }
                }}
              />
            </label>
          </div>

          {filtroVencimento !== "todos" && (
            <div className="financeiro-vencimento-resumo" aria-live="polite">
              <span>{listaDetalhada.length} lançamento(s) no filtro</span>
              <strong>
                Saldo em aberto: {formatarMoeda(
                  listaFiltrada.reduce((total, conta) => {
                    const status = calcularStatus(conta);
                    if (status === "pago" || status === "cancelado") return total;
                    return total + Math.max(
                      0,
                      Number(conta.valor || 0) - Number(conta.valor_pago || 0)
                    );
                  }, 0)
                )}
              </strong>
            </div>
          )}
        </div>

        {contaEmFoco != null && (
          <div className="financeiro-foco-lancamento">
            <strong>Visualizando lançamento #{contaEmFoco}</strong>
            <button type="button" onClick={() => setContaEmFoco(null)}>
              ← Ver todos deste período
            </button>
          </div>
        )}

        <div className="financeiro-filtros">

          <label>
            Status

            <select
              value={filtroStatus}
              onChange={(event) =>
                setFiltroStatus(
                  event.target.value
                )
              }
            >
              <option value="todos">
                Todos
              </option>

              <option value="em_aberto">Em aberto (inclui vencidas)</option>
              <option value="pendente">
                Pendentes
              </option>

              <option value="pago">
                Pagos
              </option>

              <option value="vencido">
                Vencidos
              </option>

              <option value="cancelado">
                Cancelados
              </option>
            </select>
          </label>

          <label>
            Categoria

            <select
              value={filtroCategoria}
              onChange={(event) =>
                setFiltroCategoria(
                  event.target.value
                )
              }
            >
              <option value="">
                Todas
              </option>

              {categorias.map(
                (categoria) => (
                  <option
                    key={categoria}
                    value={categoria}
                  >
                    {categoria}
                  </option>
                )
              )}
            </select>
          </label>

          <button
            type="button"
            className="financeiro-limpar-filtros"
            onClick={() => {
              setFiltroStatus("todos");
              setFiltroCategoria("");
              setFiltroVencimento("todos");
            }}
          >
            Limpar filtros
          </button>

        </div>

        {aba === "receber" && (
          <div className="financeiro-por-aluno-controles">
          {/* CUIDARE_CORRECAO_JSX_LOTE_V1 */}
          {aba === "receber" && visaoCobrancas === "alunos" &&
            alunoSelecionadoId !== null && alunoSelecionadoId !== "sem-aluno" &&
            contasReceber.filter((conta) =>
              String(conta.paciente_id) === String(alunoSelecionadoId) &&
              conta.categoria === "Pilates" &&
              /Parcela\s+\d+\/\d+/i.test(conta.descricao || "") &&
              conta.ativo !== false &&
              !["pago", "cancelado"].includes(conta.status) &&
              Number(conta.valor || 0) - Number(conta.valor_pago || 0) > 0
            ).length >= 2 && (
              <div className="financeiro-lote-acesso">
                <button type="button" onClick={() =>
                  setRecebimentoMultiplo({
                    pacienteId: Number(alunoSelecionadoId),
                    nome: nomeAlunoPorId(alunoSelecionadoId),
                  })
                }>
                  Receber várias parcelas
                </button>
                <small>Selecione parcelas e registre um único pagamento.</small>
              </div>
            )}

            <div className="financeiro-modos-cobranca">
              <button type="button"
                className={visaoCobrancas === "alunos" ? "selecionado" : ""}
                aria-pressed={visaoCobrancas === "alunos"}
                onClick={() => { setVisaoCobrancas("alunos"); setAlunoSelecionadoId(null); }}>
                Por aluno
              </button>
              <button type="button"
                className={visaoCobrancas === "todas" ? "selecionado" : ""}
                aria-pressed={visaoCobrancas === "todas"}
                onClick={() => { setVisaoCobrancas("todas"); setAlunoSelecionadoId(null); }}>
                Todas as cobranças
              </button>
            </div>

            {visaoCobrancas === "alunos" && alunoSelecionadoId === null && (
              <label className="financeiro-busca-aluno">
                Buscar aluno
                <input type="search"
                  value={buscaAluno}
                  placeholder="Digite o nome do aluno..."
                  onChange={(event) => setBuscaAluno(event.target.value)}
                />
              </label>
            )}

            {visaoCobrancas === "alunos" && alunoSelecionadoId !== null && (
              <div className="financeiro-aluno-selecionado">
                <button type="button" onClick={() => setAlunoSelecionadoId(null)}>
                  ← Voltar aos alunos
                </button>
                <strong>
                  {alunoSelecionadoId === "sem-aluno"
                    ? "Sem paciente vinculado"
                    : nomeAlunoPorId(alunoSelecionadoId)}
                </strong>
              </div>
            )}

            {erroNomesFinanceiro && (
              <p className="financeiro-aviso-alunos">
                Não foi possível consultar os nomes dos pacientes.
                As cobranças continuam disponíveis pelo número do cadastro.
              </p>
            )}
          </div>
        )}

        {carregando ? (
          <div className="financeiro-empty">
            <div className="financeiro-empty-icon">
              ...
            </div>

            <strong>
              Carregando lançamentos
            </strong>

            <p>
              Aguarde enquanto buscamos os dados financeiros.
            </p>
          </div>
        ) : aba === "receber" &&
          visaoCobrancas === "alunos" &&
          alunoSelecionadoId === null ? (
          gruposVisiveis.length === 0 ? (
            <div className="financeiro-empty">
              <strong>Nenhum aluno encontrado</strong>
              <p>Procure outro nome ou ajuste os filtros.</p>
            </div>
          ) : (
            <div className="financeiro-alunos-grid">
              {gruposVisiveis.map((grupo) => (
                <button key={grupo.id} type="button"
                  className="financeiro-aluno-card"
                  onClick={() => setAlunoSelecionadoId(grupo.id)}>
                  <div className="financeiro-aluno-card-topo">
                    <strong>{grupo.nome}</strong>
                    <span aria-hidden="true">→</span>
                  </div>
                  <span className="financeiro-aluno-detalhe">
                    {grupo.quantidade} {grupo.quantidade === 1 ? "cobrança" : "cobranças"}
                    {" · "}
                    {grupo.pendentes} pendente(s)
                  </span>
                  <span className="financeiro-aluno-pendente">
                    <small>Total em aberto</small>
                    <strong>{formatarMoeda(grupo.valorPendente)}</strong>
                  </span>
                </button>
              ))}
            </div>
          )
        ) : listaDetalhada.length === 0 ? (
          <div className="financeiro-empty">
            <div className="financeiro-empty-icon">
              $
            </div>

            <strong>
              Nenhum lançamento encontrado
            </strong>

            <p>
              Ajuste os filtros ou cadastre
              um novo lançamento.
            </p>
          </div>
        ) : (
          <div className="financeiro-table-wrapper">

            <table className="financeiro-table">

              <thead>
                <tr>

                  {aba === "pagar" && (
                    <th>
                      Fornecedor
                    </th>
                  )}

                  <th>
                    Descrição
                  </th>

                  <th>
                    Categoria
                  </th>

                  <th>
                    Vencimento
                  </th>

                  <th>
                    Valor
                  </th>

                  <th>
                    Pagamento
                  </th>

                  <th>
                    Status
                  </th>

                  <th>
                    Ações
                  </th>

                </tr>
              </thead>

              <tbody>

                {listaDetalhada.map(
                  (conta) => {
                    const status =
                      calcularStatus(
                        conta
                      );

                    const protegido =
                      (aba === "receber" && (
                        conta.status === "pago" ||
                        Number(conta.valor_pago || 0) > 0 ||
                        (
                          conta.categoria === "Pilates" &&
                          /Matrícula\s*#\d+/i.test(conta.descricao || "")
                        )
                      )) ||
                      (aba === "pagar" && (
                        conta.status === "pago" ||
                        Number(conta.valor_pago || 0) > 0
                      ));

                    return (
                      <tr key={conta.id}>

                        {aba === "pagar" && (
                          <td>
                            <strong>
                              {conta.fornecedor ||
                                "-"}
                            </strong>
                          </td>
                        )}

                        <td>
                          {aba === "receber" && (
                            <strong className="financeiro-nome-aluno-linha">
                              {nomeAlunoPorId(conta.paciente_id)}
                            </strong>
                          )}
                          <strong>{conta.descricao}</strong>
                          {conta.observacoes && conta.categoria !== "Pilates" && (
                            <small>{conta.observacoes}</small>
                          )}
                        </td>

                        <td>
                          {conta.categoria ||
                            "-"}
                        </td>

                        <td>
                          {formatarData(
                            conta.vencimento
                          )}
                        </td>

                        <td>
                          <strong>
                            {formatarMoeda(
                              conta.valor
                            )}
                          </strong>

                          {conta.valor_pago && (
                            <small>
                              Pago:{" "}
                              {formatarMoeda(
                                conta.valor_pago
                              )}
                            </small>
                          )}
                        </td>

                        <td>
                          {conta.forma_pagamento ? (
                            <>
                              <strong>
                                {FORMAS_PAGAMENTO[
                                  conta.forma_pagamento
                                ] ||
                                  conta.forma_pagamento}
                              </strong>

                              {conta.data_pagamento && (
                                <small>
                                  {formatarData(
                                    conta.data_pagamento
                                  )}
                                </small>
                              )}
                            </>
                          ) : (
                            "-"
                          )}
                        </td>

                        <td>
                          <span
                            className={`financeiro-status financeiro-status-${status}`}
                          >
                            {STATUS_LABELS[
                              status
                            ] || status}
                          </span>
                        </td>

                        <td>
                          <div className="financeiro-acoes-tabela">

                            {!protegido && (
                              <button
                                type="button"
                                className="financeiro-acao-editar"
                                onClick={() => editarLancamento(conta)}
                              >
                                Editar
                              </button>
                            )}

                            {status !== "pago" &&
                              status !== "cancelado" && (
                                <button
                                  type="button"
                                  className="financeiro-acao-pagamento"
                                  onClick={() =>
                                    registrarPagamento(conta)
                                  }
                                >
                                  {aba === "receber"
                                    ? "Receber"
                                    : "Pagar"}
                                </button>
                              )}

                            {!protegido && (
                              <button
                                type="button"
                                className="financeiro-acao-excluir"
                                onClick={() => excluirLancamento(conta)}
                              >
                                Excluir
                              </button>
                            )}

                          </div>
                        </td>

                      </tr>
                    );
                  }
                )}

              </tbody>

            </table>

          </div>
        )}

      </section>
    );
  }

  return (
    <div className="financeiro-page">

      <header className="financeiro-header">

        <div>
          <span className="financeiro-kicker">
            FINANCEIRO
          </span>

          <h1>
            Gestão Financeira
          </h1>

          <p>
            Controle de receitas, despesas e
            acompanhe a movimentação financeira
            da clínica.
          </p>
        </div>

        <div className="financeiro-header-actions">

          <button
            type="button"
            className="financeiro-secondary-button"
            onClick={onVoltar}
          >
            Voltar
          </button>

          <button
            type="button"
            className="financeiro-secondary-button"
            onClick={onAbrirCaixa}
          >
            Ir ao Caixa →
          </button>

          <button
            type="button"
            className="financeiro-secondary-button"
            onClick={() => setMostrarConciliacao((atual) => !atual)}
          >
            {mostrarConciliacao ? "Fechar conferência" : "Conferir Recibos e Caixa"}
          </button>

          <button
            type="button"
            className="financeiro-refresh-button"
            onClick={carregarContas}
          >
            Atualizar
          </button>

          <button
            type="button"
            className="financeiro-primary-button"
            onClick={abrirNovoLancamento}
          >
            + Lançamento manual
          </button>

        </div>

      </header>

      {erro && (
        <AvisoSistema
          titulo="Operação não permitida"
          mensagem={erro}
          instrucao="Confira as informações antes de continuar. Para corrigir pagamentos já registrados no Caixa, utilize a rotina apropriada de estorno ou correção."
          botao="Entendi"
          aoFechar={() => setErro("")}
        />
      )}

      {sucesso && (
        <div className="financeiro-alert financeiro-alert-sucesso">
          {sucesso}
        </div>
      )}

      {mostrarConciliacao && (
        <ConciliacaoFinanceira onFechar={() => setMostrarConciliacao(false)} />
      )}

      <section className="financeiro-saldo-card">

        <div>
          <span>
            SALDO PREVISTO
          </span>

          <strong>
            {formatarMoeda(
              saldoPrevisto
            )}
          </strong>

          <small>
            A receber menos contas a pagar pendentes
          </small>
        </div>

        <div className="financeiro-saldo-detalhes">

          <div>
            <span>
              Receitas pendentes
            </span>

            <strong>
              {formatarMoeda(
                resumoReceber.pendente
              )}
            </strong>
          </div>

          <div>
            <span>
              Despesas pendentes
            </span>

            <strong>
              {formatarMoeda(
                resumoPagar.pendente
              )}
            </strong>
          </div>

        </div>

      </section>

      <div className="financeiro-tabs">

        <button
          type="button"
          className={
            aba === "visao-geral"
              ? "financeiro-tab ativo"
              : "financeiro-tab"
          }
          onClick={() =>
            trocarAba("visao-geral")
          }
        >
          <span>
            Visão Geral
          </span>

          <small>
            Resumo financeiro
          </small>
        </button>

        <button
          type="button"
          className={
            aba === "receber"
              ? "financeiro-tab ativo"
              : "financeiro-tab"
          }
          onClick={() =>
            trocarAba("receber")
          }
        >
          <span>
            Cobranças
          </span>

          <small>
            {contasReceber.length}{" "}
            {contasReceber.length === 1
              ? "lançamento"
              : "lançamentos"}
          </small>
        </button>

        <button
          type="button"
          className={
            aba === "pagar"
              ? "financeiro-tab ativo"
              : "financeiro-tab"
          }
          onClick={() =>
            trocarAba("pagar")
          }
        >
          <span>
            Despesas
          </span>

          <small>
            {contasPagar.length}{" "}
            {contasPagar.length === 1
              ? "lançamento"
              : "lançamentos"}
          </small>
        </button>

      </div>

      {aba === "visao-geral" ? (
        renderVisaoGeral()
      ) : (
        <>
          <section className="financeiro-resumo">
            {renderResumoAba()}
          </section>

          {mostrarFormulario && (
            <section className="financeiro-form-card">

              <div className="financeiro-section-title">

                <div>
                  <span>
                    {editandoId
                      ? "EDITAR LANÇAMENTO"
                      : "NOVO LANÇAMENTO"}
                  </span>

                  <h2>
                    {aba === "receber"
                      ? "Conta a receber"
                      : "Conta a pagar"}
                  </h2>
                </div>

              </div>

              <form onSubmit={salvarConta}>

                <div className="financeiro-form-grid">

                  {aba === "pagar" && (
                    <label>
                      Fornecedor

                      <input
                        name="fornecedor"
                        value={
                          formulario.fornecedor
                        }
                        onChange={
                          alterarCampo
                        }
                        placeholder="Ex.: Empresa de materiais"
                      />
                    </label>
                  )}

                  <label>
                    Descrição

                    <input
                      name="descricao"
                      value={
                        formulario.descricao
                      }
                      onChange={
                        alterarCampo
                      }
                      placeholder={
                        aba === "receber"
                          ? "Ex.: Mensalidade Pilates"
                          : "Ex.: Compra de materiais"
                      }
                    />
                  </label>

                  <label>
                    Categoria

                    <input
                      name="categoria"
                      value={
                        formulario.categoria
                      }
                      onChange={
                        alterarCampo
                      }
                      placeholder="Ex.: Pilates"
                    />
                  </label>

                  <label>
                    Valor

                    <input
                      name="valor"
                      type="number"
                      step="0.01"
                      min="0"
                      value={
                        formulario.valor
                      }
                      onChange={
                        alterarCampo
                      }
                      placeholder="0,00"
                    />
                  </label>

                  <label>
                    Vencimento

                    <input
                      name="vencimento"
                      type="date"
                      value={
                        formulario.vencimento
                      }
                      onChange={
                        alterarCampo
                      }
                    />
                  </label>

                  <label>
                    Status

                    <select
                      name="status"
                      value={
                        formulario.status
                      }
                      onChange={
                        alterarCampo
                      }
                    >
                      <option value="pendente">
                        Pendente
                      </option>

                      {aba === "pagar" && (
                        <option value="pago">Pago</option>
                      )}

                      <option value="cancelado">
                        Cancelado
                      </option>
                    </select>
                  </label>

                  <label>
                    Forma de pagamento

                    <select
                      name="forma_pagamento"
                      value={
                        formulario.forma_pagamento
                      }
                      onChange={
                        alterarCampo
                      }
                      required={
                        formulario.status === "pago"
                      }
                    >
                      <option value="">
                        Não informado
                      </option>

                      {Object.entries(
                        FORMAS_PAGAMENTO
                      ).map(
                        ([valor, nome]) => (
                          <option
                            key={valor}
                            value={valor}
                          >
                            {nome}
                          </option>
                        )
                      )}
                    </select>
                  </label>

                  {formulario.status ===
                    "pago" && (
                    <>
                      <label>
                        Data do pagamento

                        <input
                          name="data_pagamento"
                          type="date"
                          value={
                            formulario.data_pagamento
                          }
                          onChange={
                            alterarCampo
                          }
                        />
                      </label>

                      <label>
                        Valor pago

                        <input
                          name="valor_pago"
                          type="number"
                          step="0.01"
                          min="0"
                          value={
                            formulario.valor_pago
                          }
                          onChange={
                            alterarCampo
                          }
                          placeholder="0,00"
                        />
                      </label>
                    </>
                  )}

                  <label className="financeiro-form-full">
                    Observações

                    <textarea
                      name="observacoes"
                      value={
                        formulario.observacoes
                      }
                      onChange={
                        alterarCampo
                      }
                      placeholder="Observações do lançamento..."
                      rows="3"
                    />
                  </label>

                </div>

                <div className="financeiro-form-actions">

                  <button
                    type="button"
                    className="financeiro-secondary-button"
                    onClick={() => {
                      limparFormulario();
                      setMostrarFormulario(
                        false
                      );
                    }}
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    className="financeiro-primary-button"
                  >
                    {editandoId
                      ? "Salvar alterações"
                      : "Salvar lançamento"}
                  </button>

                </div>

              </form>

            </section>
          )}

          {renderLista()}
        </>
      )}

      {recebimentoMultiplo && (
        <RecebimentoLotePilates
          pacienteId={recebimentoMultiplo.pacienteId}
          nomePaciente={recebimentoMultiplo.nome}
          contas={contasReceber}
          onFechar={() => setRecebimentoMultiplo(null)}
          onConfirmado={carregarContas}
        />
      )}

      {pagamentoModal && (
        <div className="financeiro-modal-overlay">
          <div className="financeiro-modal">

            <div className="financeiro-modal-header">
              <div>
                <span className="financeiro-modal-eyebrow">
                  {aba === "receber"
                    ? "Recebimento"
                    : "Pagamento"}
                </span>

                <h2>
                  {aba === "receber"
                    ? "Receber conta"
                    : "Pagar lançamento"}
                </h2>
              </div>

              <button
                type="button"
                className="financeiro-modal-fechar"
                onClick={() => {
                  if (salvandoRecebimento) {
                    return;
                  }

                  setPagamentoModal(null);
                  setFormaPagamentoSelecionada("");
                  setValorPagamento("");
                  setPagamentosRecebimento([]);
                  setObservacoesRecebimento("");
                  setErro("");
                }}
                aria-label="Fechar"
              >
                ×
              </button>
            </div>

            <div className="financeiro-modal-resumo">

              <div>
                <span>Descrição</span>
                <strong>
                  {pagamentoModal.descricao}
                </strong>
              </div>

              {pagamentoModal.fornecedor &&
                aba !== "receber" && (
                  <div>
                    <span>Fornecedor</span>
                    <strong>
                      {pagamentoModal.fornecedor}
                    </strong>
                  </div>
                )}

              <div>
                <span>Valor do lançamento</span>
                <strong>
                  {formatarMoeda(
                    pagamentoModal.valor
                  )}
                </strong>
              </div>

              {aba === "receber" && (
                <>
                  <div>
                    <span>Já recebido</span>
                    <strong>
                      {formatarMoeda(
                        Number(
                          pagamentoModal.valor_pago ||
                            0
                        )
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>Valor pendente</span>
                    <strong>
                      {formatarMoeda(
                        Math.max(
                          0,
                          Number(
                            pagamentoModal.valor ||
                              0
                          ) -
                            Number(
                              pagamentoModal.valor_pago ||
                                0
                            )
                        )
                      )}
                    </strong>
                  </div>
                </>
              )}

            </div>

            {aba === "receber" ? (
              <>
                <div className="financeiro-modal-section">
                  <label>
                    Data do recebimento

                    <input
                      type="date"
                      value={dataRecebimento}
                      onChange={(event) =>
                        setDataRecebimento(
                          event.target.value
                        )
                      }
                      disabled={salvandoRecebimento}
                    />
                  </label>
                </div>

                <div className="financeiro-modal-section">
                  <label>
                    Formas de pagamento
                  </label>

                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: "12px",
                    }}
                  >
                    {pagamentosRecebimento.map(
                      (item, index) => (
                        <div
                          key={index}
                          className="financeiro-recebimento-linha"
                        >
                          <label>
                            Forma

                            <select
                              className="financeiro-recebimento-select"
                              value={
                                item.forma_pagamento
                              }
                              onChange={(event) =>
                                atualizarFormaRecebimento(
                                  index,
                                  "forma_pagamento",
                                  event.target.value
                                )
                              }
                              disabled={
                                salvandoRecebimento
                              }
                            >
                              <option value="">
                                Selecione
                              </option>

                              {[
                                [
                                  "dinheiro",
                                  "Dinheiro",
                                ],
                                [
                                  "pix",
                                  "PIX",
                                ],
                                [
                                  "cartao_credito",
                                  "Cartão de crédito",
                                ],
                                [
                                  "cartao_debito",
                                  "Cartão de débito",
                                ],
                                [
                                  "transferencia",
                                  "Transferência",
                                ],
                                [
                                  "debito_automatico",
                                  "Débito automático",
                                ],
                                [
                                  "outro",
                                  "Outro",
                                ],
                              ].map(
                                ([
                                  valor,
                                  nome,
                                ]) => (
                                  <option
                                    key={valor}
                                    value={valor}
                                  >
                                    {nome}
                                  </option>
                                )
                              )}
                            </select>
                          </label>

                          <label>
                            Valor

                            <input
                              className="financeiro-recebimento-valor"
                              type="number"
                              step="0.01"
                              min="0.01"
                              value={item.valor}
                              onChange={(event) =>
                                atualizarFormaRecebimento(
                                  index,
                                  "valor",
                                  event.target.value
                                )
                              }
                              placeholder="0,00"
                              disabled={
                                salvandoRecebimento
                              }
                            />
                          </label>

                          {pagamentosRecebimento.length >
                            1 && (
                            <button
                              type="button"
                              className="financeiro-recebimento-remover"
                              onClick={() =>
                                removerFormaRecebimento(
                                  index
                                )
                              }
                              disabled={
                                salvandoRecebimento
                              }
                              title="Remover esta forma de pagamento"
                              aria-label="Remover forma de pagamento"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      )
                    )}

                    <button
                      type="button"
                      className="financeiro-adicionar-forma"
                      onClick={
                        adicionarFormaRecebimento
                      }
                      disabled={
                        salvandoRecebimento
                      }
                    >
                      <span className="financeiro-adicionar-forma-icone">
                        +
                      </span>
                      <span>
                        Adicionar outra forma de pagamento
                      </span>
                    </button>
                  </div>
                </div>

                <div className="financeiro-modal-resumo">
                  <div>
                    <span>
                      Total deste recebimento
                    </span>

                    <strong>
                      {formatarMoeda(
                        pagamentosRecebimento.reduce(
                          (total, item) =>
                            total +
                            (Number(
                              String(
                                item.valor
                              ).replace(
                                ",",
                                "."
                              )
                            ) || 0),
                          0
                        )
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>
                      Restará após recebimento
                    </span>

                    <strong>
                      {formatarMoeda(
                        Math.max(
                          0,
                          Number(
                            pagamentoModal.valor ||
                              0
                          ) -
                            Number(
                              pagamentoModal.valor_pago ||
                                0
                            ) -
                            pagamentosRecebimento.reduce(
                              (
                                total,
                                item
                              ) =>
                                total +
                                (Number(
                                  String(
                                    item.valor
                                  ).replace(
                                    ",",
                                    "."
                                  )
                                ) || 0),
                              0
                            )
                        )
                      )}
                    </strong>
                  </div>
                </div>

                <div className="financeiro-modal-section financeiro-observacoes-section">
                  <label className="financeiro-observacoes-label">
                    <span className="financeiro-observacoes-titulo">
                      Observações
                    </span>

                    <span className="financeiro-observacoes-ajuda">
                      Registre alguma informação importante sobre este recebimento.
                    </span>

                    <textarea
                      className="financeiro-observacoes-textarea"
                      value={
                        observacoesRecebimento
                      }
                      onChange={(event) =>
                        setObservacoesRecebimento(
                          event.target.value
                        )
                      }
                      placeholder="Ex.: pagamento referente ao pacote, desconto, acordo ou outra observação..."
                      rows="4"
                      disabled={
                        salvandoRecebimento
                      }
                    />
                  </label>
                </div>
              </>
            ) : (
              <>
                <div className="financeiro-modal-section">
                  <label>
                    Forma de pagamento
                  </label>

                  <div className="financeiro-formas-pagamento">
                    {[
                      ["dinheiro", "Dinheiro", "💵"],
                      ["pix", "PIX", "◆"],
                      [
                        "cartao_credito",
                        "Cartão de crédito",
                        "💳",
                      ],
                      [
                        "cartao_debito",
                        "Cartão de débito",
                        "💳",
                      ],
                      [
                        "transferencia",
                        "Transferência",
                        "⇄",
                      ],
                      [
                        "debito_automatico",
                        "Débito automático",
                        "↻",
                      ],
                      ["outro", "Outro", "⋯"],
                    ].map(
                      ([
                        valor,
                        nome,
                        icone,
                      ]) => (
                        <button
                          key={valor}
                          type="button"
                          className={`financeiro-forma-pagamento-botao ${
                            formaPagamentoSelecionada ===
                            valor
                              ? "selecionado"
                              : ""
                          }`}
                          onClick={() =>
                            setFormaPagamentoSelecionada(
                              valor
                            )
                          }
                        >
                          <span className="financeiro-forma-icone">
                            {icone}
                          </span>

                          <span>{nome}</span>
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="financeiro-modal-section">
                  <label>
                    Valor pago

                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={valorPagamento}
                      onChange={(event) =>
                        setValorPagamento(
                          event.target.value
                        )
                      }
                      placeholder="0,00"
                      autoFocus
                    />
                  </label>
                </div>
              </>
            )}

            {erro && (
              <div className="financeiro-modal-erro">
                {erro}
              </div>
            )}

            <div className="financeiro-modal-acoes">

              <button
                type="button"
                className="financeiro-secondary-button"
                onClick={() => {
                  if (salvandoRecebimento) {
                    return;
                  }

                  setPagamentoModal(null);
                  setFormaPagamentoSelecionada("");
                  setValorPagamento("");
                  setPagamentosRecebimento([]);
                  setObservacoesRecebimento("");
                  setErro("");
                }}
                disabled={salvandoRecebimento}
              >
                Cancelar
              </button>

              <button
                type="button"
                className="financeiro-primary-button"
                onClick={confirmarPagamento}
                disabled={salvandoRecebimento}
              >
                {salvandoRecebimento
                  ? "Salvando..."
                  : aba === "receber"
                  ? "Confirmar recebimento"
                  : "Confirmar pagamento"}
              </button>

            </div>

          </div>
        </div>
      )}

      {reciboVisualizacao && (
        <VisualizadorRecibo
          reciboId={reciboVisualizacao.id}
          numeroRecibo={reciboVisualizacao.numero}
          onFechar={() => setReciboVisualizacao(null)}
        />
      )}


    </div>
  );
}

export default Financeiro;
