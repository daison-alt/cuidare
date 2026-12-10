import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "./config";
import "./NfsePreparacao.css";

const NOVO = {
  servico_id: "",
  tomador_nome: "",
  tomador_documento: "",
  tomador_email: "",
  descricao: "",
  valor_reais: "",
  competencia: new Date().toLocaleDateString("en-CA"),
  codigo_tributacao_nacional: "",
  observacoes: "",
};

const dinheiro = (centavos) => (Number(centavos || 0) / 100).toLocaleString("pt-BR", {
  style: "currency", currency: "BRL",
});

async function api(caminho, opcoes = {}) {
  const resp = await fetch(`${API_URL}/nfse-preparacao${caminho}`, {
    ...opcoes,
    headers: { "Content-Type": "application/json", ...(opcoes.headers || {}) },
  });
  const body = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const detalhe = body.detail;
    const mensagem = typeof detalhe === "string" ? detalhe :
      Array.isArray(detalhe) ? detalhe.map((e) => e.msg).join(" | ") : `HTTP ${resp.status}`;
    throw new Error(mensagem || `Erro HTTP ${resp.status}`);
  }
  return body;
}

function textoCopiar(r, empresa) {
  return [
    "RASCUNHO DE DADOS PARA CONFERÊNCIA NO EMISSOR NACIONAL — NÃO É NOTA FISCAL",
    `Prestador: ${empresa?.razao_social || "Pendente"}`,
    `CNPJ prestador: ${empresa?.cnpj || "Pendente"}`,
    `Município: ${empresa?.municipio || ""}/${empresa?.uf || ""} — IBGE: ${empresa?.codigo_municipio || "Pendente"}`,
    `Tomador: ${r.tomador_nome}`,
    `CPF/CNPJ tomador: ${r.tomador_documento}`,
    `E-mail tomador: ${r.tomador_email || "Não informado"}`,
    `Serviço: ${r.servico_nome}`,
    `Descrição: ${r.descricao}`,
    `Competência: ${r.competencia}`,
    `Valor: ${dinheiro(r.valor_centavos)}`,
    `cTribNac (conferir): ${r.codigo_tributacao_nacional || "Pendente"}`,
    `NBS (conferir): ${r.nbs || "Pendente"}`,
    `Código municipal (conferir): ${r.codigo_municipal || "Pendente"}`,
    `Situação interna: ${r.status}`,
    `Pendências internas: ${r.pendencias?.join(" | ") || "Nenhuma"}`,
    "A emissão, autorização e consulta da NFS-e deverão ser feitas no portal oficial.",
  ].join("\n");
}

