from datetime import date, datetime, time
from zoneinfo import ZoneInfo
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.agendamento import Agendamento
from app.models.conta_receber import ContaReceber
from app.models.agendamento_plano_pilates import AgendamentoPlanoPilates
from app.models.aluno_plano_pilates import AlunoPlanoPilates
from app.models.paciente import Paciente
from app.models.servico import Servico
from app.models.plano_pilates import PlanoPilates
from app.models.usuario import Usuario
from app.schemas.agendamento import (
    AgendamentoAtualizar,
    AgendamentoCriar,
    AgendamentoResposta,
    STATUS_AGENDAMENTO,
    TIPOS_ATENDIMENTO,
)


router = APIRouter(
    prefix="/agendamentos",
    tags=["Agendamentos"],
)


def validar_horarios(
    hora_inicio: time,
    hora_fim: time,
):
    if hora_fim <= hora_inicio:
        raise HTTPException(
            status_code=400,
            detail="O horário final deve ser posterior ao horário inicial.",
        )


def converter_valor_servico(valor):
    if valor is None:
        return Decimal("0.00")

    texto = str(valor).strip()

    if not texto:
        return Decimal("0.00")

    texto = (
        texto.replace("R$", "")
        .replace("r$", "")
        .replace(" ", "")
    )

    if "," in texto:
        texto = texto.replace(".", "").replace(",", ".")

    try:
        return Decimal(texto).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError):
        return Decimal("0.00")


def validar_tipo_atendimento(tipo_atendimento: str):
    if tipo_atendimento not in TIPOS_ATENDIMENTO:
        raise HTTPException(
            status_code=400,
            detail="Tipo de atendimento inválido. Use normal ou cortesia.",
        )


def validar_status(status: str):
    if status not in STATUS_AGENDAMENTO:
        raise HTTPException(
            status_code=400,
            detail="Status de agendamento inválido.",
        )


def validar_paciente(
    paciente_id: int,
    db: Session,
):
    paciente = (
        db.query(Paciente)
        .filter(Paciente.id == paciente_id)
        .first()
    )

    if not paciente:
        raise HTTPException(
            status_code=404,
            detail="Paciente não encontrado.",
        )

    if not paciente.ativo:
        raise HTTPException(
            status_code=400,
            detail="O paciente está inativo.",
        )

    return paciente


def validar_profissional(
    profissional_id: int,
    db: Session,
):
    profissional = (
        db.query(Usuario)
        .filter(Usuario.id == profissional_id)
        .first()
    )

    if not profissional:
        raise HTTPException(
            status_code=404,
            detail="Profissional não encontrado.",
        )

    if not profissional.status:
        raise HTTPException(
            status_code=400,
            detail="O profissional está inativo.",
        )

    if profissional.perfil != "fisioterapeuta":
        raise HTTPException(
            status_code=400,
            detail="O usuário informado não possui perfil de fisioterapeuta.",
        )

    return profissional


def validar_servico(
    servico_id: int,
    db: Session,
):
    servico = (
        db.query(Servico)
        .filter(Servico.id == servico_id)
        .first()
    )

    if not servico:
        raise HTTPException(
            status_code=404,
            detail="Serviço não encontrado.",
        )

    if not servico.ativo:
        raise HTTPException(
            status_code=400,
            detail="O serviço está inativo.",
        )

    return servico


