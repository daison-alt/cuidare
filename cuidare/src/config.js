// Em domínio próprio, proxy HTTPS deve remover prefixo /api ao encaminhar à API.
const host = window.location.hostname;
const codespaces = /-5173\.app\.github\.dev$/.test(host);
const padrao = host === "localhost" || host === "127.0.0.1"
  ? "http://" + host + ":8000"
  : codespaces
    ? "https://" + host.replace(/-5173\.app\.github\.dev$/, "-8000.app.github.dev")
    : window.location.origin + "/api";
export const API_URL = new URL(import.meta.env.VITE_API_URL || padrao, window.location.origin).href.replace(/\/$/, "");

// O token é anexado automaticamente às chamadas da API.
// Isso mantém as páginas existentes protegidas sem precisar duplicar
// a mesma lógica de autenticação em cada fetch.
if (!window.__cuidareFetchProtegido) {
  const fetchOriginal = window.fetch.bind(window);

  window.fetch = (input, init = {}) => {
    const url =
      typeof input === "string"
        ? input
        : input?.url || "";

    let isApiRequest = false;
    try {
      const destino = new URL(url, window.location.origin);
      const api = new URL(API_URL);
      const caminho = api.pathname.replace(/\/$/, "");
      isApiRequest = destino.origin === api.origin &&
        (destino.pathname === caminho || destino.pathname.startsWith(caminho + "/"));
    } catch { /* URL inválida: não anexar credenciais */ }
    const token = localStorage.getItem("cuidare_token");

    if (!isApiRequest || !token) {
      return fetchOriginal(input, init);
    }

    const headers = new Headers(
      init.headers ||
        (typeof input !== "string" ? input.headers : undefined)
    );

    if (!headers.has("Authorization")) {
      headers.set("Authorization", `Bearer ${token}`);
    }

    return fetchOriginal(input, {
      ...init,
      headers,
    });
  };

  window.__cuidareFetchProtegido = true;
}
