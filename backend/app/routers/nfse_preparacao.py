"""Pré-emissão fiscal: rascunhos locais sem envio ao Emissor Nacional.

IMPORTANTE: Nenhum endpoint neste módulo autoriza, numera, assina ou emite NFS-e.
"""
import re
import unicodedata
from app.models.paciente import Paciente
from datetime import date, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.configuracao_fiscal import ConfiguracaoFiscal
from app.models.modulo_fiscal import ParametroFiscal
from app.models.nfse_preparacao import NfsePreparacao
from app.models.servico import Servico
from app.models.tributacao_servico import TributacaoServico
from app.security.autorizacao import exigir_permissao

router = APIRouter(prefix="/nfse-preparacao", tags=["Pré-emissão NFS-e (sem autorização fiscal)"])


class RascunhoEntrada(BaseModel):
    servico_id: int = Field(gt=0)
    tomador_nome: str = Field(min_length=2, max_length=200)
    tomador_documento: str = Field(min_length=11, max_length=20)
    tomador_email: Optional[str] = Field(default=None, max_length=160)
    descricao: str = Field(min_length=3, max_length=2000)
    valor_centavos: int = Field(gt=0, le=100_000_000_00)
    competencia: date
    codigo_tributacao_nacional: str = Field(default="", max_length=20)
    observacoes: Optional[str] = Field(default=None, max_length=2000)

    @field_validator("tomador_documento")
    @classmethod
    def documento_numerico(cls, valor):
        so_digitos = re.sub(r"\D", "", valor)
        if len(so_digitos) not in (11, 14):
            raise ValueError("Informe CPF (11 dígitos) ou CNPJ (14 dígitos).")
        return so_digitos

    @field_validator("tomador_nome", "descricao")
    @classmethod
    def limpar_texto(cls, valor):
        return valor.strip()

    @field_validator("codigo_tributacao_nacional")
    @classmethod
    def codigo_nacional(cls, valor):
        codigo = re.sub(r"\D", "", valor or "")
        if codigo and len(codigo) != 6:
            raise ValueError("O código de tributação nacional deve possuir seis dígitos.")
        return codigo

    @field_validator("tomador_email")
    @classmethod
    def email_limpo(cls, valor):
        return valor.strip() or None if valor else None


def digitos(valor):
    return re.sub(r"\D", "", valor or "")


def documento_valido(documento):
    documento = digitos(documento)
    if len(documento) == 11:
        if len(set(documento)) == 1:
            return False
        numeros = list(map(int, documento))
        for tam in (9, 10):
            resto = sum(numeros[i] * (tam + 1 - i) for i in range(tam)) * 10 % 11
            if resto == 10:
                resto = 0
            if numeros[tam] != resto:
                return False
        return True
    if len(documento) == 14:
        if len(set(documento)) == 1:
            return False
        numeros = list(map(int, documento))
        for tam in (12, 13):
            pesos = ([5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] if tam == 12
                     else [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])
            resto = sum(numeros[i] * pesos[i] for i in range(tam)) % 11
            if numeros[tam] != (0 if resto < 2 else 11 - resto):
                return False
        return True
    return False


def perfil_vigente(db, servico_id, competencia):
    return (
        db.query(TributacaoServico)
        .filter(
            TributacaoServico.servico_id == servico_id,
            TributacaoServico.vigencia_inicio <= competencia,
            ((TributacaoServico.vigencia_fim.is_(None)) |
             (TributacaoServico.vigencia_fim >= competencia)),
        )
        .order_by(TributacaoServico.vigencia_inicio.desc(), TributacaoServico.id.desc())
        .first()
    )


def referencias(db):
    config = (db.query(ConfiguracaoFiscal)
              .filter(ConfiguracaoFiscal.ativo.is_(True))
              .order_by(ConfiguracaoFiscal.id.desc()).first())
    parametros = db.query(ParametroFiscal).first()
    servicos = db.query(Servico).filter(Servico.ativo.is_(True)).order_by(Servico.nome).all()
    empresa = {
        "razao_social": config.razao_social if config else "",
        "cnpj": config.cnpj if config else "",
        "inscricao_municipal": config.inscricao_municipal if config else "",
        "municipio": config.municipio if config else "Seberi",
        "uf": config.uf if config else "RS",
        "codigo_municipio": config.codigo_municipio if config else "",
        "regime": parametros.regime if parametros else "a_definir",
        "ambiente_planejado": parametros.nfse_ambiente if parametros else "homologacao",
        "emissao_integrada": False,
    }
    return empresa, servicos


