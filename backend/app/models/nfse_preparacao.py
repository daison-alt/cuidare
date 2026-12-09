"""Rascunhos para preenchimento no Emissor Nacional; NAO sao NFS-e autorizadas."""
from datetime import datetime
from sqlalchemy import Column, Integer, String, Date, DateTime, ForeignKey, Text
from app.database import Base


class NfsePreparacao(Base):
    __tablename__ = "nfse_preparacao_rascunhos"

    id = Column(Integer, primary_key=True, index=True)
    servico_id = Column(Integer, ForeignKey("servicos.id"), nullable=False, index=True)
    tomador_nome = Column(String(200), nullable=False)
    tomador_documento = Column(String(14), nullable=False)
    tomador_email = Column(String(160), nullable=True)
    descricao = Column(Text, nullable=False)
    valor_centavos = Column(Integer, nullable=False)
    competencia = Column(Date, nullable=False)
    codigo_tributacao_nacional = Column(String(20), nullable=False, default="")
    observacoes = Column(Text, nullable=True)
    status = Column(String(30), nullable=False, default="rascunho")
    perfil_conferido_id = Column(Integer, nullable=True)
    criado_por = Column(Integer, nullable=False)
    atualizado_por = Column(Integer, nullable=True)
    conferido_por = Column(Integer, nullable=True)
    criado_em = Column(DateTime, nullable=False, default=datetime.utcnow)
    atualizado_em = Column(DateTime, nullable=False, default=datetime.utcnow, onupdate=datetime.utcnow)
    conferido_em = Column(DateTime, nullable=True)
