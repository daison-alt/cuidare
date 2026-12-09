"""Gestão de parâmetros e revisão de fontes fiscais. Não emite NFS-e nem atualiza tabelas automaticamente."""
from datetime import datetime, date, timedelta
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request as UrlRequest, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError, URLError
import hashlib, csv, io, re
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.modulo_fiscal import (ParametroFiscal, RevisaoTabelaFiscal, FonteOficialFiscal, HistoricoFonteOficial, FechamentoFiscalChecklist)
from app.models.servico import Servico
from app.models.tributacao_servico import TributacaoServico

router = APIRouter(prefix="/modulo-fiscal", tags=["Módulo Fiscal"])

class Parametros(BaseModel):
    porte: str = "ME"
    regime: str = "simples_nacional"
    ibs_cbs_modalidade: str = "a_definir"
    nfse_ambiente: str = "homologacao"
    observacoes_contador: str | None = Field(default=None, max_length=4000)

class Revisao(BaseModel):
    tabela: str
    versao: str = Field(min_length=1, max_length=100)
    fonte_url: str = Field(min_length=10, max_length=500)
    resumo: str = Field(min_length=5, max_length=4000)

class Decisao(BaseModel):
    status: str

def validar_parametros(p):
    if p.porte not in {"ME", "EPP"} or p.regime not in {"simples_nacional", "lucro_presumido", "lucro_real"}:
        raise HTTPException(422, "Porte ou regime inválido")
    if p.ibs_cbs_modalidade not in {"a_definir", "simples", "regular"} or p.nfse_ambiente not in {"homologacao", "producao"}:
        raise HTTPException(422, "Modalidade ou ambiente inválido")

def serialize(o):
    return {k: v.isoformat() if isinstance(v, datetime) else v for k,v in vars(o).items() if not k.startswith("_")}

@router.get("/parametros")
def parametros(db: Session = Depends(get_db)):
    row = db.query(ParametroFiscal).first()
    return serialize(row) if row else {**Parametros().model_dump(), "nfse_habilitada": False}

@router.put("/parametros")
def salvar(dados: Parametros, request: Request, db: Session = Depends(get_db)):
    validar_parametros(dados)
    row = db.query(ParametroFiscal).first()
    if not row:
        row = ParametroFiscal()
        db.add(row)
    for chave, valor in dados.model_dump().items():
        setattr(row, chave, valor)
    row.nfse_habilitada = False  # habilitação somente em integração validada, nunca por este formulário
    row.atualizado_por = request.state.usuario_id
    row.atualizado_em = datetime.utcnow()
    db.commit(); db.refresh(row)
    return serialize(row)

@router.get("/revisoes")
def listar(db: Session = Depends(get_db)):
    return [serialize(r) for r in db.query(RevisaoTabelaFiscal).order_by(RevisaoTabelaFiscal.id.desc()).limit(200).all()]

@router.post("/revisoes", status_code=201)
def cadastrar(dados: Revisao, request: Request, db: Session = Depends(get_db)):
    if dados.tabela not in {"NBS", "CST", "cClassTrib", "NFS-e", "Outras"}:
        raise HTTPException(422, "Tabela inválida")
    if not dados.fonte_url.startswith("https://"):
        raise HTTPException(422, "Use endereço HTTPS de fonte verificável")
    r = RevisaoTabelaFiscal(**dados.model_dump(), criado_por=request.state.usuario_id)
    db.add(r); db.commit(); db.refresh(r)
    return serialize(r)

@router.post("/revisoes/{revisao_id}/decisao")
def decidir(revisao_id: int, dados: Decisao, request: Request, db: Session = Depends(get_db)):
    if dados.status not in {"aprovada", "rejeitada"}:
        raise HTTPException(422, "Decisão inválida")
    r = db.get(RevisaoTabelaFiscal, revisao_id)
    if not r: raise HTTPException(404, "Revisão não encontrada")
    if r.status != "pendente": raise HTTPException(409, "Revisão já decidida")
    r.status = dados.status
    r.revisado_por = request.state.usuario_id
    r.revisado_em = datetime.utcnow()
    db.commit(); db.refresh(r)
    return serialize(r)