def verificar_conflito(
    db: Session,
    profissional_id: int,
    paciente_id: int,
    servico: Servico,
    data: date,
    hora_inicio: time,
    hora_fim: time,
    status: str = "agendado",
    ativo: bool = True,
    agendamento_id: int | None = None,
):
    # Cancelamentos, faltas e registros inativos não ocupam vagas.
    if not ativo or status in {"cancelado", "faltou"}:
        return

    consulta = (
        db.query(Agendamento)
        .filter(
            Agendamento.profissional_id == profissional_id,
            Agendamento.data == data,
            Agendamento.ativo.is_(True),
            Agendamento.status.notin_(["cancelado", "faltou"]),
            Agendamento.hora_inicio < hora_fim,
            Agendamento.hora_fim > hora_inicio,
        )
    )

    if agendamento_id is not None:
        consulta = consulta.filter(
            Agendamento.id != agendamento_id
        )

    ocupantes = consulta.all()

    if not ocupantes:
        return

    modalidade = servico.modalidade_pilates

    # Fisioterapia e demais serviços são individuais.
    if modalidade not in {"grupo", "individual"}:
        raise HTTPException(
            status_code=409,
            detail=(
                "Já existe um agendamento para este "
                "profissional nesse horário."
            ),
        )

    # O mesmo paciente não pode ocupar duas vagas na turma.
    if any(
        item.paciente_id == paciente_id
        for item in ocupantes
    ):
        raise HTTPException(
            status_code=409,
            detail=(
                "Este paciente já possui um agendamento "
                "nesse horário."
            ),
        )

    # Pilates individual tem capacidade de uma pessoa.
    if modalidade == "individual":
        raise HTTPException(
            status_code=409,
            detail=(
                "Horário indisponível. O Pilates Individual "
                "permite somente 1 aluno por horário e fisioterapeuta."
            ),
        )

    # Uma turma em grupo admite até três alunos no mesmo horário.
    # Outros serviços ou sobreposições parciais são bloqueados.
    for item in ocupantes:
        if (
            item.servico_id != servico.id
            or item.hora_inicio != hora_inicio
            or item.hora_fim != hora_fim
        ):
            raise HTTPException(
                status_code=409,
                detail=(
                    "O fisioterapeuta já possui outro atendimento "
                    "ou turma com horário sobreposto."
                ),
            )

    # Capacidade máxima: 3 alunos simultâneos.
    if len(ocupantes) >= 3:
        raise HTTPException(
            status_code=409,
            detail=(
                "Turma de Pilates lotada. "
                "O limite é de 3 alunos por horário "
                "e fisioterapeuta."
            ),
        )


def validar_plano_aluno(
    aluno_plano_id: int,
    paciente_id: int,
    data_agendamento: date,
    db: Session,
):
    aluno_plano = (
        db.query(AlunoPlanoPilates)
        .filter(
            AlunoPlanoPilates.id == aluno_plano_id
        )
        .first()
    )

    if not aluno_plano:
        raise HTTPException(
            status_code=404,
            detail="Plano do aluno não encontrado.",
        )

    if aluno_plano.paciente_id != paciente_id:
        raise HTTPException(
            status_code=400,
            detail="O plano informado não pertence ao paciente.",
        )

    if not aluno_plano.ativo:
        raise HTTPException(
            status_code=400,
            detail="O plano do aluno está inativo.",
        )

    if aluno_plano.status != "ativo":
        raise HTTPException(
            status_code=400,
            detail="O plano do aluno não está ativo.",
        )

    if data_agendamento < aluno_plano.data_inicio:
        raise HTTPException(
            status_code=400,
            detail="A data do agendamento é anterior ao início do plano.",
        )

    if data_agendamento > aluno_plano.data_fim:
        raise HTTPException(
            status_code=400,
            detail="A data do agendamento está fora do período de validade do plano.",
        )

    if aluno_plano.aulas_utilizadas >= aluno_plano.aulas_previstas:
        raise HTTPException(
            status_code=400,
            detail="O plano não possui aulas disponíveis.",
        )

    return aluno_plano



def validar_modalidade_plano(
    db: Session,
    servico: Servico,
    contrato: AlunoPlanoPilates,
):
    plano = (
        db.query(PlanoPilates)
        .filter(PlanoPilates.id == contrato.plano_id)
        .first()
    )

    if not plano:
        raise HTTPException(
            status_code=404,
            detail="Plano de Pilates não encontrado.",
        )

    if plano.modalidade != servico.modalidade_pilates:
        raise HTTPException(
            status_code=400,
            detail=(
                "O serviço selecionado não corresponde à modalidade "
                "do plano contratado. Escolha Pilates ou "
                "Pilates Individual conforme a matrícula."
            ),
        )


def obter_vinculo_plano(
    agendamento_id: int,
    db: Session,
):
    return (
        db.query(AgendamentoPlanoPilates)
        .filter(
            AgendamentoPlanoPilates.agendamento_id
            == agendamento_id
        )
        .first()
    )


