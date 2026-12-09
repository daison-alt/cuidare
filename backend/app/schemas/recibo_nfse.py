from pydantic import BaseModel, EmailStr, Field, model_validator
from typing import Optional
from datetime import datetime

class ReciboNFSeBase(BaseModel):
    paciente_id: int
    paciente_nome: str
    paciente_cpf: str
    paciente_email: Optional[EmailStr] = None
    valor: float
    servico_descricao: str

class ReciboNFSeCreate(ReciboNFSeBase):
    pass

class ReciboNFSeResponse(ReciboNFSeBase):
    id: int
    data_emissao: datetime
    status_recibo: str
    status_nfse: str
    numero_nfse: Optional[str] = None
    chave_nfse: Optional[str] = None
    url_pdf_nfse: Optional[str] = None
    mensagem_erro_nfse: Optional[str] = None

    class Config:
        from_attributes = True

    @model_validator(mode="after")
    def identificar_simulacao(self):
        if (self.status_nfse == "Emitida" and not self.chave_nfse
                and self.numero_nfse == f"NFE-{self.id}0092"):
            self.status_nfse = "Simulação antiga"
            self.numero_nfse = None
            self.url_pdf_nfse = None
        return self


class RegistroPortal(BaseModel):
    numero_nfse: str = Field(pattern=r"^[0-9]{1,20}$")
    chave_nfse: str = Field(pattern=r"^[A-Z0-9]{50}$")
