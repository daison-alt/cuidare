import { useEffect, useState } from "react";
import { API_URL } from "../config";
import "./ModuloFiscal.css";
async function requisitar(caminho, opcoes = {}) {
  const resposta = await fetch(`${API_URL}/modulo-fiscal${caminho}`, { ...opcoes,
    headers: { "Content-Type": "application/json", ...(opcoes.headers || {}) } });
  if (!resposta.ok) { const erro = await resposta.json().catch(() => ({})); throw new Error(erro.detail || `Erro ${resposta.status}`); }
  return resposta.json();
}
const inicial = { porte:"ME", regime:"simples_nacional", ibs_cbs_modalidade:"a_definir", nfse_ambiente:"homologacao", observacoes_contador:"" };
export default function ModuloFiscal() {
  const [dados, setDados] = useState(inicial);
  const [revisoes, setRevisoes] = useState([]);
  const [pendencias, setPendencias] = useState(null);
  const [fontes, setFontes] = useState([]);
  const [competencia, setCompetencia] = useState(() => `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,"0")}`);
  const [fechamento, setFechamento] = useState(null);
  const [consultaAtiva, setConsultaAtiva] = useState(false);
  const [nova, setNova] = useState({ tabela:"NBS", versao:"", fonte_url:"", resumo:"" });
  const [mensagem, setMensagem] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const carregar = async () => {
    const rotas = [
      ["Parâmetros fiscais", "/parametros"],
      ["Revisões fiscais", "/revisoes"],
      ["Pendências fiscais", "/pendencias"],
      ["Fontes oficiais", "/fontes-oficiais"],
    ];
    const resultados = await Promise.allSettled(rotas.map(([, caminho]) => requisitar(caminho)));
    const avisos = [];
    resultados.forEach((resultado, indice) => {
      if (resultado.status !== "fulfilled") {
        avisos.push(`${rotas[indice][0]}: ${resultado.reason?.message || "falha de conexão"}`);
        return;
      }
      if (indice === 0) setDados({ ...inicial, ...resultado.value });
      if (indice === 1) setRevisoes(resultado.value);
      if (indice === 2) setPendencias(resultado.value);
      if (indice === 3) setFontes(resultado.value);
    });
    setMensagem(avisos.length ? `Problemas de carregamento: ${avisos.join(" | ")}` : "");
    return avisos;
  };
  useEffect(() => { carregar().catch(e => setMensagem(e.message)); }, []);
  const executar = async (fn) => {
    setOcupado(true);
    setMensagem("");
    try {
      await fn();
      const avisos = await carregar();
      setMensagem(avisos.length
        ? `Ação concluída, mas há problemas de leitura: ${avisos.join(" | ")}`
        : "Operação registrada com sucesso.");
    } catch (e) {
      setMensagem(e.message);
    } finally {
      setOcupado(false);
    }
  };
  useEffect(() => { requisitar(`/fechamentos/${competencia}`).then(setFechamento).catch(e => setMensagem(e.message)); }, [competencia]);
  const verificarFontes = () => executar(async () => {
    setConsultaAtiva(true);
    try { setFontes(await requisitar("/fontes-oficiais/verificar", { method:"POST" })); }
    finally { setConsultaAtiva(false); }
  });
  const salvarCheck = (item, concluido) => executar(async () => {
    const atualizado = await requisitar(`/fechamentos/${competencia}/itens/${item.codigo}`, { method:"PUT", body:JSON.stringify({ concluido, observacoes: item.observacoes || "" }) });
    setFechamento(atualizado);
  });
  const editarObservacao = (codigo, observacoes) => setFechamento(atual => ({...atual, itens:(atual?.itens || []).map(i=>i.codigo===codigo?{...i,observacoes}:i)}));
  const salvarObservacao = item => executar(async () => {
    setFechamento(await requisitar(`/fechamentos/${competencia}/itens/${item.codigo}`, {method:"PUT",body:JSON.stringify({concluido:item.concluido,observacoes:item.observacoes||""})}));
  });
  const exportarCsv = async () => {
    setMensagem("");
    try {
      const resposta = await fetch(`${API_URL}/modulo-fiscal/fechamentos/${competencia}/csv`);
      if (!resposta.ok) throw new Error("Nao foi possivel exportar o checklist.");
      const blob = await resposta.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href=url; a.download=`cuidare_fechamento_${competencia}.csv`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),2000);
    } catch(e) { setMensagem(e.message); }
  };
  return <div className="modulo-fiscal">
    <h2>Configuração do módulo fiscal</h2>
    <p>Parâmetros de referência para a contabilidade. Nenhum valor altera notas, cobranças ou cálculo oficial do DAS.</p>
    {mensagem && <p role="status" className="mf-alerta">{mensagem}</p>}
    <div className="mf-grid">
      <label>Porte<select value={dados.porte} onChange={e=>setDados({...dados,porte:e.target.value})}><option value="ME">Microempresa (ME)</option><option value="EPP">Empresa de Pequeno Porte (EPP)</option></select></label>
      <label>Regime<select value={dados.regime} onChange={e=>setDados({...dados,regime:e.target.value})}><option value="simples_nacional">Simples Nacional</option><option value="lucro_presumido">Lucro Presumido</option><option value="lucro_real">Lucro Real</option></select></label>
      <label>IBS/CBS (opção contábil)<select value={dados.ibs_cbs_modalidade} onChange={e=>setDados({...dados,ibs_cbs_modalidade:e.target.value})}><option value="a_definir">A definir pelo contador</option><option value="simples">Regime do Simples</option><option value="regular">Regime regular</option></select></label>
      <label>Ambiente planejado NFS-e<select value={dados.nfse_ambiente} onChange={e=>setDados({...dados,nfse_ambiente:e.target.value})}><option value="homologacao">Homologação</option><option value="producao">Produção (apenas referência)</option></select></label>
    </div>
    <label>Orientações da contabilidade<textarea rows="3" value={dados.observacoes_contador||""} onChange={e=>setDados({...dados,observacoes_contador:e.target.value})}/></label>
    <button disabled={ocupado} onClick={()=>executar(()=>requisitar("/parametros",{method:"PUT",body:JSON.stringify({porte:dados.porte,regime:dados.regime,ibs_cbs_modalidade:dados.ibs_cbs_modalidade,nfse_ambiente:dados.nfse_ambiente,observacoes_contador:dados.observacoes_contador})}))}>Salvar parâmetros fiscais</button>
    <p className="mf-aviso">Emissão NFS-e: desabilitada neste módulo. A integração exige homologação e credenciais próprias.</p>
    <section className="mf-pendencias" aria-label="Pendências fiscais">
      <h3>Painel de pendências da contabilidade</h3>
      <p>Verificação cadastral em {pendencias?.data_referencia || "—"}. Não é uma apuração de impostos nem uma validação automática do enquadramento fiscal.</p>
      {pendencias && <>
        <div className="mf-indicadores">
          <div><strong>{pendencias.servicos_ativos}</strong><span>Serviços ativos</span></div>
          <div><strong>{pendencias.pendencias_servicos}</strong><span>Alertas de serviços</span></div>
          <div><strong>{pendencias.revisoes_pendentes}</strong><span>Revisões pendentes</span></div>
        </div>
        {pendencias.itens.length === 0 ? <p>Nenhuma pendência cadastral detectada nos serviços ativos.</p> :
          <div className="mf-revisoes">{pendencias.itens.map((item, i) =>
            <article key={`${item.servico_id}-${item.tipo}-${i}`}><strong>{item.servico}</strong><p>{item.descricao}</p></article>)}</div>}
      </>}
      <button type="button" disabled={ocupado} onClick={() => executar(async () => {})}>Atualizar painel</button>
    </section>
    <h3>Central de revisão de tabelas fiscais</h3>
    <p>Registre versões e fontes verificáveis. Aprovar uma revisão <strong>não importa códigos automaticamente</strong> nem altera classificações de serviços.</p>
    <div className="mf-grid">
      <label>Tabela<select value={nova.tabela} onChange={e=>setNova({...nova,tabela:e.target.value})}>{["NBS","CST","cClassTrib","NFS-e","Outras"].map(x=><option key={x}>{x}</option>)}</select></label>
      <label>Versão/data<input value={nova.versao} onChange={e=>setNova({...nova,versao:e.target.value})}/></label>
      <label>URL oficial (HTTPS)<input type="url" value={nova.fonte_url} onChange={e=>setNova({...nova,fonte_url:e.target.value})}/></label>
    </div>
    <label>Descrição da alteração<textarea rows="2" value={nova.resumo} onChange={e=>setNova({...nova,resumo:e.target.value})}/></label>
    <button disabled={ocupado} onClick={()=>executar(async()=>{await requisitar("/revisoes",{method:"POST",body:JSON.stringify(nova)});setNova({tabela:"NBS",versao:"",fonte_url:"",resumo:""});})}>Registrar revisão</button>
    <div className="mf-revisoes">{revisoes.map(r=><article key={r.id}><strong>{r.tabela} · {r.versao}</strong> — {r.status}<p>{r.resumo}</p><a href={r.fonte_url} target="_blank" rel="noreferrer">Consultar fonte</a>{r.status==="pendente"&&<div className="mf-acoes"><button disabled={ocupado} onClick={()=>executar(()=>requisitar(`/revisoes/${r.id}/decisao`,{method:"POST",body:JSON.stringify({status:"aprovada"})}))}>Aprovar revisão</button><button disabled={ocupado} onClick={()=>executar(()=>requisitar(`/revisoes/${r.id}/decisao`,{method:"POST",body:JSON.stringify({status:"rejeitada"})}))}>Rejeitar</button></div>}</article>)}</div>
    <section className="mf-fonte-oficial">
      <h3>Fontes oficiais — verificação controlada</h3>
      <p>Consulta links de documentos em portais oficiais quando você solicitar. Um alerta indica mudança na <strong>página de referência</strong>, não mudança automática de alíquotas ou códigos. A Cuidare não importa tabelas nesta etapa.</p>
      <button type="button" disabled={ocupado} onClick={verificarFontes}>{consultaAtiva ? "Consultando portais..." : "Verificar fontes oficiais"}</button>
      <div className="mf-lista-fontes">{fontes.map(f=><article key={f.id}>
        <strong>{f.nome}</strong>
        <span className={`mf-situacao ${f.situacao === "alteracao_detectada" ? "mf-destaque" : ""}`}>
          {({nao_verificada:"Não verificada", referencia_inicial:"Referência inicial registrada", sem_alteracao:"Sem alteração detectada", alteracao_detectada:"Mudança para revisar", indisponivel:"Consulta indisponível", revisada:"Revisada pela contabilidade"})[f.situacao] || f.situacao}
        </span>
        <p><a href={f.url} target="_blank" rel="noreferrer">Abrir portal oficial</a> · Documentos vinculados: {f.quantidade_links} · Última consulta: {f.verificado_em ? new Date(f.verificado_em).toLocaleString("pt-BR") : "não realizada"}</p>
        {f.ultimo_erro && <p className="mf-erro-fonte">Atenção: {f.ultimo_erro}</p>}
        {f.situacao === "alteracao_detectada" && <div className="mf-acoes"><button disabled={ocupado} onClick={()=>executar(()=>requisitar(`/fontes-oficiais/${f.id}/confirmar`,{method:"POST"}))}>Marcar mudança da página como revisada</button></div>}
      </article>)}</div>
    </section>
    <section className="mf-fechamento">
      <h3>Assistente de fechamento fiscal mensal</h3>
      <p>Checklist interno de conferência. Marcar um item não envia declarações, não quita o DAS e não substitui o contador.</p>
      <label className="mf-competencia">Competência <input type="month" min="2000-01" max="2099-12" value={competencia} onChange={e=>setCompetencia(e.target.value || `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,"0")}`)}/></label>
      {fechamento && <>
        <p><strong>{fechamento.concluidos} de {fechamento.total}</strong> verificações concluídas para {competencia}</p>
        <div className="mf-checklist">{fechamento.itens.map(item=><article key={item.codigo}>
          <label className="mf-check-item"><input type="checkbox" checked={item.concluido} disabled={ocupado} onChange={e=>salvarCheck(item,e.target.checked)}/><span>{item.descricao}</span></label>
          <div className="mf-check-detalhe"><input type="text" maxLength="500" aria-label={`Observações: ${item.descricao}`} placeholder="Observação opcional" value={item.observacoes||""} onChange={e=>editarObservacao(item.codigo,e.target.value)}/><button disabled={ocupado} onClick={()=>salvarObservacao(item)}>Salvar nota</button></div>
        </article>)}</div>
        <button disabled={ocupado} type="button" onClick={exportarCsv}>Exportar checklist (CSV)</button>
      </>}
    </section>

  </div>;
}
