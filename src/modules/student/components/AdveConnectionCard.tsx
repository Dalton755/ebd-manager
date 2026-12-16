import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { toast } from "sonner";

// Vinculação opcional com o aplicativo Igreja ADVE (Missão 08.2 da Igreja ADVE).
// Só aparece quando o servidor está configurado; o código de 8 caracteres é gerado na própria Igreja ADVE.
type Status = { configured: boolean; linked: boolean; scopes: string[]; linkedAt: string | null };

const SCOPE_LABEL: Record<string, string> = {
    "ebd.class": "Sua classe, trimestre e próxima aula",
    "ebd.attendance": "Sua frequência individual",
    "ebd.grades": "Suas notas (o EBD Manager não registra notas)",
};

export function AdveConnectionCard() {
    const [status, setStatus] = useState<Status | null>(null);
    const [code, setCode] = useState("");
    const [busy, setBusy] = useState(false);

    const [version, setVersion] = useState(0);
    const load = () => setVersion((v) => v + 1);
    useEffect(() => {
        let alive = true;
        fetch("/api/adve/status", { credentials: "same-origin" })
            .then(async (r) => (r.ok ? (await r.json()) as Status : null))
            .catch(() => null)
            .then((s) => { if (alive) setStatus(s); });
        return () => { alive = false; };
    }, [version]);

    async function post(path: string, body: object) {
        setBusy(true);
        try {
            const r = await fetch(path, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            const data = await r.json().catch(() => ({})) as { error?: string };
            if (!r.ok) { toast.error(data.error ?? "Não foi possível concluir agora."); return false; }
            return true;
        } finally { setBusy(false); }
    }

    if (!status?.configured) return null;

    return (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="adve-title">
            <div className="flex items-center gap-3 border-b border-slate-200 p-4 sm:p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100"><Link2 size={20} className="text-slate-700" /></div>
                <div>
                    <h2 id="adve-title" className="font-bold text-slate-900">Aplicativo Igreja ADVE</h2>
                    <p className="text-sm text-slate-500">Mostre seus dados da EBD dentro do aplicativo da igreja. Opcional e revogável.</p>
                </div>
            </div>
            <div className="space-y-4 p-4 sm:p-6">
                {status.linked ? (
                    <>
                        <p className="text-sm text-slate-700">Conta vinculada. A Igreja ADVE pode ler somente:</p>
                        <ul className="list-disc pl-5 text-sm text-slate-700">
                            {status.scopes.map((s) => <li key={s}>{SCOPE_LABEL[s] ?? s}</li>)}
                        </ul>
                        <button type="button" disabled={busy} onClick={async () => { if (await post("/api/adve/unlink", {})) { toast.success("Vínculo removido. Seus registros da EBD continuam aqui."); load(); } }}
                            className="inline-flex min-h-12 items-center justify-center rounded-lg border border-slate-300 px-5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50">
                            Desvincular
                        </button>
                    </>
                ) : (
                    <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); if (await post("/api/adve/link", { code })) { toast.success("Conta vinculada à Igreja ADVE."); setCode(""); load(); } }}>
                        <p className="text-sm text-slate-700">No aplicativo Igreja ADVE, abra <strong>Perfil → Aplicativos conectados → EBD Manager</strong>, escolha o que autoriza e gere um código. Digite-o aqui:</p>
                        <label className="block text-sm font-medium text-slate-800" htmlFor="adve-code">Código de vinculação</label>
                        <input id="adve-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 8))} autoComplete="one-time-code" inputMode="text" maxLength={8}
                            className="h-12 w-full rounded-lg border border-slate-300 px-3 font-mono text-lg tracking-widest" placeholder="ABCD2345" />
                        <button type="submit" disabled={busy || code.length !== 8}
                            className="inline-flex min-h-12 items-center justify-center rounded-lg bg-slate-900 px-5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50">
                            Vincular conta
                        </button>
                    </form>
                )}
            </div>
        </section>
    );
}