@router.get("/pendencias")
def pendencias(db: Session = Depends(get_db)):
    """Leitura de inconsistências cadastrais. Não realiza apuração nem altera dados."""
    hoje = date.today()
    servicos = db.query(Servico).filter(Servico.ativo.is_(True)).order_by(Servico.nome).all()
    perfis = db.query(TributacaoServico).order_by(TributacaoServico.vigencia_inicio.desc(), TributacaoServico.id.desc()).all()
    por_servico = {}
    for perfil in perfis:
        por_servico.setdefault(perfil.servico_id, []).append(perfil)
    itens = []
    for servico in servicos:
        atuais = [p for p in por_servico.get(servico.id, [])
                  if p.vigencia_inicio <= hoje and (p.vigencia_fim is None or p.vigencia_fim >= hoje)]
        if not atuais:
            itens.append({"servico_id":servico.id,"servico":servico.nome,"tipo":"sem_regra_vigente", "descricao":"Nenhum perfil tributário vigente nesta data."})
            continue
        perfil = atuais[0]
        if not perfil.validado_contador:
            itens.append({"servico_id":servico.id,"servico":servico.nome,"tipo":"sem_validacao", "descricao":"Perfil vigente ainda não validado pela contabilidade."})
        faltando = [rotulo for rotulo, valor in (("NBS",perfil.nbs),("Código municipal",perfil.codigo_servico_municipal),("CST IBS/CBS",perfil.cst_ibs_cbs),("cClassTrib",perfil.cclass_trib)) if not str(valor or "").strip()]
        if faltando:
            itens.append({"servico_id":servico.id,"servico":servico.nome,"tipo":"campos_pendentes", "descricao":"Verificar: " + ", ".join(faltando) + "."})
        if perfil.vigencia_fim and hoje <= perfil.vigencia_fim <= hoje + timedelta(days=30):
            itens.append({"servico_id":servico.id,"servico":servico.nome,"tipo":"vigencia_proxima", "descricao":"Regra termina em " + perfil.vigencia_fim.strftime("%d/%m/%Y") + "."})
    revisoes = db.query(RevisaoTabelaFiscal).filter(RevisaoTabelaFiscal.status == "pendente").count()
    return {"data_referencia":hoje.isoformat(),"servicos_ativos":len(servicos),"pendencias_servicos":len(itens),"revisoes_pendentes":revisoes,"itens":itens}


# CUIDARE_FISCAL_FASE2D - Monitoramento conservador de fontes oficiais.
# Enderecos sao fixos: nenhum URL informado pelo usuario e requisitado pelo backend.
FONTES_OFICIAIS = (
    {"id": "nbs_mdic", "nome": "NBS — classificação de serviços", "url": "https://www.gov.br/mdic/pt-br/assuntos/sdic/comercio-e-servicos/nbs-nomenclatura-brasileira-de-servicos"},
    {"id": "nfse_documentos", "nome": "NFS-e Nacional — documentação atual", "url": "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/documentacao-atual"},
    {"id": "nfse_correlacao", "nome": "NFS-e Nacional — tabelas RTC", "url": "https://www.gov.br/nfse/pt-br/biblioteca/documentacao-tecnica/rtc"},
    {"id": "cst_cclass", "nome": "CST e cClassTrib — SVRS", "url": "https://dfe-portal.svrs.rs.gov.br/DFE/TabelaClassificacaoTributaria"},
)
FONTES_MAPA = {x["id"]: x for x in FONTES_OFICIAIS}
HOSTS_OFICIAIS = {"www.gov.br", "gov.br", "dfe-portal.svrs.rs.gov.br"}