def consumir_aula(
    agendamento: Agendamento,
    aluno_plano: AlunoPlanoPilates,
    vinculo: AgendamentoPlanoPilates,
    db: Session,
):
    if agendamento.tipo_atendimento != "plano":
        return

    if vinculo.aula_consumida:
        return

    if aluno_plano.aulas_utilizadas >= aluno_plano.aulas_previstas:
        raise HTTPException(
            status_code=400,
            detail="O plano não possui aulas disponíveis.",
        )

    aluno_plano.aulas_utilizadas += 1
    vinculo.aula_consumida = True

    db.add(aluno_plano)
    db.add(vinculo)


def desfazer_aula(
    agendamento: Agendamento,
    aluno_plano: AlunoPlanoPilates,
    vinculo: AgendamentoPlanoPilates,
    db: Session,
):
    if not vinculo.aula_consumida:
        return

    if aluno_plano.aulas_utilizadas > 0:
        aluno_plano.aulas_utilizadas -= 1

    vinculo.aula_consumida = False

    db.add(aluno_plano)
    db.add(vinculo)


def garantir_cobranca_atendimento(db: Session, agendamento: Agendamento, servico: Servico):
    """Uma cobrança por atendimento pago individual; planos têm cobrança da matrícula."""
    if not agendamento.ativo or agendamento.tipo_atendimento not in {"normal", "avulsa"}:
        return None
    if agendamento.status not in {"presente", "em_atendimento", "concluido"}:
        return None
    existente = db.query(ContaReceber).filter_by(agendamento_id=agendamento.id).first()
    if existente:
        if not existente.ativo or existente.status == "cancelado":
            raise HTTPException(409, "Cobrança vinculada cancelada ou inativa. Regularize no financeiro antes de prosseguir.")
        return existente
    valor = agendamento.valor_cobrado
    if valor is None:
        valor = agendamento.valor_tabela
    if valor is None or valor <= 0:
        raise HTTPException(400, "Configure um valor positivo para o serviço antes de registrar a presença. Para atendimento gratuito, utilize cortesia ou experimental.")
    agendamento.valor_cobrado = valor
    hoje = datetime.now(ZoneInfo("America/Sao_Paulo")).date()
    conta = ContaReceber(
        paciente_id=agendamento.paciente_id,
        agendamento_id=agendamento.id,
        descricao=f"{servico.nome[:145]} - Agendamento #{agendamento.id}",
        categoria="Aula avulsa" if agendamento.tipo_atendimento == "avulsa" else "Atendimento",
        valor=valor,
        vencimento=hoje if agendamento.status != "concluido" else agendamento.data,
        status="pendente",
        observacoes="Cobrança automática vinculada à agenda.",
        ativo=True,
    )
    db.add(conta)
    db.flush()
    return conta


