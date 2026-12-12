import os
import json

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from app.database import Base, engine
from app.models.configuracao_fiscal import ConfiguracaoFiscal
from app.models.paciente import Paciente
from app.models.prontuario import Prontuario
from app.models.avaliacao_fisioterapeutica import AvaliacaoFisioterapeutica  # CUIDARE_AVALIACAO_FISIO_V1
from app.models.evolucao import Evolucao
from app.models.agendamento import Agendamento
from app.models.agendamento_plano_pilates import AgendamentoPlanoPilates
from app.models.servico import Servico
from app.models.conta_receber import ContaReceber
from app.models.cobranca_plano_pilates import CobrancaPlanoPilates
from app.models.parcela_plano_pilates import ParcelaPlanoPilates  # CUIDARE_PARCELAS_PILATES_V1  # CUIDARE_COBRANCA_PILATES_V1
from app.models.recebimento_conta import RecebimentoConta
from app.models.recebimento_conta_forma import RecebimentoContaForma
from app.models.auditoria_estorno import AuditoriaEstorno
from app.models.caixa import Caixa
from app.models.movimentacao_caixa import MovimentacaoCaixa
from app.models.conferencia_caixa import ConferenciaCaixa
from app.models.estoque_produto import EstoqueProduto
from app.models.movimentacao_estoque import MovimentacaoEstoque
from app.models.configuracao_sistema import ConfiguracaoSistema
from app.models.configuracao_cuidare_ia import ConfiguracaoCuidareIA
from app.models.uso_cuidare_ia import UsoCuidareIA
from app.models.plano_pilates import PlanoPilates
from app.models.aluno_plano_pilates import AlunoPlanoPilates
from app.routers.usuarios import router as usuarios_router
from app.routers.recuperacao_senha import router as recuperacao_senha_router
from app.routers.auth import router as auth_router
from app.routers.gestao_fiscal import router as gestao_fiscal_router
from app.routers.configuracao_fiscal import router as configuracao_fiscal_router
from app.routers.pacientes import router as pacientes_router
from app.routers.prontuarios import router as prontuarios_router
from app.routers.avaliacoes_fisioterapeuticas import router as avaliacoes_fisioterapeuticas_router
from app.routers.evolucoes import router as evolucoes_router
from app.routers.agendamentos import router as agendamentos_router
from app.routers.agenda_financeiro import router as agenda_financeiro_router
from app.routers.servicos import router as servicos_router
from app.routers.contas_receber import router as contas_receber_router
from app.routers.recebimentos_conta import router as recebimentos_conta_router
from app.routers.recebimento_lote import router as recebimento_lote_router  # CUIDARE_RECEBIMENTO_LOTE_V1
from app.routers.conciliacao_financeira import router as conciliacao_financeira_router  # CUIDARE_CONCILIACAO_LEITURA_V1
from app.routers.contas_pagar import router as contas_pagar_router
from app.routers.caixa import router as caixa_router
from app.routers.conferencia_caixa import router as conferencia_caixa_router
from app.routers.estoque import router as estoque_router
from app.routers.configuracao_sistema import router as configuracao_sistema_router
from app.routers.cuidare_ia import router as cuidare_ia_router
from app.routers.planos_pilates import router as planos_pilates_router
from app.routers.alunos_planos_pilates import router as alunos_planos_pilates_router
from app.routers.matriculas_inteligentes import router as matriculas_inteligentes_router
from app.routers.recibo_pdf import router as recibo_pdf_router
from app.routers import campanhas
from app.routers import indicacoes
from app.routers import configuracao
from app.routers import recibo_nfse
from app.routers import contrato
from app.security.auth import verificar_token
from app.security.permissoes import tem_permissao


from app.routers.modulo_fiscal import router as modulo_fiscal_router
from app.routers.tributacao_servicos import router as tributacao_servicos_router
from app.routers.nfse_preparacao import router as nfse_preparacao_router

Base.metadata.create_all(bind=engine)


# SQLite: create_all não adiciona colunas a tabelas existentes.
with engine.connect() as conn:
    conn.exec_driver_sql("BEGIN IMMEDIATE")
    colunas = conn.exec_driver_sql("PRAGMA table_info(tributacao_servico_versoes)")
    if "ctrib_nac" not in {col[1] for col in colunas}:
        conn.exec_driver_sql("ALTER TABLE tributacao_servico_versoes ADD COLUMN ctrib_nac VARCHAR(6)")
    colunas_usuario = conn.exec_driver_sql("PRAGMA table_info(usuarios)")
    if "versao_sessao" not in {col[1] for col in colunas_usuario}:
        conn.exec_driver_sql("ALTER TABLE usuarios ADD COLUMN versao_sessao INTEGER NOT NULL DEFAULT 0")
    conn.commit()


