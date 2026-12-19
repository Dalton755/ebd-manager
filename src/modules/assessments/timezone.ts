// Datas das avaliações no fuso horário da igreja (padrão America/Sao_Paulo), independentemente do fuso do aparelho.
// O servidor guarda e compara tudo em UTC; aqui só convertemos para exibir e para ler os campos do formulário.

export const DEFAULT_TIME_ZONE = "America/Sao_Paulo";

const partsCache = new Map<string, Intl.DateTimeFormat>();
function partsFormat(timeZone: string) {
  let f = partsCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    partsCache.set(timeZone, f);
  }
  return f;
}

function wallClock(ms: number, timeZone: string) {
  const p = Object.fromEntries(partsFormat(timeZone).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}

// Diferença (ms) entre o relógio local do fuso e UTC naquele instante.
function offsetAt(ms: number, timeZone: string) {
  const w = wallClock(ms, timeZone);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000;
}

/** "2026-12-20T19:30" no fuso da igreja → ISO UTC. Vazio → null. */
export function zonedInputToUtc(value: string, timeZone = DEFAULT_TIME_ZONE): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value || "");
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = guess - offsetAt(guess, timeZone);
  const second = guess - offsetAt(t, timeZone);
  if (second !== t) t = second; // perto de mudanças de horário de verão
  return new Date(t).toISOString();
}

/** ISO UTC → "2026-12-20T19:30" no fuso da igreja (valor de <input type="datetime-local">). */
export function utcToZonedInput(iso: string | null | undefined, timeZone = DEFAULT_TIME_ZONE): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const w = wallClock(ms, timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return w.y + "-" + pad(w.mo) + "-" + pad(w.d) + "T" + pad(w.h) + ":" + pad(w.mi);
}

/** Chave do dia (AAAA-MM-DD) no fuso da igreja, para o calendário. */
export const dayKey = (iso: string, timeZone = DEFAULT_TIME_ZONE) => utcToZonedInput(iso, timeZone).slice(0, 10);

export function formatInZone(iso: string | null | undefined, timeZone = DEFAULT_TIME_ZONE, options: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" }) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", { ...options, timeZone }).format(date);
}

/** Abreviação legível do fuso (ex.: "horário de Brasília (UTC−3)"). */
export function zoneLabel(timeZone = DEFAULT_TIME_ZONE, at = Date.now()) {
  const minutes = Math.round(offsetAt(at, timeZone) / 60000);
  const sign = minutes < 0 ? "−" : "+";
  const abs = Math.abs(minutes);
  const offset = "UTC" + sign + Math.floor(abs / 60) + (abs % 60 ? ":" + String(abs % 60).padStart(2, "0") : "");
  const name = timeZone === "America/Sao_Paulo" ? "horário de Brasília" : timeZone.split("/").pop()!.replace(/_/g, " ");
  return name + " (" + offset + ")";
}
