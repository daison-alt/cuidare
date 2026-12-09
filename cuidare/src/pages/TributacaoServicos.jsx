import { useEffect, useState } from "react";
import { API_URL } from "../config";
import "./TributacaoServicos.css";

const inicial = {
  servico_id: "", vigencia_inicio: "2027-01-01", vigencia_fim: "",
  nbs: "", codigo_servico_municipal: "", cst_ibs_cbs: "", cclass_trib: "",
  aliquota_iss: "", aliquota_ibs: "", aliquota_cbs: "", reducao_ibs_cbs: "",
  observacoes: "", validado_contador: false,
};
const campos = [
  ["nbs", "Código NBS"], ["codigo_servico_municipal", "Código municipal do serviço"],
  ["cst_ibs_cbs", "CST IBS/CBS"], ["cclass_trib", "cClassTrib"],
  ["aliquota_iss", "ISS (%)"], ["aliquota_ibs", "IBS (%)"],
  ["aliquota_cbs", "CBS (%)"], ["reducao_ibs_cbs", "Redução IBS/CBS (%)"],
];
const numericos = new Set(["aliquota_iss", "aliquota_ibs", "aliquota_cbs", "reducao_ibs_cbs"]);
const token = () => localStorage.getItem("cuidare_token");
const auth = () => ({ Authorization: `Bearer ${token()}` });

export default function TributacaoServicos() {
  const [servicos, setServicos] = useState([]);
  const [versoes, setVersoes] = useState([]);
  const [form, setForm] = useState(inicial);
  const [erro, setErro] = useState("");
  const [sucesso, setSucesso] = useState("");
  const [salvando, setSalvando] = useState(false);

  async function carregar() {
    try {
      const [rs, rv] = await Promise.all([
        fetch(`${API_URL}/servicos`, { headers: auth() }),
        fetch(`${API_URL}/tributacao-servicos`, { headers: auth() }),
      ]);
      if (!rs.ok || !rv.ok) throw new Error("Não foi possível consultar serviços ou perfis fiscais.");
      setServicos(await rs.json());
      setVersoes(await rv.json());
    } catch (e) { setErro(e.message); }
  }
  useEffect(() => { carregar(); }, []);
  function alterar(e) {
    const { name, value, type, checked } = e.target;
    setForm((a) => ({ ...a, [name]: type === "checkbox" ? checked : value }));
  }
  async function salvar(e) {
    e.preventDefault(); setErro(""); setSucesso(""); setSalvando(true);
    try {
      const dados = { ...form, servico_id: Number(form.servico_id),
        vigencia_fim: form.vigencia_fim || null };
      for (const nome of Object.keys(dados)) {
        if (numericos.has(nome)) dados[nome] = form[nome] === "" ? null : Number(form[nome].replace(",", "."));
        else if (["nbs", "codigo_servico_municipal", "cst_ibs_cbs", "cclass_trib", "observacoes"].includes(nome)) dados[nome] = form[nome].trim() || null;
      }
      const resposta = await fetch(`${API_URL}/tributacao-servicos`, {
        method: "POST", headers: { ...auth(), "Content-Type": "application/json" }, body: JSON.stringify(dados),
      });
      if (!resposta.ok) {
        const body = await resposta.json().catch(() => ({}));
        throw new Error(typeof body.detail === "string" ? body.detail : "Não foi possível salvar. Confira os campos e as permissões.");
      }
      setSucesso("Versão fiscal registrada com histórico. Não altera notas, preços ou impostos automaticamente.");
      setForm({ ...inicial, servico_id: form.servico_id });
      await carregar();
    } catch (e) { setErro(e.message); } finally { setSalvando(false); }
  }
  const nomeServico = (id) => servicos.find((s) => s.id === id)?.nome || `Serviço #${id}`;
  return (
    <section className="tributacao-servicos">
      <div className="tributacao-aviso">
        <strong>Cadastro técnico para revisão contábil</strong>
        <p>Não há cálculo automático do DAS, integração com NFS-e ou atualização automática de tabelas oficiais nesta versão. Não preencha alíquotas por estimativa: valide cada classificação com o contador.</p>
      </div>
      {erro && <p role="alert" className="tributacao-erro">{erro}</p>}
      {sucesso && <p role="status" className="tributacao-sucesso">{sucesso}</p>}
      <form className="tributacao-form" onSubmit={salvar}>
        <h3>Nova versão de enquadramento fiscal</h3>
        <div className="tributacao-grid">
          <label>Serviço<select name="servico_id" required value={form.servico_id} onChange={alterar}>
            <option value="">Selecione um serviço</option>
            {servicos.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
          </select></label>
          <label>Início da vigência<input type="date" required name="vigencia_inicio" value={form.vigencia_inicio} onChange={alterar}/></label>
          <label>Fim da vigência<input type="date" name="vigencia_fim" value={form.vigencia_fim} onChange={alterar}/></label>
          {campos.map(([nome, titulo]) => <label key={nome}>{titulo}
            <input name={nome} value={form[nome]} onChange={alterar} placeholder={numericos.has(nome) ? "Percentual, se aplicável" : "A confirmar com o contador"} inputMode={numericos.has(nome) ? "decimal" : "text"}/>
          </label>)}
          <label className="tributacao-largo">Observações e fundamentação<textarea name="observacoes" rows={3} value={form.observacoes} onChange={alterar} placeholder="Legislação, fonte, orientação contábil..."/></label>
          <label className="tributacao-check"><input type="checkbox" name="validado_contador" checked={form.validado_contador} onChange={alterar}/> Validado pela contabilidade</label>
        </div>
        <button disabled={salvando} type="submit">{salvando ? "Salvando..." : "Registrar versão fiscal"}</button>
      </form>
      <section className="tributacao-historico">
        <h3>Histórico de classificações</h3>
        {versoes.length === 0 ? <p>Nenhuma classificação cadastrada.</p> :
          <div className="tributacao-tabela"><table><thead><tr><th>Serviço</th><th>Vigência</th><th>NBS</th><th>CST</th><th>cClassTrib</th><th>Revisão</th></tr></thead><tbody>
            {versoes.map((v) => <tr key={v.id}><td>{nomeServico(v.servico_id)}</td><td>{v.vigencia_inicio} até {v.vigencia_fim || "indefinido"}</td><td>{v.nbs || "—"}</td><td>{v.cst_ibs_cbs || "—"}</td><td>{v.cclass_trib || "—"}</td><td>{v.validado_contador ? "Validado" : "Pendente"}</td></tr>)}
          </tbody></table></div>}
      </section>
    </section>
  );
}