@router.post(
    "",
    response_model=AgendamentoResposta,
)
def criar_agendamento(
    dados: AgendamentoCriar,
    db: Session = Depends(get_db),
):
    validar_horarios(
        dados.hora_inicio,
        dados.hora_fim,
    )

    validar_status(dados.status)

    validar_tipo_atendimento(
        dados.tipo_atendimento
    )

    validar_paciente(
        dados.paciente_id,
        db,
    )

    validar_profissional(
        dados.profissional_id,
        db,
    )

    servico = validar_servico(
        dados.servico_id,
        db,
    )

    verificar_conflito(
        db=db,
        profissional_id=dados.profissional_id,
        paciente_id=dados.paciente_id,
        servico=servico,
        data=dados.data,
        hora_inicio=dados.hora_inicio,
        hora_fim=dados.hora_fim,
        status=dados.status,
        ativo=dados.ativo,
    )

    motivo_cortesia = None
    campanha_cortesia = None
    aluno_plano = None

    valor_tabela = converter_valor_servico(
        servico.valor
    )

    valor_cobrado = None

    if dados.tipo_atendimento == "cortesia":
        if not dados.motivo_cortesia or not dados.motivo_cortesia.strip():
            raise HTTPException(
                status_code=400,
                detail="Informe o motivo da cortesia/brinde.",
            )

        motivo_cortesia = dados.motivo_cortesia.strip()

        campanha_cortesia = (
            dados.campanha_cortesia.strip()
            if dados.campanha_cortesia
            else None
        )

        valor_cobrado = Decimal("0.00")

    elif dados.tipo_atendimento == "plano":
        if not dados.aluno_plano_id:
            raise HTTPException(
                status_code=400,
                detail="Informe o plano ativo do aluno para este atendimento.",
            )

        aluno_plano = validar_plano_aluno(
            dados.aluno_plano_id,
            dados.paciente_id,
            dados.data,
            db,
        )

        validar_modalidade_plano(db, servico, aluno_plano)

        valor_cobrado = Decimal("0.00")

    elif dados.tipo_atendimento == "experimental":
        valor_cobrado = Decimal("0.00")

    elif dados.tipo_atendimento == "avulsa":
        valor_cobrado = valor_tabela

    else:
        valor_cobrado = (
            Decimal(str(dados.valor_cobrado))
            if dados.valor_cobrado is not None
            else valor_tabela
        )

    agendamento = Agendamento(
        paciente_id=dados.paciente_id,
        profissional_id=dados.profissional_id,
        servico_id=dados.servico_id,
        data=dados.data,
        hora_inicio=dados.hora_inicio,
        hora_fim=dados.hora_fim,
        status=dados.status,
        tipo_atendimento=dados.tipo_atendimento,
        motivo_cortesia=motivo_cortesia,
        campanha_cortesia=campanha_cortesia,
        valor_tabela=valor_tabela,
        valor_cobrado=valor_cobrado,
        observacoes=dados.observacoes,
        ativo=dados.ativo,
    )

    db.add(agendamento)
    db.flush()

    if aluno_plano is not None:
        vinculo = AgendamentoPlanoPilates(
            agendamento_id=agendamento.id,
            aluno_plano_id=aluno_plano.id,
            aula_consumida=False,
        )

        db.add(vinculo)
        db.flush()

        if dados.status == "concluido":
            consumir_aula(
                agendamento,
                aluno_plano,
                vinculo,
                db,
            )

    conta = garantir_cobranca_atendimento(db, agendamento, servico)
    db.commit()
    db.refresh(agendamento)

    resposta = AgendamentoResposta.model_validate(
        agendamento
    ).model_dump()

    if aluno_plano is not None:
        resposta["aluno_plano_id"] = aluno_plano.id
    else:
        resposta["aluno_plano_id"] = None

    resposta["conta_receber_id"] = conta.id if conta else None
    return resposta


@router.get(
    "",
    response_model=list[AgendamentoResposta],
)
def listar_agendamentos(
    data: date | None = None,
    profissional_id: int | None = None,
    paciente_id: int | None = None,
    status: str | None = None,
    db: Session = Depends(get_db),
):
    consulta = db.query(Agendamento)

    if data is not None:
        consulta = consulta.filter(
            Agendamento.data == data
        )

    if profissional_id is not None:
        consulta = consulta.filter(
            Agendamento.profissional_id == profissional_id
        )

    if paciente_id is not None:
        consulta = consulta.filter(
            Agendamento.paciente_id == paciente_id
        )

    if status is not None:
        validar_status(status)
        consulta = consulta.filter(
            Agendamento.status == status
        )

    registros = consulta.order_by(Agendamento.data.asc(), Agendamento.hora_inicio.asc()).all()
    contas = dict(db.query(ContaReceber.agendamento_id, ContaReceber.id).filter(
        ContaReceber.agendamento_id.is_not(None)).all())
    respostas = []
    for registro in registros:
        dados = AgendamentoResposta.model_validate(registro).model_dump()
        dados["conta_receber_id"] = contas.get(registro.id)
        respostas.append(dados)
    return respostas


@router.get(
    "/{agendamento_id}",
    response_model=AgendamentoResposta,
)
def buscar_agendamento(
    agendamento_id: int,
    db: Session = Depends(get_db),
):
    agendamento = (
        db.query(Agendamento)
        .filter(Agendamento.id == agendamento_id)
        .first()
    )

    if not agendamento:
        raise HTTPException(
            status_code=404,
            detail="Agendamento não encontrado.",
        )

    dados = AgendamentoResposta.model_validate(agendamento).model_dump()
    conta = db.query(ContaReceber).filter_by(agendamento_id=agendamento.id).first()
    dados["conta_receber_id"] = conta.id if conta else None
    return dados


