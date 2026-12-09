"""Pré-checagem fiscal offline para a Fase 3B.

Não gera DPS oficial, não assina, não envia e não emite NFS-e.
Os campos e as regras de leiaute definitivo devem vir do XSD oficial vigente.
"""
from dataclasses import dataclass, asdict
from decimal import Decimal, InvalidOperation
import re


@dataclass(frozen=True)
class ResultadoPreflight:
    pronto_para_revisao: bool
    pendencias: list[str]
    avisos: list[str]
    transmissao_habilitada: bool = False

    def para_dict(self):
        return asdict(self)


def somente_digitos(valor):
    return re.sub(r"\D", "", str(valor or ""))


def cpf_cnpj_valido(valor):
    dig = somente_digitos(valor)
    if len(dig) not in (11, 14) or len(set(dig)) == 1:
        return False
    numeros = [int(c) for c in dig]
    if len(dig) == 11:
        for pos in (9, 10):
            peso = range(pos + 1, 1, -1)
            resto = (sum(a * b for a, b in zip(numeros[:pos], peso)) * 10) % 11
            if numeros[pos] != (resto if resto != 10 else 0):
                return False
        return True
    for pos, pesos in ((12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]),
                       (13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2])):
        resto = sum(a * b for a, b in zip(numeros[:pos], pesos)) % 11
        if numeros[pos] != (0 if resto < 2 else 11 - resto):
            return False
    return True


def verificar_rascunho(rascunho: dict, prestador: dict, *,
                       perfil_validado=False, ambiente="homologacao") -> ResultadoPreflight:
    """Revisa dados locais; não garante conformidade com XML/XSD oficial."""
    pendencias = []
    avisos = []
    if not cpf_cnpj_valido(prestador.get("cnpj")):
        pendencias.append("CNPJ do prestador ausente ou inválido.")
    if not (prestador.get("razao_social") or "").strip():
        pendencias.append("Razão social do prestador não informada.")
    if not re.fullmatch(r"\d{7}", somente_digitos(prestador.get("codigo_municipio"))):
        pendencias.append("Código IBGE municipal deve ter sete dígitos.")
    if not cpf_cnpj_valido(rascunho.get("tomador_documento")):
        pendencias.append("CPF/CNPJ do tomador ausente ou inválido.")
    if not (rascunho.get("tomador_nome") or "").strip():
        pendencias.append("Nome do tomador não informado.")
    if not (rascunho.get("descricao") or "").strip():
        pendencias.append("Descrição do serviço não informada.")
    valor = rascunho.get("valor_centavos")
    if type(valor) is not int or valor <= 0:
        pendencias.append("Valor em centavos deve ser um inteiro positivo.")
    if not re.fullmatch(r"\d{6}", somente_digitos(rascunho.get("codigo_tributacao_nacional"))):
        pendencias.append("cTribNac com seis dígitos ainda não informado.")
    if not rascunho.get("competencia"):
        pendencias.append("Competência do serviço não informada.")
    if not perfil_validado:
        pendencias.append("Classificação tributária ainda não validada pelo contador.")
    if ambiente not in {"homologacao", "producao_restrita"}:
        avisos.append("Ambiente informado não é de testes; transmissão continua bloqueada.")
    avisos.append("Pré-checagem local: não equivale a validação pelo XSD nem autorização da SEFIN.")
    return ResultadoPreflight(not pendencias, pendencias, avisos)


def exigir_emissao_desabilitada():
    """Barreira deliberada para impedir emissão enquanto a integração não está validada."""
    raise RuntimeError("Emissão de NFS-e desabilitada: Fase 3B apenas offline.")
