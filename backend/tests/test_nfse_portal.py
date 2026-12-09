import unittest
from datetime import date

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.database import Base
from app.models.conta_receber import ContaReceber
from app.models.paciente import Paciente
from app.models.recebimento_conta import RecebimentoConta
from app.models.recibo_nfse import ReciboNFSe
from app.routers.recibo_nfse import criar_nfse_do_recebimento, registrar_portal
from app.schemas.recibo_nfse import ReciboNFSeResponse, RegistroPortal


class TestPortal(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        paciente = Paciente(nome="Paciente de teste")
        self.db.add(paciente)
        self.db.flush()
        conta = ContaReceber(paciente_id=paciente.id, descricao="Pilates", valor=150,
                             vencimento=date.today())
        self.db.add(conta)
        self.db.flush()
        for _ in range(2):
            self.db.add(RecebimentoConta(conta_receber_id=conta.id, valor_total=75,
                                         data_recebimento=date.today(), ativo=True))
        self.db.commit()

    def test_parcelas_e_registro(self):
        a = criar_nfse_do_recebimento(1, self.db)
        b = criar_nfse_do_recebimento(2, self.db)
        self.assertNotEqual(a.id, b.id)
        self.assertEqual(a.id, criar_nfse_do_recebimento(1, self.db).id)
        self.assertEqual(a.status_nfse, "Pendente")
        dados = RegistroPortal(numero_nfse="100", chave_nfse="1" * 50)
        for _ in range(2):
            self.assertEqual(registrar_portal(a.id, dados, self.db).chave_nfse, dados.chave_nfse)
        with self.assertRaises(HTTPException) as erro:
            registrar_portal(b.id, dados, self.db)
        self.assertEqual(erro.exception.status_code, 409)
        self.assertEqual(self.db.get(ReciboNFSe, b.id).status_nfse, "Pendente")
        with self.assertRaises(ValidationError):
            RegistroPortal(numero_nfse="100", chave_nfse="curta")

    def test_simulacao_antiga(self):
        nota = criar_nfse_do_recebimento(1, self.db)
        nota.status_nfse = "Emitida"
        nota.numero_nfse = f"NFE-{nota.id}0092"
        self.db.commit()
        resposta = ReciboNFSeResponse.model_validate(nota)
        self.assertEqual(resposta.status_nfse, "Simulação antiga")
        self.assertIsNone(resposta.numero_nfse)
        nota = registrar_portal(nota.id, RegistroPortal(numero_nfse="2", chave_nfse="2"*50), self.db)
        self.assertEqual(nota.status_nfse, "Registrada no portal")