@router.put(
    "/{agendamento_id}",
    response_model=AgendamentoResposta,
)
def atualizar_agendamento(
    agendamento_id: int,
    dados: AgendamentoAtualizar,
    db: Session = Depends(get_db),
):
    agendamento = (
        db.query(Agendamento)
        .filter(Agendamento.id == agendamento_id)
        .first()
    )

    if not agendamento:
        raise HTTPException(
            status_code=404,
            detail="Agendamento não encontrado.",
        )

    vinculo = obter_vinculo_plano(
        agendamento_id,
        db,
    )

    plano_anterior = None

    if vinculo:
        plano_anterior = (
            db.query(AlunoPlanoPilates)
            .filter(
                AlunoPlanoPilates.id
                == vinculo.aluno_plano_id
            )
            .first()
        )

    status_anterior = agendamento.status

    campos = dados.model_dump(
        exclude_unset=True
    )
    conta_vinculada = db.query(ContaReceber).filter_by(agendamento_id=agendamento.id).first()
    if conta_vinculada and any(
        campo in campos and campos[campo] != getattr(agendamento, campo)
        for campo in ("paciente_id", "servico_id", "tipo_atendimento", "data")
    ):
        raise HTTPException(409, "Atendimento com cobrança vinculada. Regularize o financeiro e crie um novo agendamento se necessário.")
    if (conta_vinculada and conta_vinculada.ativo and conta_vinculada.status != "cancelado"
        and (campos.get("ativo") is False or campos.get("status") in {"cancelado", "faltou", "agendado", "confirmado"})):
        raise HTTPException(409, "Existe uma cobrança vinculada. Regularize o financeiro antes de cancelar ou desfazer a presença.")


    novo_paciente_id = campos.get(
        "paciente_id",
        agendamento.paciente_id,
    )

    novo_profissional_id = campos.get(
        "profissional_id",
        agendamento.profissional_id,
    )

    novo_servico_id = campos.get(
        "servico_id",
        agendamento.servico_id,
    )

    nova_data = campos.get(
        "data",
        agendamento.data,
    )

    nova_hora_inicio = campos.get(
        "hora_inicio",
        agendamento.hora_inicio,
    )

    nova_hora_fim = campos.get(
        "hora_fim",
        agendamento.hora_fim,
    )

    novo_status = campos.get(
        "status",
        agendamento.status,
    )

    novo_tipo_atendimento = campos.get(
        "tipo_atendimento",
        agendamento.tipo_atendimento or "normal",
    )

    novo_aluno_plano_id = campos.get(
        "aluno_plano_id",
        vinculo.aluno_plano_id if vinculo else None,
    )

    novo_motivo_cortesia = campos.get(
        "motivo_cortesia",
        agendamento.motivo_cortesia,
    )

    nova_campanha_cortesia = campos.get(
        "campanha_cortesia",
        agendamento.campanha_cortesia,
    )

    validar_horarios(
        nova_hora_inicio,
        nova_hora_fim,
    )

    validar_status(novo_status)

    validar_tipo_atendimento(
        novo_tipo_atendimento
    )

    validar_paciente(
        novo_paciente_id,
        db,
    )

    validar_profissional(
        novo_profissional_id,
        db,
    )

    servico = validar_servico(
        novo_servico_id,
        db,
    )

    valor_tabela = converter_valor_servico(
        servico.valor
    )

    if novo_tipo_atendimento == "cortesia":
        if (
            not novo_motivo_cortesia
            or not novo_motivo_cortesia.strip()
        ):
            raise HTTPException(
                status_code=400,
                detail="Informe o motivo da cortesia/brinde.",
            )

        campos["motivo_cortesia"] = (
            novo_motivo_cortesia.strip()
        )

        campos["campanha_cortesia"] = (
            nova_campanha_cortesia.strip()
            if nova_campanha_cortesia
            else None
        )

        campos["valor_tabela"] = valor_tabela
        campos["valor_cobrado"] = Decimal("0.00")

    elif novo_tipo_atendimento == "plano":
        if not novo_aluno_plano_id:
            raise HTTPException(
                status_code=400,
                detail="Informe o plano ativo do aluno para este atendimento.",
            )

        contrato_selecionado = (
            db.query(AlunoPlanoPilates)
            .filter(AlunoPlanoPilates.id == novo_aluno_plano_id)
            .first()
        )

        if (
            not contrato_selecionado
            or contrato_selecionado.paciente_id != novo_paciente_id
        ):
            raise HTTPException(
                status_code=400,
                detail="O plano não pertence ao paciente selecionado.",
            )

        validar_modalidade_plano(
            db, servico, contrato_selecionado
        )

        if (
            not vinculo
            or vinculo.aluno_plano_id
            != novo_aluno_plano_id
        ):
            novo_plano = validar_plano_aluno(
                novo_aluno_plano_id,
                novo_paciente_id,
                nova_data,
                db,
            )

            if vinculo:
                vinculo.aluno_plano_id = (
                    novo_plano.id
                )
            else:
                vinculo = AgendamentoPlanoPilates(
                    agendamento_id=agendamento.id,
                    aluno_plano_id=novo_plano.id,
                    aula_consumida=False,
                )
                db.add(vinculo)
                db.flush()

            plano_anterior = novo_plano

        campos["valor_tabela"] = valor_tabela
        campos["valor_cobrado"] = Decimal("0.00")
        campos["motivo_cortesia"] = None
        campos["campanha_cortesia"] = None

    elif novo_tipo_atendimento == "experimental":
        campos["valor_tabela"] = valor_tabela
        campos["valor_cobrado"] = Decimal("0.00")
        campos["motivo_cortesia"] = None
        campos["campanha_cortesia"] = None

    elif novo_tipo_atendimento == "avulsa":
        campos["valor_tabela"] = valor_tabela
        campos["valor_cobrado"] = agendamento.valor_cobrado if conta_vinculada else valor_tabela
        campos["motivo_cortesia"] = None
        campos["campanha_cortesia"] = None

    else:
        campos["motivo_cortesia"] = None
        campos["campanha_cortesia"] = None

        if (
            novo_servico_id != agendamento.servico_id
            or agendamento.valor_tabela is None
        ):
            campos["valor_tabela"] = valor_tabela

    if (
        novo_tipo_atendimento != "plano"
        and vinculo
        and not vinculo.aula_consumida
    ):
        db.delete(vinculo)
        vinculo = None

    verificar_conflito(
        db=db,
        profissional_id=novo_profissional_id,
        paciente_id=novo_paciente_id,
        servico=servico,
        data=nova_data,
        hora_inicio=nova_hora_inicio,
        hora_fim=nova_hora_fim,
        status=novo_status,
        ativo=campos.get("ativo", agendamento.ativo),
        agendamento_id=agendamento_id,
    )

    for campo, valor in campos.items():
        setattr(agendamento, campo, valor)

    # Check-in gera a cobrança; conclusão é um fallback para registros antigos.
    conta = db.query(ContaReceber).filter_by(agendamento_id=agendamento.id).first()
    if dados.status is not None:
        conta = garantir_cobranca_atendimento(db, agendamento, servico) or conta

    if (
        novo_tipo_atendimento == "plano"
        and vinculo
    ):
        plano_atual = (
            db.query(AlunoPlanoPilates)
            .filter(
                AlunoPlanoPilates.id
                == vinculo.aluno_plano_id
            )
            .first()
        )

        if not plano_atual:
            raise HTTPException(
                status_code=404,
                detail="Plano do aluno não encontrado.",
            )

        if (
            status_anterior != "concluido"
            and novo_status == "concluido"
        ):
            consumir_aula(
                agendamento,
                plano_atual,
                vinculo,
                db,
            )

        elif (
            status_anterior == "concluido"
            and novo_status != "concluido"
        ):
            desfazer_aula(
                agendamento,
                plano_atual,
                vinculo,
                db,
            )

    db.commit()
    db.refresh(agendamento)

    resposta = AgendamentoResposta.model_validate(
        agendamento
    ).model_dump()

    resposta["aluno_plano_id"] = (
        vinculo.aluno_plano_id
        if vinculo
        else None
    )

    resposta["conta_receber_id"] = conta.id if conta else None
    return resposta
