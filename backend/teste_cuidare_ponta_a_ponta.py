"""Teste de integração das funções reais do Cuidare, com SQLite em memória.
Execute na pasta backend da branch feature/nfse-portal-nacional:
    python teste_cuidare_ponta_a_ponta.py
Não usa banco de produção, não envia e-mail e não emite NFS-e real.
Não testa interface web, middleware/autenticação nem comunicação com a prefeitura.
"""
import os
import secrets
import sys
os.environ.setdefault("CUIDARE_SECRET_KEY", secrets.token_hex(32))
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo
from decimal import Decimal
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from fastapi import HTTPException
from pydantic import ValidationError
from app.database import Base
from app.models.usuario import Usuario
from app.models.servico import Servico
from app.models.caixa import Caixa
from app.models.conta_receber import ContaReceber
from app.models.movimentacao_caixa import MovimentacaoCaixa
from app.models.recibo_nfse import ReciboNFSe
from app.models.aluno_plano_pilates import AlunoPlanoPilates
from app.models.plano_pilates import PlanoPilates
from app.services.cobranca_pilates import criar_cobranca_plano
from app.routers.pacientes import criar_paciente
from app.routers.agendamentos import criar_agendamento, atualizar_agendamento
from app.routers.recebimentos_conta import criar_recebimento, listar_recibos_financeiros
from app.routers.recibo_pdf import baixar_recibo_pdf
from app.routers.recibo_nfse import criar_nfse_do_recebimento, registrar_portal
from app.schemas.paciente import PacienteCriar
from app.schemas.agendamento import AgendamentoCriar, AgendamentoAtualizar
from app.schemas.recebimento_conta import RecebimentoContaCriar
from app.schemas.recibo_nfse import RegistroPortal

D = Decimal
DIA = datetime.now(ZoneInfo("America/Sao_Paulo")).date()
NOME = 'Paciente Ficticio QA Cuidare'
USUARIO = {'id': 1, 'perfil': 'administrador'}

def check(condition, label):
    if not condition:
        raise AssertionError(label)
    print('[OK]', label, flush=True)

def blocked(fn, code, label):
    try:
        fn()
    except HTTPException as e:
        check(e.status_code == code, label)
    else:
        raise AssertionError('Operação indevidamente permitida: ' + label)

