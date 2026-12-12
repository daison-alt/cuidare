import os
from datetime import datetime, timedelta, timezone

import jwt
from jwt import PyJWTError
from passlib.context import CryptContext

from app.database import SessionLocal
from app.models.usuario import Usuario


SECRET_KEY = os.getenv("CUIDARE_SECRET_KEY")

if not SECRET_KEY:
    raise RuntimeError(
        "CUIDARE_SECRET_KEY não configurada. "
        "Defina a variável de ambiente antes de iniciar a API."
    )

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60


pwd_context = CryptContext(
    schemes=["bcrypt"],
    deprecated="auto",
)


def criar_token_acesso(
    usuario_id: int,
    perfil: str,
    versao_sessao: int = 0,
) -> str:
    agora = datetime.now(timezone.utc)

    expiracao = agora + timedelta(
        minutes=ACCESS_TOKEN_EXPIRE_MINUTES
    )

    payload = {
        "sub": str(usuario_id),
        "perfil": perfil,
        "vs": versao_sessao,
        "iat": agora,
        "exp": expiracao,
    }

    return jwt.encode(
        payload,
        SECRET_KEY,
        algorithm=ALGORITHM,
    )


def verificar_token(token: str) -> dict:
    try:
        payload = jwt.decode(
            token,
            SECRET_KEY,
            algorithms=[ALGORITHM],
            options={"require": ["sub", "exp", "iat", "perfil", "vs"]},
        )

        usuario_id = int(payload["sub"])
        versao = payload.get("vs")
        if type(versao) is not int:
            raise ValueError("Sessão antiga ou inválida.")
        with SessionLocal() as db:
            usuario = db.get(Usuario, usuario_id)
            if (not usuario or not usuario.status or usuario.versao_sessao != versao
                    or usuario.perfil != payload.get("perfil")):
                raise ValueError("Sessão revogada.")
        return payload

    except (PyJWTError, KeyError, TypeError, ValueError, OverflowError):
        raise ValueError("Token inválido, expirado ou revogado.") from None
