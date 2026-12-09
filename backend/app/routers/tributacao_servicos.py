"""Classification history: no automatic tax application or NFS-e issuance."""
from datetime import date, timedelta
from decimal import Decimal
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, model_validator
from sqlalchemy.orm import Session
from app.database import get_db
from app.models.servico import Servico
from app.models.tributacao_servico import TributacaoServico, AuditoriaTributacaoServico

router = APIRouter(prefix="/tributacao-servicos", tags=["Tributação por serviço"])

class PerfilFiscal(BaseModel):
    servico_id: int = Field(gt=0)
    vigencia_inicio: date
    vigencia_fim: date | None = None
    ctrib_nac: str | None = Field(default=None, pattern=r'^[0-9]{6} str | None = Field(default=None, max_length=30)
    codigo_servico_municipal: str | None = Field(default=None, max_length=40)
    cst_ibs_cbs: str | None = Field(default=None, max_length=20)
    cclass_trib: str | None = Field(default=None, max_length=30)
    aliquota_iss: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    aliquota_ibs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    aliquota_cbs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    reducao_ibs_cbs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    observacoes: str | None = Field(default=None, max_length=2000)
    validado_contador: bool = False

    @model_validator(mode="after")
    def validar_vigencia(self):
        if self.vigencia_fim and self.vigencia_fim < self.vigencia_inicio:
            raise ValueError("O fim da vigência não pode ser anterior ao início.")
        return self


def serializar(item):
    return {campo: (valor.isoformat() if hasattr(valor, "isoformat") else str(valor) if isinstance(valor, Decimal) else valor)
            for campo, valor in vars(item).items() if not campo.startswith("_")}

@router.get("")
def listar(servico_id: int | None = None, db: Session = Depends(get_db)):
    consulta = db.query(TributacaoServico)
    if servico_id is not None:
        consulta = consulta.filter(TributacaoServico.servico_id == servico_id)
    return [serializar(i) for i in consulta.order_by(TributacaoServico.servico_id, TributacaoServico.vigencia_inicio.desc(), TributacaoServico.id.desc()).all()]

@router.post("", status_code=201)
def registrar(dados: PerfilFiscal, request: Request, db: Session = Depends(get_db)):
    if not db.get(Servico, dados.servico_id):
        raise HTTPException(404, "Serviço não encontrado")
    # Um novo período pode encerrar a versão anterior, com auditoria.
    # Períodos históricos ou futuros já definidos nunca são sobrescritos.
    existentes = db.query(TributacaoServico).filter_by(servico_id=dados.servico_id).order_by(TributacaoServico.vigencia_inicio).all()
    novo_fim = dados.vigencia_fim or date.max
    encerrar = None
    for existente in existentes:
        fim = existente.vigencia_fim or date.max
        if dados.vigencia_inicio <= fim and existente.vigencia_inicio <= novo_fim:
            if (existente.vigencia_inicio < dados.vigencia_inicio and
                    existente.vigencia_fim is None and encerrar is None):
                encerrar = existente
            else:
                raise HTTPException(409, "Vigência sobreposta. Cadastre uma data posterior ao início da versão atual e sem conflito com outras versões.")
    if encerrar is not None:
        novo_fim_anterior = dados.vigencia_inicio - timedelta(days=1)
        db.add(AuditoriaTributacaoServico(
            perfil_id=encerrar.id, fim_anterior=encerrar.vigencia_fim,
            fim_novo=novo_fim_anterior, alterado_por=request.state.usuario_id))
        encerrar.vigencia_fim = novo_fim_anterior
    perfil = TributacaoServico(**dados.model_dump(), criado_por=request.state.usuario_id)
    db.add(perfil)
    db.commit()
    db.refresh(perfil)
    return serializar(perfil)
)
    nbs: str | None = Field(default=None, max_length=30)
    codigo_servico_municipal: str | None = Field(default=None, max_length=40)
    cst_ibs_cbs: str | None = Field(default=None, max_length=20)
    cclass_trib: str | None = Field(default=None, max_length=30)
    aliquota_iss: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    aliquota_ibs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    aliquota_cbs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    reducao_ibs_cbs: Decimal | None = Field(default=None, ge=0, le=100, decimal_places=4)
    observacoes: str | None = Field(default=None, max_length=2000)
    validado_contador: bool = False

    @model_validator(mode="after")
    def validar_vigencia(self):
        if self.vigencia_fim and self.vigencia_fim < self.vigencia_inicio:
            raise ValueError("O fim da vigência não pode ser anterior ao início.")
        return self


def serializar(item):
    return {campo: (valor.isoformat() if hasattr(valor, "isoformat") else str(valor) if isinstance(valor, Decimal) else valor)
            for campo, valor in vars(item).items() if not campo.startswith("_")}

@router.get("")
def listar(servico_id: int | None = None, db: Session = Depends(get_db)):
    consulta = db.query(TributacaoServico)
    if servico_id is not None:
        consulta = consulta.filter(TributacaoServico.servico_id == servico_id)
    return [serializar(i) for i in consulta.order_by(TributacaoServico.servico_id, TributacaoServico.vigencia_inicio.desc(), TributacaoServico.id.desc()).all()]

@router.post("", status_code=201)
def registrar(dados: PerfilFiscal, request: Request, db: Session = Depends(get_db)):
    if not db.get(Servico, dados.servico_id):
        raise HTTPException(404, "Serviço não encontrado")
    # Um novo período pode encerrar a versão anterior, com auditoria.
    # Períodos históricos ou futuros já definidos nunca são sobrescritos.
    existentes = db.query(TributacaoServico).filter_by(servico_id=dados.servico_id).order_by(TributacaoServico.vigencia_inicio).all()
    novo_fim = dados.vigencia_fim or date.max
    encerrar = None
    for existente in existentes:
        fim = existente.vigencia_fim or date.max
        if dados.vigencia_inicio <= fim and existente.vigencia_inicio <= novo_fim:
            if (existente.vigencia_inicio < dados.vigencia_inicio and
                    existente.vigencia_fim is None and encerrar is None):
                encerrar = existente
            else:
                raise HTTPException(409, "Vigência sobreposta. Cadastre uma data posterior ao início da versão atual e sem conflito com outras versões.")
    if encerrar is not None:
        novo_fim_anterior = dados.vigencia_inicio - timedelta(days=1)
        db.add(AuditoriaTributacaoServico(
            perfil_id=encerrar.id, fim_anterior=encerrar.vigencia_fim,
            fim_novo=novo_fim_anterior, alterado_por=request.state.usuario_id))
        encerrar.vigencia_fim = novo_fim_anterior
    perfil = TributacaoServico(**dados.model_dump(), criado_por=request.state.usuario_id)
    db.add(perfil)
    db.commit()
    db.refresh(perfil)
    return serializar(perfil)


class CodigoNacional(BaseModel):
    codigo: str = Field(pattern=r"^[0-9]{6}$")


@router.patch("/{perfil_id}/ctrib-nac")
def completar_codigo(perfil_id: int, dados: CodigoNacional, db: Session = Depends(get_db)):
    alterados = db.query(TributacaoServico).filter(
        TributacaoServico.id == perfil_id, TributacaoServico.ctrib_nac.is_(None)
    ).update({"ctrib_nac": dados.codigo, "validado_contador": False})
    if not alterados:
        raise HTTPException(409, "Versão inexistente ou já preenchida. Atualize a página.")
    db.commit()
    return {"codigo": dados.codigo}
