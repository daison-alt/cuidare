from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import exists, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from typing import List
from app.database import get_db
from app.models.recibo_nfse import OrigemNFSe, ReciboNFSe
from app.models.recebimento_conta import RecebimentoConta
from app.models.conta_receber import ContaReceber
from app.models.paciente import Paciente
from app.schemas.recibo_nfse import ReciboNFSeCreate, ReciboNFSeResponse, RegistroPortal
from app.security.autorizacao import exigir_permissao

router = APIRouter(prefix="/recibos", tags=["Central de Recibos e NFS-e"])

@router.get("", response_model=List[ReciboNFSeResponse], dependencies=[Depends(exigir_permissao("gestao_fiscal.visualizar"))])
def listar_recibos(db: Session = Depends(get_db)):
    return db.query(ReciboNFSe).order_by(ReciboNFSe.data_emissao.desc()).all()

@router.post("", response_model=ReciboNFSeResponse, dependencies=[Depends(exigir_permissao("gestao_fiscal.criar"))])
def criar_recibo(dados: ReciboNFSeCreate, db: Session = Depends(get_db)):
    novo_recibo = ReciboNFSe(**dados.dict())
    db.add(novo_recibo)
    db.commit()
    db.refresh(novo_recibo)
    return novo_recibo

@router.post("/recebimento/{recebimento_id}", response_model=ReciboNFSeResponse,
             dependencies=[Depends(exigir_permissao("financeiro.receber"))])
def criar_nfse_do_recebimento(
    recebimento_id: int,
    db: Session = Depends(get_db),
):
    recebimento = (
        db.query(RecebimentoConta)
        .filter(
            RecebimentoConta.id == recebimento_id,
            RecebimentoConta.ativo.is_(True),
        )
        .first()
    )

    if not recebimento:
        raise HTTPException(
            status_code=404,
            detail="Recebimento não encontrado.",
        )

    conta = (
        db.query(ContaReceber)
        .filter(
            ContaReceber.id == recebimento.conta_receber_id,
            ContaReceber.ativo.is_(True),
        )
        .first()
    )

    if not conta:
        raise HTTPException(
            status_code=404,
            detail="Conta a receber não encontrada.",
        )

    paciente = None

    if conta.paciente_id:
        paciente = (
            db.query(Paciente)
            .filter(
                Paciente.id == conta.paciente_id,
                Paciente.ativo.is_(True),
            )
            .first()
        )

    if not paciente:
        raise HTTPException(
            status_code=400,
            detail="Não é possível emitir a NFS-e porque o recebimento não possui paciente vinculado.",
        )

    origem = db.get(OrigemNFSe, recebimento_id)
    if origem:
        return db.get(ReciboNFSe, origem.recibo_id)

    nova_nfse = ReciboNFSe(
        paciente_id=paciente.id,
        paciente_nome=paciente.nome,
        paciente_cpf=paciente.cpf or "",
        paciente_email=paciente.email,
        valor=float(recebimento.valor_total or 0),
        servico_descricao=conta.descricao,
        status_recibo="Emitido",
        status_nfse="Pendente",
    )

    try:
        db.add(nova_nfse)
        db.flush()
        db.add(OrigemNFSe(recebimento_id=recebimento_id, recibo_id=nova_nfse.id))
        db.commit()
    except IntegrityError:
        db.rollback()
        origem = db.get(OrigemNFSe, recebimento_id)
        if origem:
            return db.get(ReciboNFSe, origem.recibo_id)
        raise
    return nova_nfse


@router.put("/{recibo_id}/registro-portal", response_model=ReciboNFSeResponse,
            dependencies=[Depends(exigir_permissao("gestao_fiscal.editar"))])
def registrar_portal(recibo_id: int, dados: RegistroPortal, db: Session = Depends(get_db)):
    # Uma única escrita condicional no SQLite impede sobrescrita e chaves repetidas.
    outra = ReciboNFSe.__table__.alias("outra")
    duplicada = exists(select(outra.c.id).where(
        outra.c.chave_nfse == dados.chave_nfse, outra.c.id != recibo_id
    ))
    simulacao = ((ReciboNFSe.status_nfse == "Emitida")
                 & (ReciboNFSe.numero_nfse == f"NFE-{recibo_id}0092"))
    resultado = db.execute(update(ReciboNFSe).where(
        ReciboNFSe.id == recibo_id, ReciboNFSe.chave_nfse.is_(None),
        ReciboNFSe.status_nfse.in_(["Pendente", "Erro"]) | simulacao,
        ~duplicada,
    ).values(status_nfse="Registrada no portal", numero_nfse=dados.numero_nfse,
             chave_nfse=dados.chave_nfse, url_pdf_nfse=None, mensagem_erro_nfse=None)
      .execution_options(synchronize_session=False))
    db.commit()
    recibo = db.get(ReciboNFSe, recibo_id)
    if recibo is None:
        raise HTTPException(404, "Preparo não encontrado.")
    if resultado.rowcount or (recibo.status_nfse == "Registrada no portal"
                              and recibo.chave_nfse == dados.chave_nfse
                              and recibo.numero_nfse == dados.numero_nfse):
        return recibo
    raise HTTPException(409, "Confira o status do preparo e se a chave já foi registrada.")
