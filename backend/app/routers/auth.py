from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from threading import Lock
from time import monotonic

from app.database import get_db
from app.models.usuario import Usuario
from app.schemas.usuario import UsuarioResposta
from app.security.auth import criar_token_acesso, pwd_context


router = APIRouter(
    prefix="/auth",
    tags=["Autenticação"],
)


# Limite por conta (processo local). A janela é reiniciada após login válido.
_TENTATIVAS = {}
_TRAVA = Lock()
_JANELA = 300
_LIMITE = 5

def reservar_tentativa(email):
    agora = monotonic()
    with _TRAVA:
        for chave, (inicio, _) in list(_TENTATIVAS.items()):
            if agora - inicio >= _JANELA:
                del _TENTATIVAS[chave]
        if email not in _TENTATIVAS and len(_TENTATIVAS) >= 2000:
            raise HTTPException(429, "Muitas tentativas. Tente novamente em alguns minutos.")
        inicio, quantidade = _TENTATIVAS.get(email, (agora, 0))
        if quantidade >= _LIMITE:
            raise HTTPException(429, "Muitas tentativas. Tente novamente em até 5 minutos.")
        _TENTATIVAS[email] = (inicio, quantidade + 1)


class CredenciaisLogin(BaseModel):
    email: str = Field(max_length=150)
    senha: str = Field(max_length=256)


@router.post("/login")
def login(
    dados: CredenciaisLogin,
    db: Session = Depends(get_db),
):
    email = dados.email.strip().lower()
    senha = dados.senha
    reservar_tentativa(email)
    if len(senha.encode("utf-8")) > 72:
        raise HTTPException(401, "E-mail ou senha inválidos.")
    usuario = (
        db.query(Usuario)
        .filter(Usuario.email == email)
        .first()
    )

    if not usuario:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-mail ou senha inválidos.",
        )

    if not usuario.status:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Usuário inativo.",
        )

    if not pwd_context.verify(
        senha,
        usuario.senha_hash,
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="E-mail ou senha inválidos.",
        )

    token = criar_token_acesso(
        usuario_id=usuario.id,
        perfil=usuario.perfil,
        versao_sessao=usuario.versao_sessao,
    )
    with _TRAVA:
        _TENTATIVAS.pop(email, None)

    return {
        "access_token": token,
        "token_type": "bearer",
        "usuario": UsuarioResposta.model_validate(usuario),
    }

@router.get("/sessao")
def sessao():
    # A autenticação e o estado atual da conta são verificados pelo middleware.
    return {"status": "ok"}
