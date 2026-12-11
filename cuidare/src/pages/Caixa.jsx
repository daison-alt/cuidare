import { useErro } from "../components/avisos";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CaixaRecepcao from "./CaixaRecepcao";
import "./Caixa.css";
import "./CaixaVisual.css";
import "./CaixaAbas.css";
import { API_URL } from "../config";
import { dataHoraBrasilia, diaBrasilia } from "../dataHora";


const TIPOS = {
  entrada: "Entrada",
  saida: "Saída",
  sangria: "Sangria",
  suprimento: "Suprimento",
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
  return dataHoraBrasilia(data);
}

const FILTROS_CAIXA_INICIAIS = { inicio: "", fim: "", tipo: "", forma: "" };

function diaMovimento(valor) {
  return diaBrasilia(valor);
}

function filtrarMovimentos(registros, filtros) {
  if (filtros.inicio && filtros.fim && filtros.inicio > filtros.fim) return [];
  return registros.filter((item) => {
    if (filtros.tipo && item.tipo !== filtros.tipo) return false;
    if (filtros.forma && item.forma_pagamento !== filtros.forma) return false;
    if (filtros.inicio || filtros.fim) {
      const dia = diaMovimento(item.data_movimentacao || item.criado_em);
      if (!dia || (filtros.inicio && dia < filtros.inicio) || (filtros.fim && dia > filtros.fim)) return false;
    }
    return true;
  });
}

function somarMovimentos(registros) {
  const valores = { entrada: 0, saida: 0, sangria: 0, suprimento: 0 };
  for (const item of registros) {
    if (!Object.prototype.hasOwnProperty.call(valores, item.tipo)) continue;
    const centavos = Math.round(Number(item.valor || 0) * 100);
    if (Number.isFinite(centavos)) valores[item.tipo] += centavos;
  }
  return { entrada: valores.entrada / 100, saida: valores.saida / 100, sangria: valores.sangria / 100, suprimento: valores.suprimento / 100, liquido: (valores.entrada + valores.suprimento - valores.saida - valores.sangria) / 100 };
}