app = FastAPI(
    title="Cuidare API",
    version="1.0.0",
)


cors_origins_env = os.getenv("CUIDARE_CORS_ORIGINS", "*")
cors_origins = [origem.strip() for origem in cors_origins_env.split(",") if origem.strip()]




ROTAS_PUBLICAS = {
    "/",
    "/health",
    "/auth/login",
    "/auth/recuperar-senha",
    "/auth/redefinir-senha",
    "/configuracoes/identidade",
}


PERMISSOES_AGENDA = {
    "GET": "agenda.visualizar",
    "POST": "agenda.criar",
    "PUT": "agenda.editar",
    "PATCH": "agenda.editar",
    "DELETE": "agenda.editar",
}

PERMISSOES_CAIXA = {
    ("GET", "/caixa/proximo-troco"): "caixa.visualizar",
    ("GET", "/caixa/aberto"): "caixa.visualizar",
    ("POST", "/caixa/abrir"): "caixa.abrir",
    ("POST", "/caixa/fechar"): "caixa.fechar",
    ("GET", "/caixa/movimentacoes"): "caixa.visualizar",
    ("GET", "/caixa/saldo"): "caixa.visualizar",
    ("GET", "/caixa/historico"): "caixa.visualizar",
    ("GET", "/caixa/conferencia"): "caixa.conferencia",
    ("POST", "/caixa/conferencia"): "caixa.conferencia",
}

PERMISSOES_MOVIMENTACAO = {
    "entrada": "caixa.entrada",
    "saida": "caixa.saida",
    "suprimento": "caixa.suprimento",
    "sangria": "caixa.sangria",
}


PERMISSOES_CLINICAS = {
    "/prontuarios": {
        "GET": "prontuarios.visualizar",
        "POST": "prontuarios.criar",
        "PUT": "prontuarios.editar",
        "PATCH": "prontuarios.editar",
        "DELETE": "prontuarios.editar",
    },
    "/evolucoes": {
        "GET": "prontuarios.visualizar",
        "POST": "prontuarios.criar",
        "PUT": "prontuarios.editar",
        "PATCH": "prontuarios.editar",
        "DELETE": "prontuarios.editar",
    },
}

PERMISSOES_SERVICOS = {
    "GET": "servicos.visualizar",
    "POST": "servicos.criar",
    "PUT": "servicos.editar",
    "PATCH": "servicos.editar",
    "DELETE": "servicos.editar",
}

PERMISSOES_MARKETING = {
    "/campanhas": {
        "GET": "marketing.visualizar",
        "POST": "marketing.criar",
    },
    "/indicacoes": {
        "GET": "marketing.visualizar",
        "POST": "marketing.criar",
        "DELETE": "marketing.editar",
    },
}


def caminho_dentro_da_rota(caminho: str, prefixo: str) -> bool:
    return caminho == prefixo or caminho.startswith(prefixo + "/")


def usuario_tem_permissao(payload, permissao: str) -> bool:
    perfil = str(payload.get("perfil", "")).strip().lower()
    return bool(perfil and tem_permissao(perfil, permissao))


def resposta_sem_permissao():
    return JSONResponse(
        status_code=403,
        content={"detail": "Usuário sem permissão para esta operação."},
    )


