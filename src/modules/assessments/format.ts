const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? dateTime.format(date) : "—";
}

export function formatDuration(minutes: number | null | undefined) {
  if (!minutes) return "Sem limite";
  if (minutes < 60) return minutes + " min";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h + " h" + (m ? " " + m + " min" : "");
}

export const formatScore = (value: number) => value.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