function DetalhesMovimentacao({ item, onFechar }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const obs = item.observacoes || "";
  const conta = item.categoria === "recebimento"
    ? obs.match(/Conta a receber\s*#\s*(\d+)/i)
    : item.categoria === "pagamento" ? obs.match(/Conta a pagar\s*#\s*(\d+)/i) : null;
  const recibo = item.categoria === "recebimento" ? obs.match(/Recibo\s*#\s*(\d+)/i) : null;
  const atendimento = (item.descricao || "").match(/Agendamento\s*#\s*(\d+)/i);
  const matricula = (item.descricao || "").match(/Matrícula\s*#\s*(\d+)/i);
  const origem = ({ recebimento: "Recebimento de conta", pagamento: "Pagamento de conta" })[item.categoria] ||
    (item.tipo === "sangria" ? "Sangria" : item.tipo === "suprimento" ? "Suprimento" : "Movimentação registrada no caixa");
  const campos = [
    ["Tipo", TIPOS[item.tipo] || item.tipo],
    ["Forma de pagamento", FORMAS_PAGAMENTO[item.forma_pagamento] || item.forma_pagamento],
    ["Data e hora (Brasília)", formatarData(item.data_movimentacao || item.criado_em)],
    ["Origem", origem], ["Categoria", item.categoria],
    ["Caixa", item.caixa_id != null ? "#" + item.caixa_id : null],
    ["Paciente", item.paciente_nome], ["Conta vinculada", conta ? conta[0] : null],
    ["Recibo vinculado", recibo ? recibo[0] : null],
    ["Agendamento informado", atendimento ? "#" + atendimento[1] : null],
    ["Matrícula informada", matricula ? "#" + matricula[1] : null],
  ].filter(([, valor]) => valor != null && valor !== "");
  return (
    <dialog ref={ref} className="caixa-detalhe-dialog" aria-labelledby="caixa-detalhe-titulo"
      onCancel={(e) => { e.preventDefault(); onFechar(); }}>
      <div className="caixa-detalhe-cabecalho">
        <div><small>MOVIMENTAÇÃO #{item.id}</small><h2 id="caixa-detalhe-titulo">Detalhes da movimentação</h2></div>
        <button type="button" className="caixa-secondary-button" onClick={onFechar} autoFocus>Fechar</button>
      </div>
      <div className="caixa-detalhe-valor">
        <small>Valor registrado</small>
        <strong className={["saida", "sangria"].includes(item.tipo) ? "caixa-valor-negativo" : "caixa-valor-positivo"}>
          {["saida", "sangria"].includes(item.tipo) ? "−" : "+"}{formatarMoeda(item.valor)}
        </strong>
      </div>
      <dl className="caixa-detalhe-campos">
        {campos.map(([nome, valor]) => <div key={nome}><dt>{nome}</dt><dd>{valor}</dd></div>)}
        <div className="caixa-detalhe-largo"><dt>Descrição</dt><dd>{item.descricao || "Não informada"}</dd></div>
        <div className="caixa-detalhe-largo"><dt>Observações registradas</dt><dd>{obs || "Nenhuma observação registrada."}</dd></div>
      </dl>
      <p className="caixa-detalhe-nota">Consulta somente leitura. As referências são as registradas no lançamento; dados não armazenados não são inferidos.</p>
    </dialog>
  );
}

function CaixaAdministrador({ onVoltar }) {
  const [caixa, setCaixa] = useState(null);
  const [, setSaldo] = useState(null);
  const [movimentacoes, setMovimentacoes] = useState([]);
  const [movimentoSelecionado, setMovimentoSelecionado] = useState(null);
  const [filtrosMovimentacoes, setFiltrosMovimentacoes] = useState(FILTROS_CAIXA_INICIAIS);
  const [historicoCaixas, setHistoricoCaixas] = useState([]);
  const [mostrarHistorico, setMostrarHistorico] = useState(false);
  const [painelCaixa, setPainelCaixa] = useState("resumo");
  const [caixaHistoricoSelecionado, setCaixaHistoricoSelecionado] = useState(null);
  const [detalhesCaixaHistorico, setDetalhesCaixaHistorico] = useState(null);
  const [carregandoDetalhesHistorico, setCarregandoDetalhesHistorico] = useState(false);

  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useErro();
  const [sucesso, setSucesso] = useState("");

  const [mostrarAbertura, setMostrarAbertura] = useState(false);
  const [mostrarMovimentacao, setMostrarMovimentacao] = useState(false);
  const [mostrarFechamento, setMostrarFechamento] = useState(false);

  const [saldoInicial, setSaldoInicial] = useState("");
  const [saldoFinal, setSaldoFinal] = useState("");
  const [observacoes, setObservacoes] = useState("");

  // CONTROLE DE TROCO
  const [trocoAnterior, setTrocoAnterior] = useState(0);
  const [caixaOrigemTroco, setCaixaOrigemTroco] = useState(null);
  const [carregandoTrocoAnterior, setCarregandoTrocoAnterior] = useState(false);
  const [usarTrocoAnterior, setUsarTrocoAnterior] = useState(true);
  const [trocoProximaAbertura, setTrocoProximaAbertura] = useState("");

  const [movimentacao, setMovimentacao] = useState({
    tipo: "entrada",
    categoria: "",
    descricao: "",
    valor: "",
    forma_pagamento: "",
    observacoes: "",
  });

  async function acessarCaixaHistorico(item) {
    setCaixaHistoricoSelecionado(item);
    setDetalhesCaixaHistorico(null);
    setCarregandoDetalhesHistorico(true);

    try {
      const resposta = await fetch(
        `${API_URL}/caixa/historico/${item.id}`
      );

      if (!resposta.ok) {
        throw new Error("Não foi possível carregar os detalhes do caixa.");
      }

      const dados = await resposta.json();
      setDetalhesCaixaHistorico(dados);
    } catch (error) {
      console.error("Erro ao carregar detalhes do caixa:", error);
      setDetalhesCaixaHistorico(null);
      setErro(error.message || "Erro ao carregar detalhes do caixa.");
    } finally {
      setCarregandoDetalhesHistorico(false);
    }
  }

  async function carregarHistorico() {
    try {
      const resposta = await fetch(`${API_URL}/caixa/historico`);

      if (!resposta.ok) {
        throw new Error("Não foi possível carregar o histórico dos caixas.");
      }

      const dados = await resposta.json();
      setHistoricoCaixas(Array.isArray(dados) ? dados : []);
    } catch (error) {
      console.error("Erro ao carregar histórico:", error);
      setHistoricoCaixas([]);
    }
  }

  async function carregarTrocoAnterior() {
    try {
      setCarregandoTrocoAnterior(true);

      const resposta = await fetch(`${API_URL}/caixa/proximo-troco`);

      if (!resposta.ok) {
        throw new Error("Não foi possível consultar o troco do caixa anterior.");
      }

      const dados = await resposta.json();

      const troco = Number(dados.troco || 0);

      setTrocoAnterior(troco);
      setCaixaOrigemTroco(
        dados.existe_caixa_anterior
          ? {
              id: dados.caixa_origem_id,
              data_fechamento: dados.data_fechamento,
            }
          : null
      );

      // Se existir troco anterior, ele já entra como saldo inicial.
      if (troco > 0) {
        setSaldoInicial(troco.toFixed(2));
        setUsarTrocoAnterior(true);
      }
    } catch (error) {
      console.error("Erro ao carregar troco anterior:", error);
      setTrocoAnterior(0);
      setCaixaOrigemTroco(null);
    } finally {
      setCarregandoTrocoAnterior(false);
    }
  }

  const carregarCaixa = useCallback(async () => {
    try {
      setCarregando(true);
      setErro("");

      const respostaCaixa = await fetch(`${API_URL}/caixa/aberto`);

      if (respostaCaixa.status === 404) {
        setCaixa(null);
        setSaldo(null);
        setMovimentacoes([]);
        return;
      }

      if (!respostaCaixa.ok) {
        throw new Error("Não foi possível consultar o caixa.");
      }

      const dadosCaixa = await respostaCaixa.json();

      const [respostaSaldo, respostaMovimentacoes] =
        await Promise.all([
          fetch(`${API_URL}/caixa/saldo`),
          fetch(`${API_URL}/caixa/movimentacoes`),
        ]);

      if (!respostaSaldo.ok || !respostaMovimentacoes.ok) {
        throw new Error("Não foi possível carregar os dados do caixa.");
      }

      const dadosSaldo = await respostaSaldo.json();
      const dadosMovimentacoes = await respostaMovimentacoes.json();

      setCaixa(dadosCaixa);
      setSaldo(dadosSaldo);
      setMovimentacoes(
        Array.isArray(dadosMovimentacoes)
          ? dadosMovimentacoes
          : []
      );
    } catch (error) {
      console.error(error);
      setErro(error.message || "Erro ao carregar o caixa.");
    } finally {
      setCarregando(false);
    }
  }, [setErro]);

  useEffect(() => {
    carregarCaixa();
    carregarHistorico();
  }, [carregarCaixa]);

  useEffect(() => {
    if (!caixa && mostrarAbertura) {
      carregarTrocoAnterior();
    }
  }, [mostrarAbertura, caixa]);

  async function abrirCaixa(event) {
    event.preventDefault();

    if (saldoInicial === "") {
      setErro("Informe o saldo inicial do caixa.");
      return;
    }

    try {
      setErro("");
      setSucesso("");

      const resposta = await fetch(`${API_URL}/caixa/abrir`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          saldo_inicial: Number(saldoInicial),
          usar_troco_anterior: usarTrocoAnterior,
        }),
      });

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail || "Não foi possível abrir o caixa."
        );
      }

      setSaldoInicial("");
      setTrocoAnterior(0);
      setCaixaOrigemTroco(null);
      setUsarTrocoAnterior(true);
      setMostrarAbertura(false);
      setSucesso("Caixa aberto com sucesso.");

      await carregarCaixa();
    } catch (error) {
      console.error(error);
      setErro(error.message || "Erro ao abrir o caixa.");
    }
  }

  async function registrarMovimentacao(event) {
    event.preventDefault();

    if (
      !movimentacao.categoria.trim() ||
      !movimentacao.descricao.trim() ||
      !movimentacao.valor ||
      !movimentacao.forma_pagamento
    ) {
      setErro(
        "Preencha categoria, descrição, valor e forma de pagamento."
      );
      return;
    }

    if (Number(movimentacao.valor) <= 0) {
      setErro("O valor da movimentação deve ser maior que zero.");
      return;
    }

    try {
      setErro("");
      setSucesso("");

      const resposta = await fetch(
        `${API_URL}/caixa/movimentacoes`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            tipo: movimentacao.tipo,
            categoria: movimentacao.categoria.trim(),
            descricao: movimentacao.descricao.trim(),
            valor: Number(movimentacao.valor),
            forma_pagamento: movimentacao.forma_pagamento,
            observacoes:
              movimentacao.observacoes.trim() || null,
          }),
        }
      );

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail || "Não foi possível registrar a movimentação."
        );
      }

      setMovimentacao({
        tipo: "entrada",
        categoria: "",
        descricao: "",
        valor: "",
        forma_pagamento: "",
        observacoes: "",
      });

      setMostrarMovimentacao(false);
      setSucesso("Movimentação registrada com sucesso.");

      await carregarCaixa();
    } catch (error) {
      console.error(error);
      setErro(
        error.message || "Erro ao registrar movimentação."
      );
    }
  }

  async function fecharCaixa(event) {
    event.preventDefault();

    if (saldoFinal === "") {
      setErro("Informe o dinheiro físico contado.");
      return;
    }

    if (Number(saldoFinal) < 0) {
      setErro("O dinheiro físico contado não pode ser negativo.");
      return;
    }

    const valorTroco = Number(trocoProximaAbertura || 0);

    if (valorTroco < 0) {
      setErro("O troco para a próxima abertura não pode ser negativo.");
      return;
    }

    if (valorTroco > Number(saldoFinal)) {
      setErro(
        "O troco para a próxima abertura não pode ser maior que o dinheiro físico contado."
      );
      return;
    }

    try {
      setErro("");
      setSucesso("");

      const resposta = await fetch(`${API_URL}/caixa/fechar`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          saldo_final: Number(saldoFinal),
          troco_proxima_abertura: valorTroco,
          observacoes: observacoes.trim() || null,
        }),
      });

      const dados = await resposta.json();

      if (!resposta.ok) {
        throw new Error(
          dados.detail || "Não foi possível fechar o caixa."
        );
      }

      setSaldoFinal("");
      setTrocoProximaAbertura("");
      setObservacoes("");
      setMostrarFechamento(false);

      setCaixa(null);
      setSaldo(null);
      setMovimentacoes([]);
      setPainelCaixa("resumo");

      setSucesso("Caixa fechado com sucesso.");
    } catch (error) {
      console.error(error);
      setErro(error.message || "Erro ao fechar o caixa.");
    }
  }

  const movimentacoesFiltradas = useMemo(
    () => filtrarMovimentos(movimentacoes, filtrosMovimentacoes),
    [movimentacoes, filtrosMovimentacoes]
  );
  const totaisFiltrados = useMemo(
    () => somarMovimentos(movimentacoesFiltradas),
    [movimentacoesFiltradas]
  );
  const periodoInvalido = filtrosMovimentacoes.inicio && filtrosMovimentacoes.fim &&
    filtrosMovimentacoes.inicio > filtrosMovimentacoes.fim;
  const filtrosAtivos = Object.values(filtrosMovimentacoes).some(Boolean);
  function atualizarFiltroMovimentacao(campo, valor) {
    setFiltrosMovimentacoes((atual) => ({ ...atual, [campo]: valor }));
  }

  const totais = useMemo(() => {
    return movimentacoes.reduce(
      (resultado, item) => {
        const valor = Number(item.valor || 0);

        if (
          item.tipo === "entrada" ||
          item.tipo === "suprimento"
        ) {
          resultado.entradas += valor;
        }

        if (
          item.tipo === "saida" ||
          item.tipo === "sangria"
        ) {
          resultado.saidas += valor;
        }

        if (item.tipo === "sangria") {
          resultado.sangrias += valor;
        }

        if (item.tipo === "suprimento") {
          resultado.suprimentos += valor;
        }

        return resultado;
      },
      {
        entradas: 0,
        saidas: 0,
        sangrias: 0,
        suprimentos: 0,
      }
    );
  }, [movimentacoes]);

  const resumoFormasPagamento = useMemo(() => {
    const resultado = {
      dinheiro: 0,
      pix: 0,
      cartao_credito: 0,
      cartao_debito: 0,
      transferencia: 0,
    };

    movimentacoes.forEach((item) => {
      if (!Object.prototype.hasOwnProperty.call(
        resultado,
        item.forma_pagamento
      )) {
        return;
      }

      const valor = Number(item.valor || 0);

      if (
        item.tipo === "entrada" ||
        item.tipo === "suprimento"
      ) {
        resultado[item.forma_pagamento] += valor;
      }

      if (
        item.tipo === "saida" ||
        item.tipo === "sangria"
      ) {
        resultado[item.forma_pagamento] -= valor;
      }
    });

    return resultado;
  }, [movimentacoes]);

  const dinheiroEsperado =
    Number(caixa?.saldo_inicial || 0) +
    resumoFormasPagamento.dinheiro;

  const totalEletronicoEsperado =
    resumoFormasPagamento.pix +
    resumoFormasPagamento.cartao_credito +
    resumoFormasPagamento.cartao_debito +
    resumoFormasPagamento.transferencia;

  const totalFinanceiroEsperado =
    dinheiroEsperado + totalEletronicoEsperado;

  const dinheiroContado =
    saldoFinal === "" ? null : Number(saldoFinal);

  const diferencaFechamento =
    dinheiroContado === null
      ? null
      : dinheiroContado - dinheiroEsperado;

  if (carregando) {
    return (
      <div className="caixa-page">
        <div className="caixa-loading">
          Carregando caixa...
        </div>
      </div>
    );
  }

  return (
    <div className="caixa-page">
      {movimentoSelecionado && <DetalhesMovimentacao item={movimentoSelecionado} onFechar={() => setMovimentoSelecionado(null)} />}
      <header className="caixa-header">
        <div>
          <span className="caixa-kicker">FINANCEIRO</span>
          <h1>Caixa</h1>
          <p>
            Controle de entradas, saídas, dinheiro físico e
            valores eletrônicos.
          </p>
        </div>

        {onVoltar && (
          <button
            type="button"
            className="caixa-secondary-button"
            onClick={onVoltar}
          >
            ← Voltar
          </button>
        )}
      </header>

      <div className="caixa-abas" aria-label="Áreas do caixa">
        {(caixa
          ? [
              ["resumo", "Visão geral"],
              ["movimentacoes", "Movimentações"],
              ["fechamento", "Fechamento"],
              ["historico", "Histórico"],
            ]
          : [
              ["resumo", "Abertura"],
              ["historico", "Histórico"],
            ]
        ).map(([id, nome]) => (
          <button
            key={id}
            type="button"
            className={painelCaixa === id ? "selecionada" : ""}
            aria-pressed={painelCaixa === id}
            onClick={() => {
              setPainelCaixa(id);
              if (id === "historico") {
                setMostrarHistorico(true);
                carregarHistorico();
              }
            }}
          >
            {nome}
          </button>
        ))}
      </div>

      {erro && (
        <div className="caixa-alerta caixa-alerta-erro">
          {erro}
        </div>
      )}

      {sucesso && (
        <div className="caixa-alerta caixa-alerta-sucesso">
          {sucesso}
        </div>
      )}

      {!caixa ? (
        <section className={`caixa-card caixa-card-abertura ${painelCaixa === "historico" ? "caixa-oculto" : ""}`}>
          <div className="caixa-section-header">
            <div>
              <span className="caixa-kicker">
                CONTROLE FINANCEIRO
              </span>
              <h2>Caixa fechado</h2>
              <p className="caixa-section-description">
                Abra o caixa para começar a registrar as
                movimentações financeiras da clínica.
              </p>
            </div>
          </div>

          {!mostrarAbertura ? (
            <button
              type="button"
              className="caixa-primary-button"
              onClick={() => setMostrarAbertura(true)}
            >
              Abrir caixa
            </button>
          ) : (
            <form onSubmit={abrirCaixa} className="caixa-form">

              {carregandoTrocoAnterior ? (
                <div className="caixa-troco-aviso">
                  <strong>Consultando troco do caixa anterior...</strong>
                </div>
              ) : trocoAnterior > 0 ? (
                <div className="caixa-troco-aviso">
                  <div>
                    <span className="caixa-troco-kicker">
                      TROCO DO CAIXA ANTERIOR
                    </span>

                    <strong className="caixa-troco-valor">
                      {formatarMoeda(trocoAnterior)}
                    </strong>

                    <small>
                      Este valor foi deixado no caixa anterior
                      para ser utilizado como troco na abertura
                      de hoje.
                    </small>

                    {caixaOrigemTroco?.id && (
                      <small>
                        Origem: Caixa #{caixaOrigemTroco.id}
                      </small>
                    )}
                  </div>

                  <label className="caixa-troco-check">
                    <input
                      type="checkbox"
                      checked={usarTrocoAnterior}
                      onChange={(event) => {
                        const usar = event.target.checked;

                        setUsarTrocoAnterior(usar);

                        if (usar) {
                          setSaldoInicial(
                            trocoAnterior.toFixed(2)
                          );
                        } else {
                          setSaldoInicial("");
                        }
                      }}
                    />

                    <span>Usar troco anterior como saldo inicial</span>
                  </label>
                </div>
              ) : (
                <div className="caixa-troco-aviso caixa-troco-sem-valor">
                  <strong>Nenhum troco anterior registrado.</strong>
                  <small>
                    Informe manualmente o valor que estará
                    disponível no caixa no início do expediente.
                  </small>
                </div>
              )}

              <label>
                Saldo inicial
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={saldoInicial}
                  onChange={(event) =>
                    setSaldoInicial(event.target.value)
                  }
                  placeholder="0,00"
                  autoFocus
                />
                <small>
                  {trocoAnterior > 0 && usarTrocoAnterior
                    ? "Valor preenchido automaticamente com o troco anterior."
                    : "Informe o dinheiro físico disponível para iniciar o caixa."}
                </small>
              </label>

              <div className="caixa-form-actions">
                <button
                  type="button"
                  className="caixa-secondary-button"
                  onClick={() => {
                    setMostrarAbertura(false);
                    setSaldoInicial("");
                    setTrocoAnterior(0);
                    setCaixaOrigemTroco(null);
                    setUsarTrocoAnterior(true);
                  }}
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  className="caixa-primary-button"
                >
                  Confirmar abertura
                </button>
              </div>
            </form>
          )}
        </section>
      ) : (
        <>
          <section className={`caixa-card ${painelCaixa !== "resumo" ? "caixa-oculto" : ""}`}>
            <div className="caixa-section-header">
              <div>
                <span className="caixa-kicker">
                  CONTROLE FINANCEIRO
                </span>
                <h2>Resumo do caixa</h2>
                <p className="caixa-section-description">
                  Visão geral do dinheiro físico e dos valores
                  eletrônicos registrados.
                </p>
              </div>

              <div className="caixa-status-conjunto">
                <span className="caixa-status-aberto">
                  Caixa aberto · Nº {caixa.id}
                </span>
                {caixa.data_abertura && (
                  <small>
                    Aberto em {formatarData(caixa.data_abertura)}
                  </small>
                )}
              </div>
            </div>

            <div className="caixa-resumo-grid">
              <div className="caixa-resumo-card caixa-resumo-destaque">
                <span>TOTAL REGISTRADO</span>
                <strong>
                  {formatarMoeda(totalFinanceiroEsperado)}
                </strong>
                <small>
                  Dinheiro + valores eletrônicos
                </small>
              </div>

              <div className="caixa-resumo-card">
                <span>DINHEIRO EM ESPÉCIE</span>
                <strong>
                  {formatarMoeda(dinheiroEsperado)}
                </strong>
                <small>
                  Valor esperado fisicamente no caixa
                </small>
              </div>

              <div className="caixa-resumo-card">
                <span>VALORES ELETRÔNICOS</span>
                <strong>
                  {formatarMoeda(totalEletronicoEsperado)}
                </strong>
                <small>
                  Pix, cartões e transferência
                </small>
              </div>

              <div className="caixa-resumo-card">
                <span>MOVIMENTAÇÕES</span>
                <strong>{movimentacoes.length}</strong>
                <small>
                  Registros realizados no caixa
                </small>
              </div>
            </div>

            <div className="caixa-meios-header">
              <strong>Movimentação por forma de pagamento</strong>
              <span>Valores líquidos, sem o saldo inicial</span>
            </div>
            <div className="caixa-formas-grid">
              <div className="caixa-forma-card caixa-forma-especie">
                <span>MOV. EM DINHEIRO</span>
                <strong>
                  {formatarMoeda(
                    resumoFormasPagamento.dinheiro
                  )}
                </strong>
              </div>

              <div className="caixa-forma-card">
                <span>PIX</span>
                <strong>
                  {formatarMoeda(
                    resumoFormasPagamento.pix
                  )}
                </strong>
              </div>

              <div className="caixa-forma-card">
                <span>CARTÃO DE CRÉDITO</span>
                <strong>
                  {formatarMoeda(
                    resumoFormasPagamento.cartao_credito
                  )}
                </strong>
              </div>

              <div className="caixa-forma-card">
                <span>CARTÃO DE DÉBITO</span>
                <strong>
                  {formatarMoeda(
                    resumoFormasPagamento.cartao_debito
                  )}
                </strong>
              </div>

              <div className="caixa-forma-card">
                <span>TRANSFERÊNCIA</span>
                <strong>
                  {formatarMoeda(
                    resumoFormasPagamento.transferencia
                  )}
                </strong>
              </div>
            </div>

            <div className="caixa-resumo-secundario">
              <div>
                <span>ENTRADAS</span>
                <strong>
                  {formatarMoeda(totais.entradas)}
                </strong>
              </div>

              <div>
                <span>SAÍDAS</span>
                <strong>
                  {formatarMoeda(totais.saidas)}
                </strong>
              </div>

              <div>
                <span>SUPRIMENTOS</span>
                <strong>
                  {formatarMoeda(totais.suprimentos)}
                </strong>
              </div>

              <div>
                <span>SANGRIAS</span>
                <strong>
                  {formatarMoeda(totais.sangrias)}
                </strong>
              </div>
            </div>
          </section>

          <section className={`caixa-card ${painelCaixa !== "movimentacoes" ? "caixa-oculto" : ""}`}>
            <div className="caixa-section-header">
              <div>
                <span className="caixa-kicker">
                  MOVIMENTAÇÕES
                </span>
                <h2>O que aconteceu</h2>
                <p className="caixa-section-description">
                  Registre todas as entradas, saídas,
                  sangrias e suprimentos.
                </p>
              </div>

              <button
                type="button"
                className="caixa-primary-button"
                onClick={() => {
                  setMostrarMovimentacao(
                    !mostrarMovimentacao
                  );
                  setErro("");
                }}
              >
                {mostrarMovimentacao
                  ? "Fechar formulário"
                  : "+ Nova movimentação"}
              </button>
            </div>

            {mostrarMovimentacao && (
              <form
                onSubmit={registrarMovimentacao}
                className="caixa-form"
              >
                <label>
                  Tipo
                  <select
                    value={movimentacao.tipo}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        tipo: event.target.value,
                      })
                    }
                  >
                    {Object.entries(TIPOS).map(
                      ([valor, nome]) => (
                        <option key={valor} value={valor}>
                          {nome}
                        </option>
                      )
                    )}
                  </select>
                </label>

                <label>
                  Categoria
                  <input
                    type="text"
                    value={movimentacao.categoria}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        categoria: event.target.value,
                      })
                    }
                    placeholder="Ex.: Atendimento, material..."
                  />
                </label>

                <label>
                  Descrição
                  <input
                    type="text"
                    value={movimentacao.descricao}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        descricao: event.target.value,
                      })
                    }
                    placeholder="Descreva a movimentação"
                  />
                </label>

                <label>
                  Valor
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={movimentacao.valor}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        valor: event.target.value,
                      })
                    }
                    placeholder="0,00"
                  />
                </label>

                <label>
                  Forma de pagamento
                  <select
                    value={movimentacao.forma_pagamento}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        forma_pagamento: event.target.value,
                      })
                    }
                  >
                    <option value="">
                      Selecione a forma de pagamento
                    </option>

                    {Object.entries(
                      FORMAS_PAGAMENTO
                    ).map(([valor, nome]) => (
                      <option key={valor} value={valor}>
                        {nome}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="caixa-form-full">
                  Observações
                  <textarea
                    rows="3"
                    value={movimentacao.observacoes}
                    onChange={(event) =>
                      setMovimentacao({
                        ...movimentacao,
                        observacoes: event.target.value,
                      })
                    }
                    placeholder="Observações opcionais"
                  />
                </label>

                <div className="caixa-form-actions caixa-form-full">
                  <button
                    type="button"
                    className="caixa-secondary-button"
                    onClick={() =>
                      setMostrarMovimentacao(false)
                    }
                  >
                    Cancelar
                  </button>

                  <button
                    type="submit"
                    className="caixa-primary-button"
                  >
                    Registrar movimentação
                  </button>
                </div>
              </form>
            )}

            <div className="caixa-filtros-movimentos">
              <div className="caixa-filtros-topo">
                <strong>Filtrar movimentações</strong>
                <div className="caixa-filtros-atalhos">
                  <button type="button" onClick={() => {
                    const hoje = diaMovimento(new Date());
                    setFiltrosMovimentacoes((atual) => ({ ...atual, inicio: hoje, fim: hoje }));
                  }}>Hoje</button>
                  <button type="button" onClick={() => setFiltrosMovimentacoes(FILTROS_CAIXA_INICIAIS)}>
                    Limpar filtros
                  </button>
                </div>
              </div>
              <div className="caixa-filtros-campos">
                <label>Data inicial
                  <input type="date" value={filtrosMovimentacoes.inicio}
                    onChange={(e) => atualizarFiltroMovimentacao("inicio", e.target.value)} />
                </label>
                <label>Data final
                  <input type="date" value={filtrosMovimentacoes.fim}
                    onChange={(e) => atualizarFiltroMovimentacao("fim", e.target.value)} />
                </label>
                <label>Tipo de movimentação
                  <select value={filtrosMovimentacoes.tipo}
                    onChange={(e) => atualizarFiltroMovimentacao("tipo", e.target.value)}>
                    <option value="">Todos os tipos</option>
                    {Object.entries(TIPOS).map(([valor, nome]) => (
                      <option key={valor} value={valor}>{nome}</option>
                    ))}
                  </select>
                </label>
                <label>Forma de pagamento
                  <select value={filtrosMovimentacoes.forma}
                    onChange={(e) => atualizarFiltroMovimentacao("forma", e.target.value)}>
                    <option value="">Todas as formas</option>
                    {Object.entries(FORMAS_PAGAMENTO).map(([valor, nome]) => (
                      <option key={valor} value={valor}>{nome}</option>
                    ))}
                  </select>
                </label>
              </div>
              {periodoInvalido && <p role="alert" className="caixa-filtro-alerta">A data inicial deve ser anterior ou igual à data final.</p>}
              <div className="caixa-filtros-contagem" aria-live="polite">
                {movimentacoesFiltradas.length} de {movimentacoes.length} movimentações deste caixa
              </div>
              <div className="caixa-filtros-totais">
                {[
                  ["Entradas", totaisFiltrados.entrada, "positivo"],
                  ["Saídas", totaisFiltrados.saida, "negativo"],
                  ["Sangrias", totaisFiltrados.sangria, "negativo"],
                  ["Suprimentos", totaisFiltrados.suprimento, "positivo"],
                  ["Líquido filtrado", totaisFiltrados.liquido, totaisFiltrados.liquido < 0 ? "negativo" : "positivo"],
                ].map(([rotulo, valor, classe]) => (
                  <div key={rotulo} className="caixa-filtro-total">
                    <span>{rotulo}</span>
                    <strong className={`caixa-valor-${classe}`}>{formatarMoeda(valor)}</strong>
                  </div>
                ))}
              </div>
              <small className="caixa-filtro-nota">Totais dos registros exibidos, sem saldo inicial. Saídas não incluem sangrias; entradas não incluem suprimentos. Os filtros não alteram o fechamento do caixa.</small>
            </div>

            <div className="caixa-tabela-wrapper">
              {movimentacoesFiltradas.length === 0 ? (
                <div className="caixa-empty">
                  {filtrosAtivos ? "Nenhuma movimentação encontrada com estes filtros." : "Nenhuma movimentação registrada neste caixa."}
                </div>
              ) : (
                <table className="caixa-tabela">
                  <thead>
                    <tr>
                      <th>Data</th>
                      <th>Tipo</th>
                      <th>Descrição</th>
                      <th>Forma</th>
                      <th>Valor</th>
                    </tr>
                  </thead>

                  <tbody>
                    {movimentacoesFiltradas.map((item) => (
                      <tr key={item.id} className="caixa-movimento-clicavel" onClick={() => setMovimentoSelecionado(item)}>
                        <td>
                          {formatarData(
                            item.data_movimentacao ||
                              item.criado_em
                          )}
                        </td>

                        <td>
                          <span
                            className={`caixa-tipo caixa-tipo-${item.tipo}`}
                          >
                            {TIPOS[item.tipo] ||
                              item.tipo}
                          </span>
                        </td>

                        <td>
                          <button type="button" className="caixa-movimento-link" onClick={(e) => { e.stopPropagation(); setMovimentoSelecionado(item); }}>
                            {item.descricao} <span aria-hidden="true">↗</span>
                          </button>

                          {item.paciente_nome && (
                            <small className="caixa-identificacao-paciente">
                              Paciente: <b>{item.paciente_nome}</b>
                            </small>
                          )}

                          {item.categoria && (
                            <small>
                              {item.categoria}
                            </small>
                          )}
                        </td>

                        <td>
                          {FORMAS_PAGAMENTO[
                            item.forma_pagamento
                          ] ||
                            item.forma_pagamento ||
                            "-"}
                        </td>

                        <td>
                          <strong className={`caixa-valor ${
                            ["saida", "sangria"].includes(item.tipo)
                              ? "caixa-valor-negativo"
                              : "caixa-valor-positivo"
                          }`}>
                            {["saida", "sangria"].includes(item.tipo)
                              ? "−"
                              : "+"}
                            {formatarMoeda(item.valor)}
                          </strong>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          <section className={`caixa-card caixa-card-fechamento ${painelCaixa !== "fechamento" ? "caixa-oculto" : ""}`}>
            <div className="caixa-section-header">
              <div>
                <span className="caixa-kicker">
                  FECHAMENTO
                </span>
                <h2>Fechar caixa</h2>
                <p className="caixa-section-description">
                  Confira o dinheiro físico encontrado e
                  visualize os valores eletrônicos antes de
                  confirmar o fechamento.
                </p>
              </div>

              {!mostrarFechamento && (
                <button
                  type="button"
                  className="caixa-danger-button"
                  onClick={() => {
                    setMostrarFechamento(true);
                    setErro("");
                  }}
                >
                  Fechar caixa
                </button>
              )}
            </div>

            {mostrarFechamento && (
              <>
                <div className="caixa-fechamento-grid">
                  <div className="caixa-fechamento-resumo">
                    <span>DINHEIRO ESPERADO</span>
                    <strong>
                      {formatarMoeda(dinheiroEsperado)}
                    </strong>
                    <small>
                      Valor que deve estar fisicamente no
                      caixa.
                    </small>
                  </div>

                  <div className="caixa-fechamento-resumo caixa-fechamento-contado">
                    <label>
                      <span>DINHEIRO FÍSICO CONTADO</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={saldoFinal}
                        onChange={(event) =>
                          setSaldoFinal(event.target.value)
                        }
                        placeholder="0,00"
                        autoFocus
                      />
                    </label>

                    <small>
                      Informe o valor realmente encontrado.
                    </small>
                  </div>

                  <div
                    className={`caixa-fechamento-resumo caixa-fechamento-diferenca ${
                      diferencaFechamento === null
                        ? ""
                        : diferencaFechamento === 0
                        ? "caixa-fechamento-ok"
                        : diferencaFechamento > 0
                        ? "caixa-fechamento-sobra"
                        : "caixa-fechamento-falta"
                    }`}
                  >
                    <span>DIFERENÇA</span>

                    <strong>
                      {diferencaFechamento === null
                        ? "-"
                        : formatarMoeda(
                            diferencaFechamento
                          )}
                    </strong>

                    <small>
                      {diferencaFechamento === null
                        ? "Informe o dinheiro contado."
                        : diferencaFechamento === 0
                        ? "Caixa conferido."
                        : diferencaFechamento > 0
                        ? "Há uma sobra no caixa."
                        : "Há uma falta no caixa."}
                    </small>
                  </div>
                </div>

                <div className="caixa-troco-fechamento">
                  <div className="caixa-troco-fechamento-header">
                    <div>
                      <span className="caixa-troco-kicker">
                        PRÓXIMO DIA
                      </span>

                      <h3>Troco para próxima abertura</h3>

                      <p>
                        Informe quanto do dinheiro físico contado
                        permanecerá no caixa para iniciar o próximo
                        expediente.
                      </p>
                    </div>
                  </div>

                  <div className="caixa-troco-fechamento-grid">
                    <label>
                      <span>VALOR DO TROCO</span>

                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={trocoProximaAbertura}
                        onChange={(event) =>
                          setTrocoProximaAbertura(
                            event.target.value
                          )
                        }
                        placeholder="0,00"
                      />

                      <small>
                        Esse valor não será registrado como
                        movimentação financeira.
                      </small>
                    </label>

                    <div className="caixa-troco-retirada">
                      <span>VALOR QUE SERÁ RETIRADO</span>

                      <strong>
                        {saldoFinal === ""
                          ? formatarMoeda(0)
                          : formatarMoeda(
                              Math.max(
                                0,
                                Number(saldoFinal) -
                                  Number(
                                    trocoProximaAbertura || 0
                                  )
                              )
                            )}
                      </strong>

                      <small>
                        Dinheiro contado menos o troco deixado
                        para o próximo dia.
                      </small>
                    </div>
                  </div>
                </div>

                <div className="caixa-fechamento-eletronicos">
                  <div className="caixa-section-header">
                    <div>
                      <span className="caixa-kicker">
                        VALORES ELETRÔNICOS
                      </span>

                      <h3>Movimentações eletrônicas</h3>

                      <p className="caixa-section-description">
                        Valores calculados automaticamente
                        pelas movimentações registradas.
                      </p>
                    </div>
                  </div>

                  <div className="caixa-formas-grid">
                    <div className="caixa-forma-card">
                      <span>PIX</span>
                      <strong>
                        {formatarMoeda(
                          resumoFormasPagamento.pix
                        )}
                      </strong>
                    </div>

                    <div className="caixa-forma-card">
                      <span>CARTÃO DE CRÉDITO</span>
                      <strong>
                        {formatarMoeda(
                          resumoFormasPagamento.cartao_credito
                        )}
                      </strong>
                    </div>

                    <div className="caixa-forma-card">
                      <span>CARTÃO DE DÉBITO</span>
                      <strong>
                        {formatarMoeda(
                          resumoFormasPagamento.cartao_debito
                        )}
                      </strong>
                    </div>

                    <div className="caixa-forma-card">
                      <span>TRANSFERÊNCIA</span>
                      <strong>
                        {formatarMoeda(
                          resumoFormasPagamento.transferencia
                        )}
                      </strong>
                    </div>
                  </div>

                  <div className="caixa-total-separado">
                    <div>
                      <span>
                        TOTAL ELETRÔNICO
                      </span>
                      <strong>
                        {formatarMoeda(
                          totalEletronicoEsperado
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>
                        TOTAL FINANCEIRO
                      </span>
                      <strong>
                        {formatarMoeda(
                          totalFinanceiroEsperado
                        )}
                      </strong>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={fecharCaixa}
                  className="caixa-form"
                >
                  <label className="caixa-form-full">
                    Observações
                    <textarea
                      rows="3"
                      value={observacoes}
                      onChange={(event) =>
                        setObservacoes(
                          event.target.value
                        )
                      }
                      placeholder="Informe alguma diferença, ocorrência ou observação..."
                    />
                  </label>

                  <div className="caixa-form-actions caixa-form-full">
                    <button
                      type="button"
                      className="caixa-secondary-button"
                      onClick={() => {
                        setMostrarFechamento(false);
                        setSaldoFinal("");
                        setObservacoes("");
                      }}
                    >
                      Cancelar
                    </button>

                    <button
                      type="submit"
                      className="caixa-danger-button"
                    >
                      Confirmar fechamento
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        </>

      )}

      <section className={`caixa-card caixa-historico ${painelCaixa !== "historico" ? "caixa-oculto" : ""}`}>
        <div className="caixa-section-header">
          <div>
            <h2>📋 Histórico de Caixas</h2>
            <p className="caixa-section-description">
              Consulte os caixas já fechados.
            </p>
          </div>

          <button
            type="button"
            className="caixa-secondary-button"
            onClick={() => {
              setMostrarHistorico(!mostrarHistorico);
              if (!mostrarHistorico) {
                carregarHistorico();
              }
            }}
          >
            {mostrarHistorico ? "Ocultar histórico" : "Ver histórico"}
          </button>
        </div>

        {mostrarHistorico && (
          <div className="caixa-historico-conteudo">
            {historicoCaixas.length === 0 ? (
              <div className="caixa-historico-vazio">
                Nenhum caixa fechado encontrado.
              </div>
            ) : (
              <div className="caixa-table-wrapper">
                <table className="caixa-table">
                  <thead>
                    <tr>
                      <th>Caixa</th>
                      <th>Data do fechamento</th>
                      <th>Saldo inicial</th>
                      <th>Dinheiro contado</th>
                      <th>Status</th>
                      <th>Ações</th>
                    </tr>
                  </thead>

                  <tbody>
                    {historicoCaixas.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <strong>#{item.id}</strong>
                        </td>

                        <td>
                          {item.data_fechamento
                            ? formatarData(item.data_fechamento)
                            : "-"}
                        </td>

                        <td>
                          {formatarMoeda(item.saldo_inicial)}
                        </td>

                        <td>
                          {item.saldo_final !== null &&
                          item.saldo_final !== undefined
                            ? formatarMoeda(item.saldo_final)
                            : "-"}
                        </td>

                        <td>
                          <span className="caixa-status-fechado">
                            Fechado
                          </span>
                        </td>

                        <td>
                          <button
                            type="button"
                            className="caixa-secondary-button"
                            onClick={() => acessarCaixaHistorico(item)}
                          >
                            Acessar caixa
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {caixaHistoricoSelecionado && (
          <div className="caixa-historico-detalhes">
            <div className="caixa-section-header">
              <div>
                <h3>📂 Caixa #{caixaHistoricoSelecionado.id}</h3>
                <p className="caixa-section-description">
                  Consulta do caixa fechado — somente leitura.
                </p>
              </div>

              <button
                type="button"
                className="caixa-secondary-button"
                onClick={() => {
                  setCaixaHistoricoSelecionado(null);
                  setDetalhesCaixaHistorico(null);
                }}
              >
                Fechar detalhes
              </button>
            </div>

            {carregandoDetalhesHistorico && (
              <div className="caixa-empty-state">
                Carregando detalhes do caixa...
              </div>
            )}

            {!carregandoDetalhesHistorico && detalhesCaixaHistorico && (
              <>
                <div className="caixa-historico-status">
                  <strong>🔒 Caixa fechado</strong>
                  <span>Este caixa está disponível apenas para consulta.</span>
                </div>

                <div className="caixa-resumo-secundario">
                  <div>
                    <span>ABERTURA</span>
                    <strong>
                      {detalhesCaixaHistorico.caixa?.data_abertura
                        ? formatarData(detalhesCaixaHistorico.caixa.data_abertura)
                        : "-"}
                    </strong>
                  </div>

                  <div>
                    <span>FECHAMENTO</span>
                    <strong>
                      {detalhesCaixaHistorico.caixa?.data_fechamento
                        ? formatarData(detalhesCaixaHistorico.caixa.data_fechamento)
                        : "-"}
                    </strong>
                  </div>

                  <div>
                    <span>SALDO INICIAL</span>
                    <strong>
                      {formatarMoeda(
                        detalhesCaixaHistorico.caixa?.saldo_inicial
                      )}
                    </strong>
                  </div>

                  <div>
                    <span>DINHEIRO CONTADO</span>
                    <strong>
                      {detalhesCaixaHistorico.caixa?.saldo_final !== null &&
                      detalhesCaixaHistorico.caixa?.saldo_final !== undefined
                        ? formatarMoeda(
                            detalhesCaixaHistorico.caixa.saldo_final
                          )
                        : "-"}
                    </strong>
                  </div>
                </div>

                {detalhesCaixaHistorico.conferencia ? (
                  <>
                    <div className="caixa-section-header">
                      <div>
                        <h4>📊 Conferência do fechamento</h4>
                        <p className="caixa-section-description">
                          Valores registrados no momento do fechamento.
                        </p>
                      </div>
                    </div>

                    <div className="caixa-resumo-secundario">
                      <div>
                        <span>DINHEIRO ESPERADO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .dinheiro_esperado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>DINHEIRO CONTADO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .dinheiro_informado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>DIFERENÇA</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .diferenca_dinheiro
                          )}
                        </strong>
                      </div>
                    </div>

                    <div className="caixa-formas-grid">
                      <div>
                        <span>PIX</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia.pix_esperado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>CARTÃO CRÉDITO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .cartao_credito_esperado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>CARTÃO DÉBITO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .cartao_debito_esperado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>TRANSFERÊNCIA</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia
                              .transferencia_esperada
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>TOTAL FINANCEIRO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia.total_esperado
                          )}
                        </strong>
                      </div>
                    </div>

                    <div className="caixa-resumo-secundario">
                      <div>
                        <span>TOTAL ESPERADO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia.total_esperado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>TOTAL INFORMADO</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia.total_informado
                          )}
                        </strong>
                      </div>

                      <div>
                        <span>DIFERENÇA TOTAL</span>
                        <strong>
                          {formatarMoeda(
                            detalhesCaixaHistorico.conferencia.diferenca_total
                          )}
                        </strong>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="caixa-empty-state">
                    Esta caixa não possui uma conferência registrada.
                  </div>
                )}

                {detalhesCaixaHistorico.caixa?.observacoes && (
                  <div className="caixa-observacoes-historico">
                    <strong>Observações do fechamento:</strong>{" "}
                    {detalhesCaixaHistorico.caixa.observacoes}
                  </div>
                )}

                <div className="caixa-section-header">
                  <div>
                    <h4>📋 Movimentações do caixa</h4>
                    <p className="caixa-section-description">
                      Registro das movimentações realizadas neste caixa.
                    </p>
                  </div>
                </div>

                {detalhesCaixaHistorico.movimentacoes?.length > 0 ? (
                  <div className="caixa-table-wrapper">
                    <table className="caixa-table">
                      <thead>
                        <tr>
                          <th>Data</th>
                          <th>Tipo</th>
                          <th>Categoria</th>
                          <th>Descrição</th>
                          <th>Forma de pagamento</th>
                          <th>Valor</th>
                        </tr>
                      </thead>

                      <tbody>
                        {detalhesCaixaHistorico.movimentacoes.map(
                          (movimento) => (
                            <tr key={movimento.id} className="caixa-movimento-clicavel" onClick={() => setMovimentoSelecionado(movimento)}>
                              <td>
                                {movimento.data_movimentacao
                                  ? formatarData(movimento.data_movimentacao)
                                  : "-"}
                              </td>

                              <td>{movimento.tipo || "-"}</td>

                              <td>{movimento.categoria || "-"}</td>

                              <td>
                                <button type="button" className="caixa-movimento-link" onClick={(e) => { e.stopPropagation(); setMovimentoSelecionado(movimento); }}>{movimento.descricao || "-"} <span aria-hidden="true">↗</span></button>
                                {movimento.paciente_nome && (
                                  <small className="caixa-identificacao-paciente">
                                    Paciente: <b>{movimento.paciente_nome}</b>
                                  </small>
                                )}
                              </td>

                              <td>{movimento.forma_pagamento || "-"}</td>

                              <td>
                                {formatarMoeda(movimento.valor)}
                              </td>
                            </tr>
                          )
                        )}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="caixa-empty-state">
                    Nenhuma movimentação registrada neste caixa.
                  </div>
                )}
              </>
            )}

            {!carregandoDetalhesHistorico && !detalhesCaixaHistorico && (
              <div className="caixa-empty-state">
                Não foi possível carregar os detalhes deste caixa.
              </div>
            )}
          </div>
        )}
      </section>
    </div>


  );
}

function Caixa({ onVoltar, perfil, onAbrirRecebimentos }) {
  const perfilNormalizado = String(perfil || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

  if (perfilNormalizado === "secretaria" || perfilNormalizado === "recepcao") {
    return (
      <CaixaRecepcao
        onVoltar={onVoltar}
        onAbrirRecebimentos={onAbrirRecebimentos}
      />
    );
  }

  return <CaixaAdministrador onVoltar={onVoltar} />;
}

export default Caixa;
