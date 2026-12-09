import { useEffect, useMemo, useState } from "react";
import { API_URL } from "../config";
import "./InteligenciaFiscal.css";

const numero = (v) => { const n = Number(String(v ?? "").replace(",", ".")); return Number.isFinite(n) ? n : 0; };
const moeda = (v) => new Intl.NumberFormat("pt-BR", {style:"currency",currency:"BRL"}).format(v);
const percentual = (v) => `${(v * 100).toFixed(2).replace(".", ",")}%`;
const hoje = () => new Date().toISOString().slice(0,10);
const auth = () => ({Authorization: `Bearer ${localStorage.getItem("cuidare_token")}`});
export default function InteligenciaFiscal() {
  const [servicos,setServicos] = useState([]);
  const [perfis,setPerfis] = useState([]);
  const [erro,setErro] = useState("");
  const [servico,setServico] = useState("");
  const [data,setData] = useState(hoje());
  const [valor,setValor] = useState("250");
  const [rbt12,setRbt12] = useState("");
  const [folha12,setFolha12] = useState("");
  const [cbs,setCbs] = useState("");
  const [ibs,setIbs] = useState("");
  const [reducao,setReducao] = useState("");
  useEffect(() => {
    let ativo = true;
    Promise.all([
      fetch(`${API_URL}/servicos`,{headers:auth()}),
      fetch(`${API_URL}/tributacao-servicos`,{headers:auth()})
    ]).then(async ([a,b])=>{
      if(!a.ok||!b.ok) throw new Error("Não foi possível consultar os serviços e os perfis fiscais.");
      const sa=await a.json(),pb=await b.json();
      if(ativo){setServicos(Array.isArray(sa)?sa:[]);setPerfis(Array.isArray(pb)?pb:[]);}
    }).catch(e=>{if(ativo)setErro(e.message)});
    return ()=>{ativo=false};
  },[]);
  const perfil = useMemo(()=>perfis.filter(p=>String(p.servico_id)===String(servico) && p.vigencia_inicio<=data && (!p.vigencia_fim||p.vigencia_fim>=data)).sort((a,b)=>b.vigencia_inicio.localeCompare(a.vigencia_inicio))[0], [perfis,servico,data]);
  const fator = numero(rbt12)>0 ? numero(folha12)/numero(rbt12) : null;
  const reducaoEfetiva = Math.min(100,Math.max(0,numero(reducao)))/100;
  const baseCalculo = Math.max(0,numero(valor));
  const valorCbs = baseCalculo*numero(cbs)/100*(1-reducaoEfetiva);
  const valorIbs = baseCalculo*numero(ibs)/100*(1-reducaoEfetiva);
  const valido = [valor,cbs,ibs,reducao].every(v=>v!==""&&Number.isFinite(Number(String(v).replace(",",".")))) && numero(cbs)>=0 && numero(ibs)>=0 && numero(reducao)>=0 && numero(reducao)<=100 && numero(valor)>=0;
  function usarPerfil(){if(!perfil)return;setCbs(perfil.aliquota_cbs??"");setIbs(perfil.aliquota_ibs??"");setReducao(perfil.reducao_ibs_cbs??"");}
  return <div className="inteligencia-fiscal">
    <div className="if-aviso"><strong>Ferramentas de apoio à contabilidade — não são apuração fiscal oficial</strong><p>Os cálculos abaixo são estimativas matemáticas isoladas. Não calculam DAS/PGDAS-D, retenções, créditos, regras de transição, tributos por dentro ou a efetiva opção de IBS/CBS no Simples. Nenhum resultado altera preços, documentos ou lançamentos.</p></div>
    {erro && <p role="alert" className="if-erro">{erro}</p>}
    <section className="if-card"><h3>Fator R — indicador de enquadramento</h3><p>Informe os valores dos últimos 12 meses, conforme critérios que o contador confirmar. O indicador de 28% não determina sozinho o anexo aplicável.</p>
      <div className="if-grid"><label>Receita bruta dos últimos 12 meses (R$)<input inputMode="decimal" value={rbt12} onChange={e=>setRbt12(e.target.value)} placeholder="Ex.: 120000"/></label><label>Folha elegível dos últimos 12 meses (R$)<input inputMode="decimal" value={folha12} onChange={e=>setFolha12(e.target.value)} placeholder="Ex.: 36000"/></label></div>
      <p className="if-resultado">{fator===null ? "Preencha a receita para calcular." : numero(folha12)<0||numero(rbt12)<=0 ? "Verifique os valores informados." : <>Fator R estimado: <strong>{percentual(fator)}</strong> — {fator>=0.28 ? "atinge o parâmetro numérico de 28%; conferir enquadramento e período." : "abaixo de 28%; conferir enquadramento e período."}</>}</p>
    </section>
    <section className="if-card"><h3>Simulação isolada de IBS e CBS</h3><p>Utilize apenas alíquotas informadas ou confirmadas pela contabilidade. As alíquotas do cadastro não são aplicadas automaticamente: é preciso clicar em “Usar valores do perfil”.</p>
      <div className="if-grid">
        <label>Serviço<select value={servico} onChange={e=>{setServico(e.target.value);setCbs("");setIbs("");setReducao("");}}><option value="">Selecione</option>{servicos.map(s=><option key={s.id} value={s.id}>{s.nome}</option>)}</select></label>
        <label>Data de referência<input type="date" value={data} onChange={e=>setData(e.target.value)}/></label>
        <label>Valor do atendimento (R$)<input inputMode="decimal" value={valor} onChange={e=>setValor(e.target.value)}/></label>
        <label>CBS (%)<input inputMode="decimal" value={cbs} onChange={e=>setCbs(e.target.value)} placeholder="Informar"/></label>
        <label>IBS (%)<input inputMode="decimal" value={ibs} onChange={e=>setIbs(e.target.value)} placeholder="Informar"/></label>
        <label>Redução das alíquotas (%)<input inputMode="decimal" value={reducao} onChange={e=>setReducao(e.target.value)} placeholder="Informar"/></label>
      </div>
      <div className="if-perfil"><span>{!servico ? "Selecione um serviço." : perfil ? `Perfil vigente desde ${perfil.vigencia_inicio} — ${perfil.validado_contador ? "marcado como validado" : "pendente de validação"}` : "Nenhum perfil fiscal vigente nessa data."}</span><button type="button" disabled={!perfil} onClick={usarPerfil}>Usar valores do perfil</button></div>
      {valido ? <div className="if-resultado"><p>CBS ilustrativa: <strong>{moeda(valorCbs)}</strong></p><p>IBS ilustrativo: <strong>{moeda(valorIbs)}</strong></p><p>Total matemático: <strong>{moeda(valorCbs+valorIbs)}</strong></p></div> : <p className="if-resultado">Preencha valor, CBS, IBS e redução com números válidos para simular.</p>}
    </section>
    <section className="if-card"><h3>Fontes e atualização de tabelas</h3><p>Para evitar importar classificações incorretas, a sincronização automática ainda não está habilitada. O contador deve consultar a versão vigente e cadastrar novas versões em “Tributação por serviço”.</p><ul><li><a href="https://www.gov.br/nfse/pt-br" target="_blank" rel="noreferrer">Portal Nacional da NFS-e</a></li><li><a href="https://www.gov.br/receitafederal/pt-br/assuntos/reforma-tributaria" target="_blank" rel="noreferrer">Reforma Tributária — Receita Federal</a></li><li><a href="https://www.gov.br/receitafederal/pt-br/assuntos/simples-nacional" target="_blank" rel="noreferrer">Simples Nacional — Receita Federal</a></li></ul><p className="if-nota">Próxima integração: importação de tabelas oficiais versionadas, comparação de mudanças e aprovação pelo contador antes de ativar.</p></section>
  </div>;
}
