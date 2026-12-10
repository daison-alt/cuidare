"""Versioned, accountant-reviewed service tax classifications (not tax assessment)."""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Date, DateTime, ForeignKey, Text, Boolean, Numeric
from app.database import Base

class TributacaoServico(Base):
    __tablename__ = "tributacao_servico_versoes"
    id = Column(Integer, primary_key=True)
    servico_id = Column(Integer, ForeignKey("servicos.id"), nullable=False, index=True)
    vigencia_inicio = Column(Date, nullable=False)
    vigencia_fim = Column(Date, nullable=True)
    ctrib_nac = Column(String(6), nullable=True)
    nbs = Column(String(30), nullable=True)
    codigo_servico_municipal = Column(String(40), nullable=True)
    cst_ibs_cbs = Column(String(20), nullable=True)
    cclass_trib = Column(String(30), nullable=True)
    aliquota_iss = Column(Numeric(8, 4), nullable=True)
    aliquota_ibs = Column(Numeric(8, 4), nullable=True)
    aliquota_cbs = Column(Numeric(8, 4), nullable=True)
    reducao_ibs_cbs = Column(Numeric(8, 4), nullable=True)
    observacoes = Column(Text, nullable=True)
    validado_contador = Column(Boolean, nullable=False, default=False)
    criado_por = Column(Integer, nullable=False)
    criado_em = Column(DateTime, nullable=False, default=datetime.utcnow)

class AuditoriaTributacaoServico(Base):
    __tablename__ = "auditoria_tributacao_servico"
    id = Column(Integer, primary_key=True)
    perfil_id = Column(Integer, ForeignKey("tributacao_servico_versoes.id"), nullable=False)
    fim_anterior = Column(Date, nullable=True)
    fim_novo = Column(Date, nullable=False)
    alterado_por = Column(Integer, nullable=False)
    alterado_em = Column(DateTime, nullable=False, default=datetime.utcnow)
    motivo = Column(String(200), nullable=False, default="Encerramento automático para nova versão")
