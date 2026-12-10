from datetime import datetime
from sqlalchemy import Column, Integer, String, DateTime, Boolean, Text, UniqueConstraint
from app.database import Base

class ParametroFiscal(Base):
    __tablename__ = "modulo_fiscal_parametros"
    id = Column(Integer, primary_key=True)
    porte = Column(String(10), nullable=False, default="ME")
    regime = Column(String(30), nullable=False, default="simples_nacional")
    ibs_cbs_modalidade = Column(String(30), nullable=False, default="a_definir")
    nfse_ambiente = Column(String(20), nullable=False, default="homologacao")
    nfse_habilitada = Column(Boolean, nullable=False, default=False)
    observacoes_contador = Column(Text, nullable=True)
    atualizado_em = Column(DateTime, default=datetime.utcnow)
    atualizado_por = Column(Integer, nullable=True)

class RevisaoTabelaFiscal(Base):
    __tablename__ = "modulo_fiscal_revisoes"
    id = Column(Integer, primary_key=True)
    tabela = Column(String(30), nullable=False)
    versao = Column(String(100), nullable=False)
    fonte_url = Column(String(500), nullable=False)
    resumo = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="pendente")
    criado_em = Column(DateTime, default=datetime.utcnow)
    revisado_em = Column(DateTime, nullable=True)
    criado_por = Column(Integer, nullable=True)
    revisado_por = Column(Integer, nullable=True)


class FonteOficialFiscal(Base):
    """Monitoring fingerprint, never authoritative tax classification."""
    __tablename__ = "modulo_fiscal_fontes_oficiais"
    id = Column(String(50), primary_key=True)
    hash_referencia = Column(String(64), nullable=True)
    hash_observado = Column(String(64), nullable=True)
    situacao = Column(String(30), nullable=False, default="nao_verificada")
    quantidade_links = Column(Integer, nullable=False, default=0)
    ultimo_erro = Column(Text, nullable=True)
    verificado_em = Column(DateTime, nullable=True)
    revisado_em = Column(DateTime, nullable=True)
    revisado_por = Column(Integer, nullable=True)


class HistoricoFonteOficial(Base):
    __tablename__ = "modulo_fiscal_fontes_historico"
    id = Column(Integer, primary_key=True)
    fonte_id = Column(String(50), nullable=False, index=True)
    acao = Column(String(30), nullable=False)
    hash_anterior = Column(String(64), nullable=True)
    hash_novo = Column(String(64), nullable=True)
    usuario_id = Column(Integer, nullable=True)
    registrado_em = Column(DateTime, nullable=False, default=datetime.utcnow)


class FechamentoFiscalChecklist(Base):
    """Monthly manual check; does not mark a tax as paid in tax authority systems."""
    __tablename__ = "modulo_fiscal_fechamento_checklist"
    __table_args__ = (UniqueConstraint("competencia", "codigo", name="uq_fechamento_competencia_codigo"),)
    id = Column(Integer, primary_key=True)
    competencia = Column(String(7), nullable=False, index=True)
    codigo = Column(String(50), nullable=False)
    concluido = Column(Boolean, nullable=False, default=False)
    observacoes = Column(String(500), nullable=False, default="")
    atualizado_em = Column(DateTime, nullable=False, default=datetime.utcnow)
    atualizado_por = Column(Integer, nullable=True)