class RedirectSeguro(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        parsed = urlparse(newurl)
        if parsed.scheme != "https" or parsed.hostname not in HOSTS_OFICIAIS:
            raise ValueError("A fonte redirecionou para dominio nao autorizado")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


class LinksDocumento(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.url_atual = None
        self.label = []

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.url_atual = dict(attrs).get("href", "")
            self.label = []

    def handle_data(self, data):
        if self.url_atual is not None:
            self.label.append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.url_atual is not None:
            self.links.append((self.url_atual, " ".join(self.label)))
            self.url_atual = None
            self.label = []


def ler_fonte_oficial(definicao):
    """Fingerprint of relevant visible document links, not imported tax data.

    A changed fingerprint means a page requires human review, NOT changed tax rates.
    """
    url = definicao["url"]
    opener = build_opener(RedirectSeguro())
    pedido = UrlRequest(url, headers={"User-Agent": "CuidareFiscal/2D (verificacao de links publicos)", "Accept": "text/html"})
    with opener.open(pedido, timeout=8) as resp:
        final = urlparse(resp.geturl())
        if final.scheme != "https" or final.hostname not in HOSTS_OFICIAIS:
            raise ValueError("Endereco final nao autorizado")
        ctype = resp.headers.get("Content-Type", "").lower()
        if "text/html" not in ctype and "application/xhtml+xml" not in ctype:
            raise ValueError("Fonte nao retornou pagina HTML")
        corpo = resp.read(900001)
    if len(corpo) > 900000:
        raise ValueError("Fonte ultrapassou limite seguro de leitura")
    parser = LinksDocumento()
    parser.feed(corpo.decode("utf-8", errors="replace"))
    documentos = set()
    for href, label in parser.links:
        link = urljoin(url, str(href or ""))
        parsed = urlparse(link)
        if parsed.scheme != "https" or parsed.hostname not in HOSTS_OFICIAIS:
            continue
        titulo = " ".join(str(label).split()).lower()[:200]
        endereco = parsed.path.lower()
        if not (re.search(r"\.(?:pdf|xlsx|xls|csv|xml|zip)(?:$|/)", endereco)
                or (re.search(r"nbs|cclasstrib|classificacao|anexo|nota.tecnica|tabela|documenta", titulo + " " + endereco)
                    and parsed.path != urlparse(url).path)):
            continue
        documentos.add((parsed.scheme + "://" + parsed.netloc + parsed.path).lower() + "|" + titulo)
    if len(documentos) < 2:
        raise ValueError("Pagina sem lista estavel de documentos; verificar manualmente no portal")
    registro = "\n".join(sorted(documentos))
    return {"hash": hashlib.sha256(registro.encode("utf-8")).hexdigest(), "itens": len(documentos)}


def resposta_fonte(dados, row):
    return {**dados,
            "situacao": row.situacao if row else "nao_verificada",
            "quantidade_links": row.quantidade_links if row else 0,
            "verificado_em": row.verificado_em.isoformat() if row and row.verificado_em else None,
            "revisado_em": row.revisado_em.isoformat() if row and row.revisado_em else None,
            "ultimo_erro": row.ultimo_erro if row else None}


@router.get("/fontes-oficiais")
def listar_fontes(db: Session = Depends(get_db)):
    rows = {x.id: x for x in db.query(FonteOficialFiscal).all()}
    return [resposta_fonte(x, rows.get(x["id"])) for x in FONTES_OFICIAIS]


@router.post("/fontes-oficiais/verificar")
def verificar_fontes(request: Request, db: Session = Depends(get_db)):
    # Verificacao manual sob demanda, sem importacao de codigos, custos ou classificacoes.
    with ThreadPoolExecutor(max_workers=4) as pool:
        resultados = list(pool.map(_resultado_consulta, FONTES_OFICIAIS))
    agora = datetime.utcnow()
    for definicao, leitura, erro in resultados:
        row = db.get(FonteOficialFiscal, definicao["id"])
        if row is None:
            row = FonteOficialFiscal(id=definicao["id"])
            db.add(row)
        row.verificado_em = agora
        if erro:
            row.ultimo_erro = str(erro)[:350]
            # Nao perder alerta anterior por falha temporaria de acesso.
            if row.situacao != "alteracao_detectada":
                row.situacao = "indisponivel"
            continue
        row.ultimo_erro = None
        observado_antes = row.hash_observado
        row.hash_observado = leitura["hash"]
        row.quantidade_links = leitura["itens"]
        if not row.hash_referencia:
            row.hash_referencia = leitura["hash"]
            row.situacao = "referencia_inicial"
            db.add(HistoricoFonteOficial(fonte_id=row.id, acao="referencia_inicial", hash_novo=leitura["hash"], usuario_id=request.state.usuario_id))
        elif row.hash_referencia != leitura["hash"]:
            if row.situacao != "alteracao_detectada" or observado_antes != leitura["hash"]:
                db.add(HistoricoFonteOficial(fonte_id=row.id, acao="alteracao_detectada", hash_anterior=row.hash_referencia, hash_novo=leitura["hash"], usuario_id=request.state.usuario_id))
            row.situacao = "alteracao_detectada"
        else:
            row.situacao = "sem_alteracao"
    db.commit()
    return listar_fontes(db)


def _resultado_consulta(definicao):
    try:
        return (definicao, ler_fonte_oficial(definicao), None)
    except (HTTPError, URLError, TimeoutError, OSError, ValueError, UnicodeError) as exc:
        return (definicao, None, str(exc)[:350])
    except Exception:
        return (definicao, None, "Nao foi possivel consultar esta fonte")


@router.post("/fontes-oficiais/{fonte_id}/confirmar")
def confirmar_fonte(fonte_id: str, request: Request, db: Session = Depends(get_db)):
    if fonte_id not in FONTES_MAPA:
        raise HTTPException(404, "Fonte desconhecida")
    row = db.get(FonteOficialFiscal, fonte_id)
    if not row or row.situacao != "alteracao_detectada" or not row.hash_observado:
        raise HTTPException(409, "Nenhuma alteracao pendente de revisao")
    anterior = row.hash_referencia
    row.hash_referencia = row.hash_observado
    row.situacao = "revisada"
    row.revisado_em = datetime.utcnow()
    row.revisado_por = request.state.usuario_id
    db.add(HistoricoFonteOficial(fonte_id=fonte_id, acao="revisada", hash_anterior=anterior, hash_novo=row.hash_observado, usuario_id=request.state.usuario_id))
    db.commit()
    return {"ok": True, "mensagem": "Mudanca da pagina marcada como revisada. Nenhum codigo ou tributo foi atualizado."}


ITENS_FECHAMENTO = (
    ("receitas", "Conferir receitas do mes"),
    ("recibos", "Conferir recibos e notas emitidas"),
    ("financeiro", "Conferir caixa e conciliacao de pagamentos"),
    ("servicos", "Revisar pendencias de classificacao fiscal dos servicos"),
    ("documentos", "Organizar documentos para a contabilidade"),
    ("envio", "Confirmar envio de documentos ao contador"),
    ("das", "Arquivar comprovante do DAS, quando aplicavel"),
)
ITENS_FECHAMENTO_MAPA = dict(ITENS_FECHAMENTO)


class CheckFechamento(BaseModel):
    concluido: bool
    observacoes: str = Field(default="", max_length=500)


def validar_competencia(competencia: str):
    if not re.fullmatch(r"20[0-9]{2}-(0[1-9]|1[0-2])", competencia):
        raise HTTPException(422, "Competencia deve ser AAAA-MM, por exemplo 2027-01")


def obter_checklist(db, competencia):
    existentes = {r.codigo: r for r in db.query(FechamentoFiscalChecklist).filter_by(competencia=competencia).all()}
    itens = []
    for codigo, descricao in ITENS_FECHAMENTO:
        reg = existentes.get(codigo)
        itens.append({"codigo": codigo, "descricao": descricao, "concluido": bool(reg.concluido) if reg else False,
                      "observacoes": reg.observacoes if reg else "",
                      "atualizado_em": reg.atualizado_em.isoformat() if reg and reg.atualizado_em else None})
    return {"competencia": competencia, "concluidos": sum(bool(i["concluido"]) for i in itens), "total": len(itens), "itens": itens}


@router.get("/fechamentos/{competencia}")
def ler_fechamento(competencia: str, db: Session = Depends(get_db)):
    validar_competencia(competencia)
    return obter_checklist(db, competencia)


@router.put("/fechamentos/{competencia}/itens/{codigo}")
def editar_fechamento(competencia: str, codigo: str, dados: CheckFechamento, request: Request, db: Session = Depends(get_db)):
    validar_competencia(competencia)
    if codigo not in ITENS_FECHAMENTO_MAPA:
        raise HTTPException(404, "Item desconhecido")
    reg = db.query(FechamentoFiscalChecklist).filter_by(competencia=competencia, codigo=codigo).first()
    if not reg:
        reg = FechamentoFiscalChecklist(competencia=competencia, codigo=codigo)
        db.add(reg)
    reg.concluido = dados.concluido
    reg.observacoes = dados.observacoes
    reg.atualizado_por = request.state.usuario_id
    reg.atualizado_em = datetime.utcnow()
    db.commit()
    return obter_checklist(db, competencia)


def seguro_csv(value):
    texto = str(value or "")
    if texto.lstrip().startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + texto
    return texto


@router.get("/fechamentos/{competencia}/csv")
def exportar_fechamento(competencia: str, db: Session = Depends(get_db)):
    validar_competencia(competencia)
    dados = obter_checklist(db, competencia)
    saida = io.StringIO()
    writer = csv.writer(saida, delimiter=";")
    writer.writerow(["Competencia", "Item", "Situacao", "Observacoes", "Atualizado_em"])
    for x in dados["itens"]:
        writer.writerow([competencia, seguro_csv(x["descricao"]), "Conferido" if x["concluido"] else "Pendente", seguro_csv(x["observacoes"]), x["atualizado_em"] or ""])
    conteudo = "\ufeff" + saida.getvalue()
    return Response(content=conteudo, media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="cuidare_fechamento_{competencia}.csv"'})