def main():
    engine = create_engine('sqlite:///:memory:')
    Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            profissional = Usuario(nome='Fisioterapeuta QA', email='profissional@example.com', senha_hash='nao-utilizada', perfil='fisioterapeuta', status=True)
            servico = Servico(nome='Fisioterapia individual QA', valor='100,00', duracao_minutos=60, ativo=True)
            db.add_all([profissional, servico]); db.commit()
            paciente = criar_paciente(PacienteCriar(nome=NOME), db, USUARIO)
            check(paciente.id is not None and paciente.nome == NOME, 'Cadastro do paciente novo')
            ag = criar_agendamento(AgendamentoCriar(paciente_id=paciente.id, profissional_id=profissional.id, servico_id=servico.id, data=DIA, hora_inicio=time(9), hora_fim=time(10), tipo_atendimento='normal'), db)
            check(ag['status'] == 'agendado', 'Agendamento da sessão')
            aid = ag['id']
            ag = atualizar_agendamento(aid, AgendamentoAtualizar(status='confirmado'), db)
            check(db.query(ContaReceber).filter_by(agendamento_id=aid).count() == 0, 'Confirmação de agenda não cobra antes da chegada')
            ag = atualizar_agendamento(aid, AgendamentoAtualizar(status='presente'), db)
            check(ag['status'] == 'presente', 'Presença sem concluir atendimento')
            conta = db.query(ContaReceber).filter_by(agendamento_id=aid).one()
            check(conta.valor == D('100') and conta.status == 'pendente' and conta.vencimento == datetime.now(ZoneInfo('America/Sao_Paulo')).date(), 'Cobrança automática no dia da chegada')
            check(ag['conta_receber_id'] == conta.id, 'Atalho para a cobrança vinculada')
            atualizar_agendamento(aid, AgendamentoAtualizar(status='presente'), db)
            check(db.query(ContaReceber).filter_by(agendamento_id=aid).count() == 1, 'Presença repetida não duplica cobrança')
            pagamento = RecebimentoContaCriar(data_recebimento=DIA, pagamentos=[{'forma_pagamento':'dinheiro','valor':'50.00'},{'forma_pagamento':'pix','valor':'50.00'}])
            blocked(lambda: criar_recebimento(conta.id, pagamento, db, USUARIO), 400, 'Recebimento sem caixa aberto bloqueado')
            caixa = Caixa(saldo_inicial=D('0'), status='aberto', ativo=True)
            db.add(caixa); db.commit()
            r = criar_recebimento(conta.id, pagamento, db, USUARIO)
            db.refresh(conta)
            check(r['valor_total'] == D('100') and r['valor_pendente'] == 0 and conta.status == 'pago', 'Quitação com R$ 50 dinheiro + R$ 50 Pix')
            for status in ('em_atendimento', 'concluido'):
                ag = atualizar_agendamento(aid, AgendamentoAtualizar(status=status), db)
                check(ag['status'] == status, 'Agenda após pagamento: '+status)
            check(db.query(ContaReceber).filter_by(agendamento_id=aid).count() == 1, 'Conclusão não duplica cobrança')
            movimentos = db.query(MovimentacaoCaixa).filter_by(caixa_id=caixa.id, tipo='entrada').all()
            check({m.forma_pagamento:m.valor for m in movimentos} == {'dinheiro':D('50'),'pix':D('50')} and len(movimentos)==2, 'Duas entradas de caixa, sem duplicar faturamento')
            blocked(lambda: criar_recebimento(conta.id, pagamento, db, USUARIO), 400, 'Pagamento duplicado bloqueado')
            recibo = next(x for x in listar_recibos_financeiros(db, USUARIO) if x['id']==r['id'])
            check(recibo['paciente_nome']==NOME and recibo['valor_recebimento']==100 and {p['forma_pagamento']:p['valor'] for p in recibo['pagamentos']}=={'dinheiro':50,'pix':50}, 'Recibo vinculado ao paciente e aos dois pagamentos')
            pdf = baixar_recibo_pdf(r['id'], db)
            check(pdf.body.startswith(b'%PDF-') and pdf.media_type=='application/pdf', 'PDF do recibo gerado')
            nf = criar_nfse_do_recebimento(r['id'], db)
            check(nf.valor==100 and nf.status_nfse=='Pendente', 'Preparo de uma NFS-e de R$ 100')
            check(criar_nfse_do_recebimento(r['id'],db).id==nf.id and db.query(ReciboNFSe).count()==1,'Preparo fiscal sem duplicidade')
            try:
                RegistroPortal(numero_nfse='1', chave_nfse='curta')
            except ValidationError:
                print('[OK] Chave fiscal inválida rejeitada')
            else:
                raise AssertionError('Chave curta aceita')
            # Identificador propositalmente fictício; apenas SQLite isolado.
            dados = RegistroPortal(numero_nfse='999999', chave_nfse='TESTE' * 10)
            nf = registrar_portal(nf.id, dados, db)
            check(nf.status_nfse=='Registrada no portal' and nf.chave_nfse==dados.chave_nfse, 'Registro manual SIMULADO da nota')
            check(registrar_portal(nf.id, dados, db).id==nf.id, 'Registro repetido idempotente')
            blocked(lambda: registrar_portal(nf.id, RegistroPortal(numero_nfse='999998',chave_nfse='A'*50),db),409,'Sobrescrita fiscal bloqueada')
            for tipo, inicio, fim, motivo in [('avulsa', 11, 12, None), ('cortesia', 13, 14, 'Teste'), ('experimental', 15, 16, None)]:
                outro = criar_agendamento(AgendamentoCriar(paciente_id=paciente.id, profissional_id=profissional.id, servico_id=servico.id, data=DIA, hora_inicio=time(inicio), hora_fim=time(fim), tipo_atendimento=tipo, motivo_cortesia=motivo), db)
                atualizar_agendamento(outro['id'], AgendamentoAtualizar(status='presente'), db)
                check(db.query(ContaReceber).filter_by(agendamento_id=outro['id']).count() == (1 if tipo == 'avulsa' else 0), 'Regra de cobrança na chegada: '+tipo)
            plano = PlanoPilates(nome='Plano QA', modalidade='grupo', periodo='mensal', frequencia_semanal=2, quantidade_aulas=8, valor=D('250'))
            pilates = Servico(nome='Pilates grupo QA', modalidade_pilates='grupo', valor='80,00', duracao_minutos=60, ativo=True)
            db.add_all([plano, pilates]); db.flush()
            contrato = AlunoPlanoPilates(paciente_id=paciente.id, plano_id=plano.id, data_inicio=DIA, data_fim=DIA+timedelta(days=30), valor_contratado=D('250'), aulas_previstas=8, aulas_utilizadas=0, status='ativo', ativo=True)
            db.add(contrato); db.flush()
            conta_plano = criar_cobranca_plano(db, contrato, plano)
            db.commit()
            total_contas = db.query(ContaReceber).count()
            aula = criar_agendamento(AgendamentoCriar(paciente_id=paciente.id, profissional_id=profissional.id, servico_id=pilates.id, data=DIA, hora_inicio=time(17), hora_fim=time(18), tipo_atendimento='plano', aluno_plano_id=contrato.id), db)
            atualizar_agendamento(aula['id'], AgendamentoAtualizar(status='presente'), db)
            db.refresh(contrato)
            check(contrato.aulas_utilizadas == 0 and db.query(ContaReceber).count() == total_contas and conta_plano.status == 'pendente', 'Presença do Pilates mantém a cobrança original da matrícula sem consumir aula')
            atualizar_agendamento(aula['id'], AgendamentoAtualizar(status='em_atendimento'), db)
            atualizar_agendamento(aula['id'], AgendamentoAtualizar(status='concluido'), db)
            db.refresh(contrato)
            check(contrato.aulas_utilizadas == 1 and db.query(ContaReceber).count() == total_contas, 'Conclusão do Pilates consome uma aula sem duplicar mensalidade')
            print('\nRESULTADO: teste de integração concluído; nenhuma NFS-e real foi emitida.')
    finally:
        engine.dispose()

if __name__=='__main__':
    main()