def pendencias(db, registro, empresa):
    alertas = []
    servico = db.get(Servico, registro.servico_id)
    if not servico or not servico.ativo:
        alertas.append("Serviço não está ativo no cadastro.")
    if not empresa["razao_social"]:
        alertas.append("Razão social da clínica não cadastrada.")
    if not documento_valido(empresa["cnpj"]):
        alertas.append("CNPJ do prestador não cadastrado ou inválido.")
    if not empresa["codigo_municipio"] or not re.fullmatch(r"\d{7}", str(empresa["codigo_municipio"])):
        alertas.append("Informe o código IBGE de sete dígitos do município na Gestão Fiscal.")
    if empresa["regime"] != "simples_nacional":
        alertas.append("Confirmar regime tributário da empresa com a contabilidade.")
    if not documento_valido(registro.tomador_documento):
        alertas.append("CPF/CNPJ do tomador inválido.")
    if not re.fullmatch(r"\d{6}", registro.codigo_tributacao_nacional or ""):
        alertas.append("Código nacional do serviço (cTribNac) ainda não informado.")
    perfil = perfil_vigente(db, registro.servico_id, registro.competencia)
    if not perfil:
        alertas.append("Sem perfil tributário vigente na competência.")
    else:
        if not perfil.validado_contador:
            alertas.append("Perfil tributário ainda não validado pelo contador.")
        if not perfil.nbs:
            alertas.append("NBS não informado no perfil fiscal do serviço.")
    if registro.status == "conferido" and (not perfil or registro.perfil_conferido_id != perfil.id):
        alertas.append("O perfil tributário foi alterado desde a conferência; revisar o rascunho.")
    return alertas, perfil, servico


def exibir(db, row, empresa):
    erros, perfil, servico = pendencias(db, row, empresa)
    return {
        "id": row.id,
        "servico_id": row.servico_id,
        "servico_nome": servico.nome if servico else "Serviço indisponível",
        "tomador_nome": row.tomador_nome,
        "tomador_documento": row.tomador_documento,
        "tomador_email": row.tomador_email,
        "descricao": row.descricao,
        "valor_centavos": row.valor_centavos,
        "competencia": row.competencia.isoformat(),
        "codigo_tributacao_nacional": row.codigo_tributacao_nacional,
        "observacoes": row.observacoes,
        "nbs": perfil.nbs if perfil else "",
        "codigo_municipal": perfil.codigo_servico_municipal if perfil else "",
        "perfil_tributario_id": perfil.id if perfil else None,
        "perfil_validado": bool(perfil and perfil.validado_contador),
        "status": row.status,
        "pendencias": erros,
        "pronto_para_conferencia": not erros,
        "criado_em": row.criado_em.isoformat() if row.criado_em else None,
        "conferido_em": row.conferido_em.isoformat() if row.conferido_em else None,
        "aviso": "Rascunho interno. Não é nota fiscal, DPS, XML fiscal ou autorização de emissão.",
    }


class BuscaTomador(BaseModel):
    nome: str = Field(min_length=2, max_length=200)


@router.post("/buscar-tomadores")
def buscar_tomadores(busca: BuscaTomador, db: Session = Depends(get_db),
                     usuario=Depends(exigir_permissao("gestao_fiscal.visualizar"))):
    def normalizar(txt):
        return "".join(c for c in unicodedata.normalize("NFD", txt.casefold().strip())
                       if not unicodedata.combining(c))
    inicio = normalizar(busca.nome)
    if len(inicio) < 2:
        return []
    itens = []
    for pid, nome in db.query(Paciente.id, Paciente.nome).filter(
            Paciente.ativo.is_(True)).order_by(Paciente.nome, Paciente.id).yield_per(100):
        if normalizar(nome).startswith(inicio):
            itens.append({"id": pid, "nome": nome})
            if len(itens) == 10:
                break
    return itens