export default function NfsePreparacao() {
  const [referencias, setReferencias] = useState(null);
  const [rascunhos, setRascunhos] = useState([]);
  const [form, setForm] = useState(NOVO);
  const [editando, setEditando] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mensagem, setMensagem] = useState("");
  const [erro, setErro] = useState("");
  const [expandido, setExpandido] = useState(true);

  const carregar = useCallback(async () => {
    const resultados = await Promise.allSettled([
      api("/referencias"),
      api("/rascunhos"),
    ]);
    if (resultados[0].status === "fulfilled") setReferencias(resultados[0].value);
    if (resultados[1].status === "fulfilled") setRascunhos(resultados[1].value);
    const falhas = resultados.filter((r) => r.status === "rejected");
    if (falhas.length) setErro(falhas.map((r) => r.reason.message).join(" | "));
  }, []);

  useEffect(() => { carregar(); }, [carregar]);

  const [busca, setBusca] = useState("");
  const [opcoes, setOpcoes] = useState([]);
  const [avisoBusca, setAvisoBusca] = useState("");
  const seq = useRef(0);
  const vinculado = useRef(false);
  function limparBusca() {
    seq.current++;
    setBusca(""); setOpcoes([]); setAvisoBusca("");
    vinculado.current = false;
  }
  useEffect(() => {
    if (busca.length < 2) return;
    const id = seq.current;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const lista = await api("/buscar-tomadores", {method:"POST", signal:ctrl.signal, body:JSON.stringify({nome:busca})});
        if (!ctrl.signal.aborted && seq.current === id) setOpcoes(lista);
      } catch {
        if (!ctrl.signal.aborted && seq.current === id) setAvisoBusca("Busca indisponível. Preencha manualmente.");
      }
    }, 220);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [busca]);
  async function escolher(p) {
    limparBusca();
    const id = seq.current;
    setAvisoBusca("Carregando paciente…");
    try {
      const dados = await api("/tomadores/" + p.id);
      if (seq.current !== id) return;
      vinculado.current = true;
      setForm(a => ({...a, tomador_nome:dados.nome, tomador_documento:dados.documento, tomador_email:dados.email}));
      setAvisoBusca("");
    } catch {
      if (seq.current === id) setAvisoBusca("Paciente indisponível. Confira os dados.");
    }
  }
  function campo(nome, valor) {
    if (nome === "tomador_nome") {
      const limpar = vinculado.current;
      limparBusca();
      setBusca(valor);
      setForm(a => ({...a, tomador_nome:valor, ...(limpar ? {tomador_documento:"",tomador_email:""} : {})}));
      return;
    }
    if (nome === "tomador_documento" || nome === "tomador_email") {
      const ligado = vinculado.current;
      limparBusca(); vinculado.current = ligado;
    }
    if (nome === "servico_id" || nome === "competencia") {
      setForm(a => {
        const prox = {...a, [nome]:valor};
        const serv = servicos.find(s => String(s.id) === prox.servico_id);
        if (nome === "servico_id") prox.descricao = serv?.descricao || "";
        const perfil = referencias?.perfis?.find(p => String(p.id) === prox.servico_id && p.inicio <= prox.competencia && (!p.fim || p.fim >= prox.competencia));
        prox.codigo_tributacao_nacional = perfil?.codigo || "";
        return prox;
      });
      return;
    }
    setForm((anterior) => ({ ...anterior, [nome]: valor }));
  }

  function novo() {
    limparBusca();
    setEditando(null);
    setForm({ ...NOVO });
    setErro(""); setMensagem("");
    setExpandido(true);
  }

  function editar(item) {
    limparBusca(); vinculado.current = true;
    setEditando(item.id);
    setForm({
      servico_id: String(item.servico_id),
      tomador_nome: item.tomador_nome,
      tomador_documento: item.tomador_documento,
      tomador_email: item.tomador_email || "",
      descricao: item.descricao,
      valor_reais: (item.valor_centavos / 100).toFixed(2),
      competencia: item.competencia,
      codigo_tributacao_nacional: item.codigo_tributacao_nacional || "",
      observacoes: item.observacoes || "",
    });
    setErro(""); setMensagem("");
    setExpandido(true);
  }

  async function salvar(event) {
    event.preventDefault();
    setBusy(true); setErro(""); setMensagem("");
    const numero = Number(String(form.valor_reais).replace(",", "."));
    if (!Number.isFinite(numero) || numero <= 0) {
      setErro("Informe um valor de serviço maior que zero.");
      setBusy(false); return;
    }
    const payload = {
      servico_id: Number(form.servico_id),
      tomador_nome: form.tomador_nome,
      tomador_documento: form.tomador_documento,
      tomador_email: form.tomador_email || null,
      descricao: form.descricao,
      valor_centavos: Math.round(numero * 100),
      competencia: form.competencia,
      codigo_tributacao_nacional: form.codigo_tributacao_nacional,
      observacoes: form.observacoes || null,
    };
    try {
      const item = await api(editando ? `/rascunhos/${editando}` : "/rascunhos", {
        method: editando ? "PUT" : "POST", body: JSON.stringify(payload),
      });
      setMensagem(`Rascunho #${item.id} salvo. Isso NÃO emitiu uma nota fiscal.`);
      setEditando(item.id);
      await carregar();
    } catch (e) { setErro(e.message); }
    finally { setBusy(false); }
  }

  async function conferir(item) {
    setBusy(true); setErro(""); setMensagem("");
    try {
      await api(`/rascunhos/${item.id}/conferir`, { method: "POST" });
      setMensagem(`Rascunho #${item.id} conferido internamente. Para emitir, use o portal oficial.`);
      await carregar();
    } catch (e) { setErro(e.message); }
    finally { setBusy(false); }
  }

  async function copiar(item) {
    const resumo = textoCopiar(item, referencias?.empresa);
    try {
      await navigator.clipboard.writeText(resumo);
      setMensagem(`Dados do rascunho #${item.id} copiados. Confira tudo antes da emissão.`);
    } catch {
      setErro("Não foi possível copiar automaticamente. Use o navegador em localhost ou HTTPS.");
    }
  }

  const empresa = referencias?.empresa;
  const servicos = referencias?.servicos || [];
  const podeSalvar = !busy && avisoBusca !== "Carregando paciente…" && servicos.length > 0;

  return (
    <section className="nfse-preparacao" aria-label="Pré-emissão NFS-e Nacional">
      <div className="nfsep-topo">
        <div>
          <div className="nfsep-eyebrow">ETAPA 3A · EMISSOR NACIONAL</div>
          <h3>Preparação de NFS-e</h3>
          <p>Cadastre um rascunho, confira os dados fiscais e transfira as informações ao Emissor Nacional. Nenhum dado é enviado automaticamente ao governo.</p>
        </div>
        <a className="nfsep-portal" href="https://www.nfse.gov.br/EmissorNacional" target="_blank" rel="noopener noreferrer">Abrir Emissor Nacional</a>
      </div>
      <div className="nfsep-aviso"><strong>Modo seguro:</strong> esta página NÃO emite, assina, cancela nem autoriza uma NFS-e. Um rascunho conferido não é uma nota fiscal. A emissão oficial deve ser concluída e consultada no portal nacional.</div>
      {erro && <div className="nfsep-erro" role="alert">{erro}</div>}
      {mensagem && <div className="nfsep-sucesso" role="status">{mensagem}</div>}
      <div className="nfsep-empresa">
        <strong>Prestador cadastrado:</strong> {empresa?.razao_social || "Cadastro fiscal pendente"} · {empresa?.cnpj || "CNPJ pendente"} · {empresa?.municipio || "Seberi"}/{empresa?.uf || "RS"} · Regime: {empresa?.regime === "simples_nacional" ? "Simples Nacional" : "A confirmar"}
      </div>

      <div className="nfsep-subtitulo">
        <h4>{editando ? `Editar rascunho #${editando}` : "Novo rascunho de emissão"}</h4>
        <button type="button" className="nfsep-link" onClick={() => setExpandido(!expandido)}>{expandido ? "Ocultar formulário" : "Mostrar formulário"}</button>
      </div>
      {expandido && <form className="nfsep-form" onSubmit={salvar}>
        <label>Serviço cadastrado
          <select value={form.servico_id} onChange={(e) => campo("servico_id", e.target.value)} required>
            <option value="">Selecione</option>
            {servicos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select>
        </label>
        <label>Competência do serviço
          <input type="date" value={form.competencia} onChange={(e) => campo("competencia", e.target.value)} required />
        </label>
        <div><label>Nome / razão social do tomador
          <input value={form.tomador_nome} maxLength={200} onChange={(e) => campo("tomador_nome", e.target.value)} required placeholder="Nome do paciente ou empresa" />
        </label>
          {opcoes.length > 0 && <div aria-label="Pacientes encontrados">{opcoes.map(p =>
            <button key={p.id} style={{display:"block",width:"100%",textAlign:"left"}} type="button" onClick={() => escolher(p)}>{p.nome} · #{p.id}</button>)}</div>}
          {avisoBusca && <small role="status">{avisoBusca}</small>}
        </div>
        <label>CPF ou CNPJ do tomador
          <input value={form.tomador_documento} maxLength={20} onChange={(e) => campo("tomador_documento", e.target.value)} required placeholder="Somente números ou com máscara" />
        </label>
        <label>E-mail do tomador (opcional)
          <input type="email" value={form.tomador_email} maxLength={160} onChange={(e) => campo("tomador_email", e.target.value)} />
        </label>
        <label>Valor do serviço (R$)
          <input type="number" step="0.01" min="0.01" value={form.valor_reais} onChange={(e) => campo("valor_reais", e.target.value)} required placeholder="150.00" />
        </label>
        <label className="nfsep-largo">Descrição do serviço
          <textarea value={form.descricao} maxLength={2000} rows={2} onChange={(e) => campo("descricao", e.target.value)} required placeholder="Descrição do atendimento a constar na nota" />
        </label>
        <label>Código de tributação nacional — cTribNac
          <input value={form.codigo_tributacao_nacional} maxLength={20} onChange={(e) => campo("codigo_tributacao_nacional", e.target.value)} placeholder="6 dígitos, validar com contador" />
          <small>Não confundir com NBS ou código municipal.</small>
        </label>
        <label>Observações internas (opcional)
          <input value={form.observacoes} maxLength={2000} onChange={(e) => campo("observacoes", e.target.value)} />
        </label>
        <div className="nfsep-botoes">
          <button className="nfsep-salvar" type="submit" disabled={!podeSalvar}>{busy ? "Processando..." : editando ? "Salvar alterações do rascunho" : "Salvar rascunho"}</button>
          <button className="nfsep-secundario" type="button" onClick={novo}>Novo rascunho</button>
        </div>
      </form>}
      <div className="nfsep-subtitulo"><h4>Rascunhos de pré-emissão</h4><button type="button" className="nfsep-link" onClick={carregar}>Atualizar lista</button></div>
      {!rascunhos.length ? <p className="nfsep-vazio">Nenhum rascunho cadastrado até agora.</p> : <div className="nfsep-lista">
        {rascunhos.map((item) => <div key={item.id} className="nfsep-item">
          <div className="nfsep-item-cabecalho">
            <div><strong>#{item.id} · {item.tomador_nome}</strong><div className="nfsep-muted">{item.servico_nome} · {item.competencia} · {dinheiro(item.valor_centavos)}</div></div>
            <span className={item.status === "conferido" && item.pendencias.length === 0 ? "nfsep-status-ok" : "nfsep-status"}>{item.status === "conferido" && item.pendencias.length === 0 ? "Conferido internamente" : "Rascunho / revisar"}</span>
          </div>
          {item.pendencias?.length > 0 ? <div className="nfsep-pendencias"><strong>Pendências de conferência:</strong><ul>{item.pendencias.map((p, i) => <li key={i}>{p}</li>)}</ul></div> : <p className="nfsep-ok">Campos mínimos de conferência preenchidos. Confirme ainda os dados no emissor oficial.</p>}
          <div className="nfsep-acoes">
            <button disabled={busy} type="button" onClick={() => editar(item)}>Editar</button>
            <button disabled={busy || item.pendencias.length > 0} type="button" onClick={() => conferir(item)}>Conferir internamente</button>
            <button disabled={busy} type="button" onClick={() => copiar(item)}>Copiar dados para o portal</button>
          </div>
        </div>)}
      </div>}
      <p className="nfsep-nota">Próxima fase: integração de homologação da API com autenticação segura, geração de DPS/XML conforme XSD oficial, tratamento de rejeições e consulta de autorização. Nenhuma emissão de produção será ativada sem testes e aprovação da contabilidade.</p>
    </section>
  );
}