@app.middleware("http")
async def proteger_api(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)

    if request.url.path in ROTAS_PUBLICAS or request.url.path.startswith(
        "/configuracoes/identidade/logo/"
    ):
        return await call_next(request)

    authorization = request.headers.get("Authorization", "")

    if not authorization.startswith("Bearer "):
        return JSONResponse(
            status_code=401,
            content={"detail": "Autenticação necessária."},
        )

    token = authorization[7:].strip()

    if not token:
        return JSONResponse(
            status_code=401,
            content={"detail": "Token de autenticação ausente."},
        )

    try:
        payload = await run_in_threadpool(verificar_token, token)
    except ValueError:
        return JSONResponse(
            status_code=401,
            content={"detail": "Token inválido ou expirado."},
        )

    if request.url.path.split("/")[1] in {
        "tributacao-servicos", "modulo-fiscal", "nfse-preparacao",
        "configuracao-fiscal", "gestao-fiscal",
    }:
        acao = "visualizar" if request.method == "GET" else "editar"
        if not usuario_tem_permissao(payload, "gestao_fiscal." + acao):
            return resposta_sem_permissao()
        try:
            request.state.usuario_id = int(payload["sub"])
        except (KeyError, TypeError, ValueError):
            return resposta_sem_permissao()

    if request.url.path == "/agendamentos" or request.url.path.startswith("/agendamentos/"):
        permissao = PERMISSOES_AGENDA.get(request.method)
        if permissao and not usuario_tem_permissao(payload, permissao):
            return resposta_sem_permissao()

    if request.url.path.startswith("/caixa"):
        permissao = PERMISSOES_CAIXA.get((request.method, request.url.path))

        if permissao and not usuario_tem_permissao(payload, permissao):
            return resposta_sem_permissao()

        if request.method == "POST" and request.url.path == "/caixa/movimentacoes":
            try:
                body = await request.body()
                dados = json.loads(body.decode("utf-8") or "{}")
                tipo = str(dados.get("tipo", "")).strip().lower()
            except (UnicodeDecodeError, json.JSONDecodeError):
                return JSONResponse(
                    status_code=400,
                    content={"detail": "Dados da movimentação inválidos."},
                )

            permissao_movimentacao = PERMISSOES_MOVIMENTACAO.get(tipo)
            if not permissao_movimentacao:
                return JSONResponse(
                    status_code=400,
                    content={"detail": "Tipo de movimentação inválido."},
                )

            if not usuario_tem_permissao(payload, permissao_movimentacao):
                return resposta_sem_permissao()


    for prefixo, mapa_permissoes in PERMISSOES_CLINICAS.items():
        if caminho_dentro_da_rota(request.url.path, prefixo):
            permissao = mapa_permissoes.get(request.method)
            if permissao and not usuario_tem_permissao(payload, permissao):
                return resposta_sem_permissao()
            break

    if caminho_dentro_da_rota(request.url.path, "/servicos"):
        permissao = PERMISSOES_SERVICOS.get(request.method)
        if permissao and not usuario_tem_permissao(payload, permissao):
            return resposta_sem_permissao()

    for prefixo, mapa_permissoes in PERMISSOES_MARKETING.items():
        if caminho_dentro_da_rota(request.url.path, prefixo):
            permissao = mapa_permissoes.get(request.method)
            if permissao and not usuario_tem_permissao(payload, permissao):
                return resposta_sem_permissao()
            break

    return await call_next(request)


# CORS externo à autenticação: respostas 401/403 também chegam ao navegador.
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(usuarios_router)
app.include_router(auth_router)
app.include_router(recuperacao_senha_router)
app.include_router(modulo_fiscal_router)
app.include_router(tributacao_servicos_router)
app.include_router(nfse_preparacao_router)
app.include_router(gestao_fiscal_router)
app.include_router(configuracao_fiscal_router)
app.include_router(pacientes_router)
app.include_router(prontuarios_router)
app.include_router(avaliacoes_fisioterapeuticas_router)
app.include_router(evolucoes_router)
app.include_router(agendamentos_router)
app.include_router(agenda_financeiro_router)
app.include_router(servicos_router)
app.include_router(recebimentos_conta_router)
app.include_router(recebimento_lote_router)
app.include_router(conciliacao_financeira_router)
app.include_router(contas_receber_router)
app.include_router(contas_pagar_router)
app.include_router(caixa_router)
app.include_router(conferencia_caixa_router)
app.include_router(estoque_router)
app.include_router(configuracao_sistema_router)
app.include_router(cuidare_ia_router)
app.include_router(planos_pilates_router)
app.include_router(alunos_planos_pilates_router)
app.include_router(matriculas_inteligentes_router)
app.include_router(recibo_pdf_router)
app.include_router(campanhas.router)
app.include_router(indicacoes.router)
app.include_router(configuracao.router)
app.include_router(recibo_nfse.router)
app.include_router(contrato.router)


@app.get("/")
def root():
    return {
        "status": "ok",
        "service": "Cuidare API",
        "message": "API funcionando corretamente.",
    }


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "Cuidare API",
    }