@router.get("/tomadores/{paciente_id}")
def dados_tomador(paciente_id: int, db: Session = Depends(get_db),
                  usuario=Depends(exigir_permissao("gestao_fiscal.visualizar"))):
    p = db.get(Paciente, paciente_id)
    if not p or not p.ativo:
        raise HTTPException(404, "Paciente indisponível.")
    return {"nome": p.nome, "documento": p.cpf or getattr(p, "cnpj", None) or "", "email": p.email or ""}


@router.get("/referencias")
def consultar_referencias(db: Session = Depends(get_db),
                           usuario=Depends(exigir_permissao("gestao_fiscal.visualizar"))):
    empresa, servicos = referencias(db)
    return {
        "empresa": empresa,
        "perfis": [{"id": p.servico_id, "inicio": p.vigencia_inicio, "fim": p.vigencia_fim, "codigo": p.ctrib_nac} for p in db.query(TributacaoServico).order_by(TributacaoServico.vigencia_inicio.desc(), TributacaoServico.id.desc())],
        "servicos": [{"id": s.id, "nome": s.nome, "descricao": s.descricao, "valor_cadastro": s.valor} for s in servicos],
        "portal_emissor": "https://www.nfse.gov.br/EmissorNacional",
    }


@router.get("/rascunhos")
def listar_rascunhos(db: Session = Depends(get_db),
                    usuario=Depends(exigir_permissao("gestao_fiscal.visualizar"))):
    empresa, _ = referencias(db)
    itens = db.query(NfsePreparacao).order_by(NfsePreparacao.id.desc()).limit(100).all()
    return [exibir(db, x, empresa) for x in itens]


@router.post("/rascunhos", status_code=201)
def criar_rascunho(dados: RascunhoEntrada, request: Request, db: Session = Depends(get_db),
                   usuario=Depends(exigir_permissao("gestao_fiscal.criar"))):
    servico = db.get(Servico, dados.servico_id)
    if not servico or not servico.ativo:
        raise HTTPException(422, "Selecione um serviço ativo.")
    row = NfsePreparacao(**dados.model_dump(), criado_por=request.state.usuario_id,
                         atualizado_por=request.state.usuario_id)
    db.add(row)
    db.commit()
    db.refresh(row)
    empresa, _ = referencias(db)
    return exibir(db, row, empresa)


@router.put("/rascunhos/{rascunho_id}")
def editar_rascunho(rascunho_id: int, dados: RascunhoEntrada, request: Request,
                   db: Session = Depends(get_db), usuario=Depends(exigir_permissao("gestao_fiscal.editar"))):
    row = db.get(NfsePreparacao, rascunho_id)
    if not row:
        raise HTTPException(404, "Rascunho não encontrado.")
    servico = db.get(Servico, dados.servico_id)
    if not servico or not servico.ativo:
        raise HTTPException(422, "Selecione um serviço ativo.")
    for campo, valor in dados.model_dump().items():
        setattr(row, campo, valor)
    row.status = "rascunho"
    row.perfil_conferido_id = None
    row.conferido_por = None
    row.conferido_em = None
    row.atualizado_por = request.state.usuario_id
    row.atualizado_em = datetime.utcnow()
    db.commit()
    db.refresh(row)
    empresa, _ = referencias(db)
    return exibir(db, row, empresa)


@router.post("/rascunhos/{rascunho_id}/conferir")
def conferir_rascunho(rascunho_id: int, request: Request, db: Session = Depends(get_db),
                     usuario=Depends(exigir_permissao("gestao_fiscal.editar"))):
    row = db.get(NfsePreparacao, rascunho_id)
    if not row:
        raise HTTPException(404, "Rascunho não encontrado.")
    empresa, _ = referencias(db)
    problemas, perfil, _ = pendencias(db, row, empresa)
    if problemas:
        raise HTTPException(422, detail="Pendências: " + " | ".join(problemas))
    row.status = "conferido"
    row.perfil_conferido_id = perfil.id
    row.conferido_por = request.state.usuario_id
    row.conferido_em = datetime.utcnow()
    db.commit()
    db.refresh(row)
    return exibir(db, row, empresa)
