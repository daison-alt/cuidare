// Timestamps dos modelos DateTime armazenados em UTC sem offset.
export function instanteUTC(valor) {
  if (valor instanceof Date) return valor;
  if (valor == null || valor === "") return new Date(NaN);
  if (typeof valor === "number") return new Date(valor);
  const texto = String(valor);
  const semFuso = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(texto);
  return new Date(semFuso ? texto.replace(" ", "T") + "Z" : texto);
}
const FUSO = "America/Sao_Paulo";
export function diaBrasilia(valor) {
  const d = instanteUTC(valor);
  if (Number.isNaN(d.getTime())) return "";
  const partes = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const p = Object.fromEntries(partes.map(x => [x.type, x.value]));
  return [p.year, p.month, p.day].join("-");
}
export function dataHoraBrasilia(valor) {
  const d = instanteUTC(valor);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString("pt-BR", { timeZone: FUSO, dateStyle: "short", timeStyle: "short" });
}
export function dataBrasilia(valor) {
  if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor.split("-").reverse().join("/");
  const d = instanteUTC(valor);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("pt-BR", { timeZone: FUSO });
}
