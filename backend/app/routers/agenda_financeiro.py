"""Integração segura entre a Agenda, Contas a Receber e Caixa.

Leituras por data e criação explícita/idempotente de cobrança de atendimento
normal concluído. Recebimento permanece no Financeiro (recibo e Caixa).
"""
from datetime import date
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.agendamento import Agendamento
from app.models.agendamento_plano_pilates import AgendamentoPlanoPilates
from app.models.conta_receber import ContaReceber
from app.models.cobranca_plano_pilates import CobrancaPlanoPilates
from app.models.parcela_plano_pilates import ParcelaPlanoPilates
from app.models.servico import Servico
from app.security.autorizacao import exigir_permissao

router = APIRouter(prefix="/agenda-financeiro", tags=["Agenda Financeiro"])


def resumo_conta(conta: ContaReceber):
    valor = Decimal(str(conta.valor or "0"))
    recebido = Decimal(str(conta.valor_pago or "0"))
    saldo = max(Decimal("0.00"), valor - recebido)
    return {
        "id": conta.id,
        "descricao": conta.descricao,
        "categoria": conta.categoria,
        "status": conta.status,
        "valor": float(valor),
        "valor_pago": float(recebido),
        "saldo_pendente": float(saldo),
        "vencimento": conta.vencimento,
    }


def obter_valor_atendimento(agendamento: Agendamento) -> Decimal:
    valor = (
        agendamento.valor_cobrado
        if agendamento.valor_cobrado is not None
        else agendamento.valor_tabela
    )
    try:
        calculado = Decimal(str(valor)).quantize(Decimal("0.01"))
    except (ValueError, InvalidOperation, TypeError):
        return Decimal("0.00")
    if not calculado.is_finite() or calculado <= 0:
        return Decimal("0.00")
    return calculado


@router.get("/resumo")
def consultar_financeiro_da_agenda(
    data: date = Query(...),
    db: Session = Depends(get_db),
    _: dict = Depends(exigir_permissao("contas_receber.visualizar")),
):
    """Só devolve cobranças vinculadas à sessão ou à matrícula exata."""
    agendamentos = (
        db.query(Agendamento)
        .filter(Agendamento.data == data, Agendamento.ativo.is_(True))
        .all()
    )
    if not agendamentos:
        return {"data": data, "atendimentos": {}}

    agendamento_ids = [item.id for item in agendamentos]
    contas_diretas = (
        db.query(ContaReceber)
        .filter(
            ContaReceber.agendamento_id.in_(agendamento_ids),
            ContaReceber.ativo.is_(True),
        )
        .all()
    )
    direta_por_id = {conta.agendamento_id: conta for conta in contas_diretas}

    vinculos = db.query(AgendamentoPlanoPilates).filter(
        AgendamentoPlanoPilates.agendamento_id.in_(agendamento_ids)
    ).all()
    contrato_por_agendamento = {
        item.agendamento_id: item.aluno_plano_id for item in vinculos
    }
    contratos = set(contrato_por_agendamento.values())

    ids_contas_por_contrato = {contrato: set() for contrato in contratos}
    if contratos:
        cobrancas = db.query(CobrancaPlanoPilates).filter(
            CobrancaPlanoPilates.aluno_plano_id.in_(contratos)
        ).all()
        parcelas = db.query(ParcelaPlanoPilates).filter(
            ParcelaPlanoPilates.aluno_plano_id.in_(contratos)
        ).all()
        for item in [*cobrancas, *parcelas]:
            ids_contas_por_contrato[item.aluno_plano_id].add(item.conta_receber_id)

    todos_ids = set(direta.id for direta in contas_diretas)
    for ids in ids_contas_por_contrato.values():
        todos_ids.update(ids)
    contas = (
        db.query(ContaReceber)
        .filter(
            ContaReceber.id.in_(todos_ids),
            ContaReceber.ativo.is_(True),
        )
        .all()
        if todos_ids else []
    )
    conta_por_id = {conta.id: conta for conta in contas}

    resultado = {}
    for item in agendamentos:
        if item.tipo_atendimento == "plano":
            contrato_id = contrato_por_agendamento.get(item.id)
            ids = ids_contas_por_contrato.get(contrato_id, set())
            relevantes = [
                conta_por_id[cid] for cid in ids
                if cid in conta_por_id and
                conta_por_id[cid].paciente_id == item.paciente_id
            ]
        else:
            vinculada = direta_por_id.get(item.id)
            relevantes = (
                [vinculada]
                if vinculada and vinculada.paciente_id == item.paciente_id
                else []
            )
        relevantes.sort(key=lambda conta: (conta.vencimento, conta.id))
        resultado[str(item.id)] = {
            "tipo_atendimento": item.tipo_atendimento,
            "valor_proposto": (
                float(obter_valor_atendimento(item))
                if item.tipo_atendimento == "normal"
                else None
            ),
            "contas": [resumo_conta(conta) for conta in relevantes],
        }

    return {"data": data, "atendimentos": resultado}
