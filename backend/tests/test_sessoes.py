import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import jwt
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base
from app.models.usuario import Usuario
from app.security import auth


class SessoesTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine, tables=[Usuario.__table__])
        self.sessions = sessionmaker(bind=engine)
        self.addCleanup(patch.stopall)
        patch.object(auth, "SessionLocal", self.sessions).start()
        patch.object(auth, "SECRET_KEY", "segredo-de-teste-exclusivo-com-mais-de-32-bytes").start()
        with self.sessions() as db:
            db.add(Usuario(id=1, nome="Teste", email="teste@example.com",
                           senha_hash="hash-ficticio", perfil="administrador", status=True))
            db.commit()

    def token(self):
        return auth.criar_token_acesso(1, "administrador", 0)

    def test_token_valido(self):
        self.assertEqual(auth.verificar_token(self.token())["sub"], "1")

    def test_revogacao(self):
        token = self.token()
        with self.sessions() as db:
            db.get(Usuario, 1).versao_sessao += 1
            db.commit()
        with self.assertRaises(ValueError):
            auth.verificar_token(token)

    def test_usuario_inativo(self):
        token = self.token()
        with self.sessions() as db:
            db.get(Usuario, 1).status = False
            db.commit()
        with self.assertRaises(ValueError):
            auth.verificar_token(token)

    def test_perfil_alterado(self):
        token = self.token()
        with self.sessions() as db:
            db.get(Usuario, 1).perfil = "secretaria"
            db.commit()
        with self.assertRaises(ValueError):
            auth.verificar_token(token)

    def test_expirado_e_sem_expiracao(self):
        agora = datetime.now(timezone.utc)
        dados = {"sub": "1", "perfil": "administrador", "vs": 0,
                 "iat": agora - timedelta(hours=2), "exp": agora - timedelta(hours=1)}
        for remover in (False, True):
            if remover:
                dados.pop("exp")
            with self.assertRaises(ValueError):
                auth.verificar_token(jwt.encode(dados, auth.SECRET_KEY, algorithm="HS256"))

    def test_assinatura_invalida(self):
        dados = jwt.decode(self.token(), auth.SECRET_KEY, algorithms=["HS256"])
        with self.assertRaises(ValueError):
            auth.verificar_token(jwt.encode(dados, "outra-chave-exclusiva-com-mais-de-32-bytes", algorithm="HS256"))
