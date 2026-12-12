import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.database import Base
from app.models.usuario import Usuario
from app.routers import recuperacao_senha as fluxo


class RecuperacaoTest(unittest.TestCase):
    def setUp(self):
        pasta = tempfile.TemporaryDirectory()
        self.addCleanup(pasta.cleanup)
        engine = create_engine(f"sqlite:///{Path(pasta.name) / 'teste.db'}")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine, tables=[Usuario.__table__, fluxo.RecuperacaoSenha.__table__])
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.usuario = Usuario(nome="Teste", email="rafa@example.com", perfil="administrador",
                               senha_hash=fluxo.pwd_context.hash("senha-antiga"), status=True)
        self.db.add(self.usuario)
        self.db.commit()
        ambiente = patch.dict("os.environ", {
            "CUIDARE_FRONTEND_URL": "https://clinica.example.com",
            "CUIDARE_SMTP_HOST": "smtp.example.com", "CUIDARE_SMTP_FROM": "app@example.com",
            "CUIDARE_SMTP_PORT": "587", "CUIDARE_SMTP_USER": "",
        })
        ambiente.start()
        self.addCleanup(ambiente.stop)

    def solicitar(self, email):
        tarefas = BackgroundTasks()
        resposta = fluxo.solicitar(fluxo.Pedido(email=email), tarefas, self.db)
        return resposta, tarefas.tasks

    def test_recuperar_uma_vez(self):
        resposta, tarefas = self.solicitar("RAFA@example.com")
        self.assertEqual(resposta, self.solicitar("ausente@example.com")[0])
        self.assertEqual(len(tarefas), 1)
        self.assertEqual(tarefas[0].args[0], self.usuario.email)
        self.assertEqual(self.solicitar(self.usuario.email)[1], [])
        token = tarefas[0].args[1].split("#token=")[1]
        dados = fluxo.Redefinicao(token=token, senha="minha-nova-senha")
        fluxo.redefinir(dados, self.db)
        self.assertTrue(fluxo.pwd_context.verify("minha-nova-senha", self.usuario.senha_hash))
        with self.assertRaises(HTTPException):
            fluxo.redefinir(dados, self.db)

    def test_expiracao_e_conta_inativa(self):
        with patch.object(fluxo, "time", return_value=100):
            _, tarefas = self.solicitar(self.usuario.email)
        token = tarefas[0].args[1].split("#token=")[1]
        dados = fluxo.Redefinicao(token=token, senha="minha-nova-senha")
        with self.assertRaises(HTTPException):
            fluxo.redefinir(dados, self.db)
        self.usuario.status = False
        self.db.commit()
        with patch.object(fluxo, "time", return_value=101), self.assertRaises(HTTPException):
            fluxo.redefinir(dados, self.db)
        self.assertEqual(self.solicitar(self.usuario.email)[1], [])
        self.assertTrue(fluxo.pwd_context.verify("senha-antiga", self.usuario.senha_hash))

    def test_frontend_local_permitido(self):
        with patch.dict("os.environ", {"CUIDARE_FRONTEND_URL": "http://localhost:5173"}):
            _, tarefas = self.solicitar(self.usuario.email)
        self.assertEqual(len(tarefas), 1)
        self.assertTrue(tarefas[0].args[1].startswith("http://localhost:5173/?recuperar-senha#token="))

    def test_http_externo_bloqueado(self):
        for origem in ("http://192.168.1.10:5173", "http://localhost:5173.example.com", "http://localhost:5174", "http://localhost:5173@externo.example.com"):
            with self.subTest(origem=origem), patch.dict("os.environ", {"CUIDARE_FRONTEND_URL": origem}):
                with self.assertRaises(HTTPException) as erro:
                    self.solicitar(self.usuario.email)
                self.assertEqual(erro.exception.status_code, 503)
