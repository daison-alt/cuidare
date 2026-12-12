import hashlib
import logging
import os
import secrets
import smtplib
import ssl
from email.message import EmailMessage
from time import time
from urllib.parse import urlsplit

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, EmailStr, Field, SecretStr
from sqlalchemy import Column, Integer, String, delete, select, update
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.orm import Session

from app.database import Base, get_db
from app.models.usuario import Usuario
from app.security.auth import pwd_context

router = APIRouter(prefix="/auth", tags=["Autenticação"])
logger = logging.getLogger("uvicorn.error")
VALIDADE = 30 * 60
INTERVALO = 120


class RecuperacaoSenha(Base):
    __tablename__ = "recuperacoes_senha"

    usuario_id = Column(Integer, primary_key=True)
    email = Column(String(150), nullable=False)
    resumo = Column(String(64), unique=True, nullable=False)
    criado = Column(Integer, nullable=False)


class Pedido(BaseModel):
    email: EmailStr


class Redefinicao(BaseModel):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$", min_length=43, max_length=43)
    senha: SecretStr


def resumo(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def enviar_email(destino, link, host, porta, remetente):
    mensagem = EmailMessage()
    mensagem["From"] = remetente
    mensagem["To"] = destino
    mensagem["Subject"] = "Cuidare | Redefinir sua senha"
    mensagem.set_content(
        f"Para escolher uma nova senha, abra o link em até 30 minutos:\n\n{link}\n\n"
        + ("Se o endereço começar com localhost ou 127.0.0.1, abra-o no navegador do computador da clínica. "
         "Se não for clicável, copie o endereço completo e cole na barra do navegador.\n\n")
        + "Se você não fez esse pedido, pode ignorar a mensagem."
    )
    try:
        logger.info("Cuidare recuperacao: iniciando envio SMTP.")
        contexto = ssl.create_default_context()
        if porta == 465:
            conexao = smtplib.SMTP_SSL(host, porta, timeout=10, context=contexto)
        else:
            conexao = smtplib.SMTP(host, porta, timeout=10)
        with conexao as smtp:
            if porta != 465:
                smtp.starttls(context=contexto)
            if os.getenv("CUIDARE_SMTP_USER"):
                smtp.login(os.environ["CUIDARE_SMTP_USER"], os.environ["CUIDARE_SMTP_PASSWORD"])
            smtp.send_message(mensagem)
            logger.info("Cuidare recuperacao: EMAIL ACEITO PELO SMTP.")
    except (OSError, smtplib.SMTPException, KeyError) as erro:
        codigo = getattr(erro, "smtp_code", None)
        logger.error("Cuidare recuperacao: FALHA SMTP (%s; codigo=%s).", type(erro).__name__,
                     codigo if isinstance(codigo, int) else "-")


@router.post("/recuperar-senha", status_code=202)
def solicitar(pedido: Pedido, tarefas: BackgroundTasks, db: Session = Depends(get_db)):
    origem = os.getenv("CUIDARE_FRONTEND_URL", "").rstrip("/")
    endereco = urlsplit(origem)
    host = os.getenv("CUIDARE_SMTP_HOST")
    remetente = os.getenv("CUIDARE_SMTP_FROM")
    porta = os.getenv("CUIDARE_SMTP_PORT", "587")
    # HTTP somente para o frontend local; nunca para uma rede externa.
    local = origem in {"http://localhost:5173", "http://127.0.0.1:5173"}
    if ((endereco.scheme != "https" and not local) or not endereco.hostname or endereco.query
            or endereco.username is not None or endereco.password is not None
            or endereco.fragment or not host or not remetente or not porta.isdecimal()
            or not 0 < int(porta) < 65536
            or (os.getenv("CUIDARE_SMTP_USER") and not os.getenv("CUIDARE_SMTP_PASSWORD"))):
        raise HTTPException(503, "Recuperação por e-mail temporariamente indisponível.")

    resposta = {"mensagem": "Se o e-mail pertencer a uma conta ativa, enviaremos um link de recuperação."}
    usuario = db.scalar(select(Usuario).where(
        Usuario.email == str(pedido.email).strip().lower(), Usuario.status.is_(True)
    ))
    if usuario is None:
        return resposta

    agora = int(time())
    token = secrets.token_urlsafe(32)
    email = usuario.email
    dados = dict(usuario_id=usuario.id, email=email, resumo=resumo(token), criado=agora)
    comando = insert(RecuperacaoSenha).values(**dados)
    resultado = db.execute(comando.on_conflict_do_update(
        index_elements=[RecuperacaoSenha.usuario_id],
        set_={"email": email, "resumo": dados["resumo"], "criado": agora},
        where=RecuperacaoSenha.criado <= agora - INTERVALO,
    ))
    db.commit()
    if resultado.rowcount:
        link = f"{origem}/?recuperar-senha#token={token}"
        tarefas.add_task(enviar_email, email, link, host, int(porta), remetente)
        logger.info("Cuidare recuperacao: pedido registrado; envio agendado.")
    else:
        logger.info("Cuidare recuperacao: pedido repetido dentro do intervalo de 120 segundos.")
    return resposta


@router.post("/redefinir-senha")
def redefinir(dados: Redefinicao, db: Session = Depends(get_db)):
    senha = dados.senha.get_secret_value()
    if len(senha.strip()) < 8 or len(senha.encode("utf-8")) > 72:
        raise HTTPException(400, "Use pelo menos 8 caracteres e no máximo 72 bytes.")

    invalido = HTTPException(400, "O link expirou ou já foi usado. Solicite outro.")
    filtro = (
        RecuperacaoSenha.resumo == resumo(dados.token),
        RecuperacaoSenha.criado > int(time()) - VALIDADE,
    )
    pedido = db.scalar(select(RecuperacaoSenha).where(*filtro))
    if pedido is None:
        raise invalido
    usuario_id, email = pedido.usuario_id, pedido.email
    nova_hash = pwd_context.hash(senha)
    consumido = db.execute(delete(RecuperacaoSenha).where(*filtro).execution_options(synchronize_session=False))
    if consumido.rowcount != 1:
        db.rollback()
        raise invalido
    atualizado = db.execute(update(Usuario).where(
        Usuario.id == usuario_id, Usuario.email == email, Usuario.status.is_(True)
    ).values(senha_hash=nova_hash, versao_sessao=Usuario.versao_sessao + 1))
    if atualizado.rowcount != 1:
        db.rollback()
        raise invalido
    db.commit()
    return {"mensagem": "Senha atualizada. Entre no Cuidare com a nova senha."}
