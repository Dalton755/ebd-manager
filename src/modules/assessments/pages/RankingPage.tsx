// Missão 07: ranking com pódio, tipos (igreja, classe, avaliação, trimestre, período), critérios transparentes
// e configuração do administrador. A visão do aluno vem pronta do servidor (anonimizada ou limitada conforme a configuração).
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Info, Settings2, Trophy } from "lucide-react";
import { toast } from "sonner";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { AnalyticsTabs, EmptyState, ExportMenu, Pager } from "../components/analytics";
import { Podium } from "../components/charts";
import { Toggle } from "../components/form";
import { AnalyticsService, RANKING_TYPES, VISIBILITY_LABEL, apiParams, useAnalyticsOptions, useKeyedLoad, type Ranking, type RankingConfig, type RankingType, type RankingVisibility } from "../analytics";
import { errorText, formatNumber } from "../grading";
import { useAssessmentScope } from "../useAssessmentScope";
import { inputClass, primaryButton, secondaryButton, td, th } from "../ui";

const minutes = (s: number | null | undefined) => (s === null || s === undefined ? "—" : s < 60 ? s + " s" : formatNumber(s / 60, 1) + " min");

export function RankingPage() {
  const { scope, error: scopeError } = useAssessmentScope();
  const [params, setParams] = useSearchParams();
  const tipo = (params.get("tipo") as RankingType) || "igreja";
  const student = scope?.perfil === "ALUNO";
  const query = useMemo(() => {
    const q = apiParams(params, ["avaliacao_id", "classe_id", "trimestre_id", "de", "ate"]);
    q.set("tipo", tipo);
    return q.toString();
  }, [params, tipo]);
  const [showConfig, setShowConfig] = useState(false);
  const [revision, setRevision] = useState(0);
  const [moreBusy, setMoreBusy] = useState(false);
  const needs = tipo === "avaliacao" ? "avaliacao_id" : tipo === "trimestre" ? "trimestre_id" : tipo === "classe" && !student ? "classe_id" : tipo === "periodo" ? "de" : null;
  const ready = !needs || !!(needs === "de" ? params.get("de") && params.get("ate") : params.get(needs));
  const loaded = useKeyedLoad<Ranking>(query + "|" + revision, () => AnalyticsService.ranking(new URLSearchParams(query)), !!scope && ready);
  const data = ready ? loaded.data : null;
  const error = ready ? loaded.error : "";
  const loading = loaded.loading || moreBusy;
  const more = () => {
    const q = new URLSearchParams(query); q.set("pagina", String((data?.pagina ?? 1) + 1));
    setMoreBusy(true);
    AnalyticsService.ranking(q).then(d => loaded.update(x => ({ ...d, itens: [...x.itens, ...d.itens] }))).catch(e => toast.error(errorText(e))).finally(() => setMoreBusy(false));
  };
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); if (v) n.set(k, v); else n.delete(k); n.delete("pagina"); setParams(n, { replace: true }); };

  if (scopeError) return <ErrorBlock message={scopeError} />;
  if (!scope) return <LoadingBlock label="Carregando ranking..." />;
  return (
    <div className="space-y-4 sm:space-y-6">
      {student ? <Link to="/avaliacoes" className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={18} aria-hidden /> Avaliações</Link> : <AnalyticsTabs />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title="Ranking" icon={Trophy} subtitle={student ? "Sua posição entre os participantes, considerando apenas resultados finais já divulgados." : "Classificação pelos resultados finais, com critérios de desempate transparentes."} />
        {!student && (
          <div className="flex gap-2">
            <ExportMenu params={new URLSearchParams(query)} canExport={!!scope.capacidades.exportar && !!data} types={["ranking"]} />
            {scope.perfil === "ADMIN" && <button type="button" className={secondaryButton} onClick={() => setShowConfig(s => !s)} aria-expanded={showConfig}><Settings2 size={16} aria-hidden /> Configurar</button>}
          </div>
        )}
      </div>
      {showConfig && <ConfigPanel onSaved={() => { setShowConfig(false); setRevision(r => r + 1); }} />}
      <TypePicker tipo={tipo} student={student} params={params} onType={v => { const n = new URLSearchParams(); n.set("tipo", v); setParams(n, { replace: true }); }} onSet={set} />
      {data && !data.configuracao.habilitado && !student && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-200">O ranking está desabilitado: somente o administrador o vê, para conferência.</p>}
      {error && <ErrorBlock message={error} />}
      {!ready && <EmptyState title="Complete a escolha" text={tipo === "periodo" ? "Informe o início e o fim do período." : "Escolha " + (tipo === "avaliacao" ? "a avaliação" : tipo === "trimestre" ? "o trimestre" : "a classe") + " para ver o ranking."} />}
      {ready && loading && !data && <LoadingBlock label="Calculando posições..." />}
      {data && (
        <div className={"space-y-4 sm:space-y-6 " + (loading ? "opacity-60" : "")}>
          {student && data.minha_posicao && (
            <div className="rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 p-5 text-white shadow-md">
              <p className="text-sm text-blue-100">Sua posição</p>
              <p className="mt-1 text-4xl font-extrabold tabular-nums">{data.minha_posicao.posicao}º <span className="text-base font-semibold text-blue-100">de {data.total}</span></p>
              <p className="mt-1 text-sm text-blue-50">Média {formatNumber(data.minha_posicao.media)}% em {data.minha_posicao.avaliacoes} avaliação(ões){data.minha_posicao.empatado ? " · posição empatada" : ""}</p>
            </div>
          )}
          {student && !data.minha_posicao && <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Você ainda não tem resultados finais divulgados que participem do ranking.</p>}
          {!data.itens.length && !student && <EmptyState title="Sem resultados finais" text="Ainda não há resultados finais para este ranking." />}
          {data.podio_autorizado && !!(student ? data.itens : data.podio ?? []).length && (
            <section className="rounded-2xl border border-slate-200/80 bg-white p-4 pt-5 shadow-sm sm:p-6">
              <Podium rows={(student ? data.itens.filter(r => r.posicao <= 3) : data.podio ?? []).map(r => ({ posicao: r.posicao, nome: r.nome, media: r.media, classe: r.classe, voce: r.voce }))} />
            </section>
          )}
          {!!data.itens.length && (
            <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm" aria-label="Classificação">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px]">
                  <thead><tr className="bg-slate-50/80"><th className={th}>Posição</th><th className={th}>Aluno</th>{!student && <th className={th}>Classe</th>}<th className={th}>Média</th><th className={th}>Avaliações</th>{!student && <th className={th}>Tempo médio</th>}</tr></thead>
                  <tbody>{data.itens.map((r, k) => (
                    <tr key={(r.aluno_id ?? r.nome) + k} className={"border-t border-slate-100 " + (r.voce ? "bg-blue-50/70" : "")}>
                      <td className={td + " font-bold text-slate-900"}>{r.posicao}º{r.empatado && <span className="ml-1 text-[11px] font-semibold text-slate-500">empate</span>}</td>
                      <td className={td + " font-semibold text-slate-900"}>{!student && r.aluno_id ? <Link className="hover:text-blue-700 hover:underline" to={"/avaliacoes/analises/alunos/" + r.aluno_id}>{r.nome}</Link> : r.nome}{r.voce && " (você)"}</td>
                      {!student && <td className={td}>{r.classe ?? "—"}</td>}
                      <td className={td}>{formatNumber(r.media)}%</td><td className={td}>{r.avaliacoes}</td>{!student && <td className={td}>{minutes(r.tempo_medio)}</td>}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </section>
          )}
          {!student && !!data.itens.length && <Pager total={data.total} shown={data.itens.length} more={!!data.tem_mais} loading={loading} onMore={more} noun="alunos" />}
          <details className="rounded-2xl border border-slate-200/80 bg-white p-4 text-sm shadow-sm">
            <summary className="flex cursor-pointer items-center gap-2 font-semibold text-slate-700"><Info size={16} aria-hidden /> Critérios do ranking e desempate</summary>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-slate-700">{data.criterios.map(c => <li key={c}>{c}</li>)}</ol>
          </details>
        </div>
      )}
    </div>
  );
}

function TypePicker({ tipo, student, params, onType, onSet }: { tipo: RankingType; student: boolean; params: URLSearchParams; onType: (v: RankingType) => void; onSet: (k: string, v: string) => void }) {
  const options = useAnalyticsOptions();
  const types = student ? RANKING_TYPES.filter(t => t.value === "igreja" || t.value === "classe") : RANKING_TYPES;
  return (
    <section className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-4">
      <div role="radiogroup" aria-label="Tipo de ranking" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {types.map(t => (
          <button key={t.value} type="button" role="radio" aria-checked={tipo === t.value} onClick={() => onType(t.value)}
            className={"min-h-[40px] shrink-0 rounded-full px-4 text-sm font-semibold transition " + (tipo === t.value ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200")}>
            {t.value === "classe" && student ? "Minha classe" : t.label}
          </button>
        ))}
      </div>
      {!student && tipo !== "igreja" && (
        <div className="grid gap-3 sm:grid-cols-2">
          {tipo === "avaliacao" && <Pick label="Avaliação" value={params.get("avaliacao_id") ?? ""} list={options?.avaliacoes} onChange={v => onSet("avaliacao_id", v)} />}
          {tipo === "classe" && <Pick label="Classe" value={params.get("classe_id") ?? ""} list={options?.classes} onChange={v => onSet("classe_id", v)} />}
          {tipo === "trimestre" && <Pick label="Trimestre" value={params.get("trimestre_id") ?? ""} list={options?.trimestres} onChange={v => onSet("trimestre_id", v)} />}
          {tipo === "periodo" && <>
            <label className="block text-sm font-semibold text-slate-700">De<input type="date" className={inputClass + " mt-1"} value={params.get("de") ?? ""} onChange={e => onSet("de", e.target.value)} /></label>
            <label className="block text-sm font-semibold text-slate-700">Até<input type="date" className={inputClass + " mt-1"} value={params.get("ate") ?? ""} onChange={e => onSet("ate", e.target.value)} /></label>
          </>}
        </div>
      )}
    </section>
  );
}

function Pick({ label, value, list, onChange }: { label: string; value: string; list?: Array<{ id: string; nome: string }>; onChange: (v: string) => void }) {
  return (
    <label className="block text-sm font-semibold text-slate-700">{label}
      <select className={inputClass + " mt-1"} value={value} onChange={e => onChange(e.target.value)} disabled={!list}>
        <option value="">Escolha…</option>
        {(list ?? []).map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
      </select>
    </label>
  );
}

function ConfigPanel({ onSaved }: { onSaved: () => void }) {
  const [cfg, setCfg] = useState<RankingConfig | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { AnalyticsService.rankingConfig().then(setCfg).catch(e => toast.error(errorText(e))); }, []);
  if (!cfg) return <LoadingBlock label="Carregando configuração..." />;
  const save = async () => {
    setSaving(true);
    try { setCfg(await AnalyticsService.saveRankingConfig({ habilitado: cfg.habilitado, visibilidade_alunos: cfg.visibilidade_alunos, posicoes: cfg.posicoes, desempate_tempo: !!cfg.desempate_tempo })); toast.success("Configuração do ranking salva."); onSaved(); }
    catch (e) { toast.error(errorText(e)); }
    finally { setSaving(false); }
  };
  return (
    <section className="space-y-4 rounded-2xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5" aria-label="Configuração do ranking">
      <h2 className="flex items-center gap-2 text-base font-bold text-slate-900"><Settings2 size={18} aria-hidden /> Configuração do ranking</h2>
      <div className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
        <Toggle label="Ranking habilitado" hint="Desabilitado, somente o administrador consegue visualizar." checked={cfg.habilitado} onChange={v => setCfg({ ...cfg, habilitado: v })} />
        <Toggle label="Usar o tempo como desempate" hint="Desligado, alunos com o mesmo desempenho pedagógico ficam empatados. Ligado, o menor tempo médio desempata, sempre depois da média e da participação." checked={!!cfg.desempate_tempo} onChange={v => setCfg({ ...cfg, desempate_tempo: v })} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold text-slate-700">Visibilidade para alunos</legend>
        {(Object.keys(VISIBILITY_LABEL) as RankingVisibility[]).map(v => (
          <label key={v} className={"flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 ring-1 ring-inset " + (cfg.visibilidade_alunos === v ? "bg-blue-50 ring-blue-200" : "ring-slate-200 hover:bg-slate-50")}>
            <input type="radio" name="visibilidade" className="mt-1" checked={cfg.visibilidade_alunos === v} onChange={() => setCfg({ ...cfg, visibilidade_alunos: v })} />
            <span><span className="block text-sm font-semibold text-slate-800">{VISIBILITY_LABEL[v].label}</span><span className="block text-xs text-slate-500">{VISIBILITY_LABEL[v].hint}</span></span>
          </label>
        ))}
        <p className="text-xs text-slate-500">Para alunos, só entram avaliações com resultado divulgado, nota visível e a opção “Exibir ranking” marcada na própria avaliação.</p>
      </fieldset>
      <label className="block text-sm font-semibold text-slate-700">Quantidade de posições exibidas aos alunos
        <input type="number" min={3} max={100} className={inputClass + " mt-1 sm:w-40"} value={cfg.posicoes} onChange={e => setCfg({ ...cfg, posicoes: Number(e.target.value) })} />
      </label>
      <button type="button" className={primaryButton} onClick={save} disabled={saving || cfg.posicoes < 3 || cfg.posicoes > 100}>{saving ? "Salvando..." : "Salvar configuração"}</button>
    </section>
  );
}
