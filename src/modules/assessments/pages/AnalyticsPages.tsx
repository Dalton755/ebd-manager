// Missão 07: inteligência pedagógica (painel, classes, alunos, perfil individual e análise de questões).
// Todos os números vêm do servidor já calculados (as exportações usam as mesmas funções), sem recalcular no navegador.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowLeft, BookOpen, ChevronRight, Lightbulb, Search, ThumbsUp, TrendingUp, UserRound, Users } from "lucide-react";
import { PageHeader } from "@/shared/components/ui/PageHeader";
import { ErrorBlock, LoadingBlock } from "../components/shared";
import { AnalyticsTabs, Denominators, EmptyState, ExportMenu, FilterBar, Kpi, KpiSkeleton, Pager } from "../components/analytics";
import { BarList, ChartCard, EmptyChart, Histogram, LineChart, StackedBar } from "../components/charts";
import { BibleReferenceChips } from "../components/BibleReference";
import { AnalyticsService, DIFFICULTY, FILTER_KEYS, SERIES, SITUATION, apiParams, monthLabel, useKeyedLoad, type ClassesData, type Panel, type Paged, type Profile, type QuestionsData, type StudentRow } from "../analytics";
import { errorText, formatNumber, formatPercent } from "../grading";
import { formatDateTime } from "../format";
import { useAssessmentScope } from "../useAssessmentScope";
import { inputClass, td, th } from "../ui";

const pct = formatPercent;
const plural = (n: number, one: string, many: string) => n.toLocaleString("pt-BR") + " " + (n === 1 ? one : many);

function useFilterQuery() {
  const [params] = useSearchParams();
  return useMemo(() => apiParams(params).toString(), [params]);
}

// ---------- Painel ----------

export function AnalyticsDashboardPage() {
  const { scope } = useAssessmentScope();
  const query = useFilterQuery();
  const { data, error, loading } = useKeyedLoad<Panel>(query, () => AnalyticsService.panel(new URLSearchParams(query)));
  const i = data?.indicadores;
  return (
    <div className="space-y-4 sm:space-y-6">
      <AnalyticsTabs />
      <PageHeader title="Inteligência pedagógica" icon={Lightbulb} subtitle="Indicadores reais das avaliações corrigidas, com os filtros e permissões do seu perfil." />
      <FilterBar>
        <ExportMenu params={new URLSearchParams(query)} canExport={!!scope?.capacidades.exportar} types={["classe", "trimestral", "participacao", "questoes", "avaliacao", "individual"]} />
      </FilterBar>
      {error && <ErrorBlock message={error} />}
      {loading && !data && <KpiSkeleton count={12} />}
      {i && !i.total_avaliacoes && <EmptyState title="Sem avaliações para analisar" text="Não há avaliações publicadas e liberadas no seu escopo com estes filtros. Ausência de dados não é tratada como desempenho zero." />}
      {i && !!i.total_avaliacoes && (
        <div className={"space-y-4 sm:space-y-6 transition-opacity " + (loading ? "opacity-60" : "")} aria-busy={loading}>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-6" aria-label="Indicadores">
            <Kpi label="Avaliações" value={i.total_avaliacoes} info={data.denominadores.total_avaliacoes} />
            <Kpi label="Alunos avaliados" value={i.total_alunos_avaliados} hint={plural(i.resultados_finais, "resultado final", "resultados finais")} info={data.denominadores.alunos_avaliados} />
            <Kpi label="Participação" value={pct(i.taxa_participacao)} hint={i.iniciaram + " de " + i.base_participacao} info={data.denominadores.taxa_participacao} />
            <Kpi label="Conclusão" value={pct(i.taxa_conclusao)} hint={i.entregaram + " de " + i.iniciaram} info={data.denominadores.taxa_conclusao} />
            <Kpi label="Média geral" value={pct(i.media_geral)} tone="text-blue-700" info={data.denominadores.media_geral} />
            <Kpi label="Mediana" value={pct(i.mediana)} info={data.denominadores.mediana} />
            <Kpi label="Maior nota" value={pct(i.maior_nota)} info={data.denominadores.maior_nota} />
            <Kpi label="Menor nota" value={pct(i.menor_nota)} info={data.denominadores.menor_nota} />
            <Kpi label="Aprovação" value={pct(i.taxa_aprovacao)} hint={i.aprovados + " aprovados"} tone="text-emerald-700" info={data.denominadores.taxa_aprovacao} />
            <Kpi label="Reprovação" value={pct(i.taxa_reprovacao)} hint={i.reprovados + " abaixo da mínima"} tone={i.reprovados ? "text-rose-700" : "text-slate-900"} info={data.denominadores.taxa_reprovacao} />
            <Kpi label="Não realizadas" value={i.avaliacoes_nao_realizadas} hint="não contam como zero" tone={i.avaliacoes_nao_realizadas ? "text-amber-700" : "text-slate-900"} info={data.denominadores.nao_realizadas} />
            <Kpi label="Correções pendentes" value={i.correcoes_pendentes} hint={i.resultados_provisorios ? plural(i.resultados_provisorios, "resultado provisório", "resultados provisórios") + " fora das médias" : undefined} tone={i.correcoes_pendentes ? "text-blue-700" : "text-slate-900"} info={data.denominadores.correcoes_pendentes} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Evolução do desempenho" subtitle="Média de aproveitamento dos resultados finais por mês de aplicação."
              table={<table className="w-full"><thead><tr><th className={th}>Mês</th><th className={th}>Avaliações</th><th className={th}>Resultados</th><th className={th}>Média</th><th className={th}>Aprovação</th></tr></thead>
                <tbody>{data.evolucao.map(e => <tr key={e.mes} className="border-t border-slate-100"><td className={td}>{monthLabel(e.mes)}</td><td className={td}>{e.avaliacoes}</td><td className={td}>{e.resultados}</td><td className={td}>{pct(e.media)}</td><td className={td}>{pct(e.taxa_aprovacao)}</td></tr>)}</tbody></table>}>
              <LineChart label="Média" reference={60} points={data.evolucao.map(e => ({ label: monthLabel(e.mes), value: e.media, detail: plural(e.resultados, "resultado", "resultados") + " · aprovação " + pct(e.taxa_aprovacao ?? null) }))} />
            </ChartCard>
            <ChartCard title="Distribuição das notas" subtitle="Quantidade de resultados finais por faixa de aproveitamento."
              table={<table className="w-full"><thead><tr><th className={th}>Faixa</th><th className={th}>Resultados</th></tr></thead><tbody>{data.distribuicao.map(b => <tr key={b.faixa} className="border-t border-slate-100"><td className={td}>{b.faixa}%</td><td className={td}>{b.alunos}</td></tr>)}</tbody></table>}>
              <Histogram buckets={data.distribuicao} />
            </ChartCard>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <QuickLink to={"/avaliacoes/analises/classes"} icon={Users} title="Comparar classes" text="Médias, participação e classes que pedem acompanhamento." />
            <QuickLink to={"/avaliacoes/analises/alunos"} icon={UserRound} title="Perfil dos alunos" text="Histórico, evolução e recomendações individuais." />
            <QuickLink to={"/avaliacoes/analises/questoes"} icon={BookOpen} title="Analisar questões" text="Acertos, erros, alternativas e conteúdos a revisar." />
          </div>
          <Denominators items={data.denominadores} />
        </div>
      )}
    </div>
  );
}

function QuickLink({ to, icon: Icon, title, text }: { to: string; icon: typeof Users; title: string; text: string }) {
  const [params] = useSearchParams();
  const keep = new URLSearchParams();
  for (const k of FILTER_KEYS) { const v = params.get(k); if (v) keep.set(k, v); }
  return (
    <Link to={to + (keep.toString() ? "?" + keep : "")} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-200 hover:shadow-md">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><Icon size={22} aria-hidden /></span>
      <span className="min-w-0 flex-1"><span className="block font-bold text-slate-900">{title}</span><span className="block text-sm text-slate-500">{text}</span></span>
      <ChevronRight size={18} className="text-slate-400" aria-hidden />
    </Link>
  );
}

// ---------- Classes ----------

export function AnalyticsClassesPage() {
  const { scope } = useAssessmentScope();
  const query = useFilterQuery();
  const { data, error, loading } = useKeyedLoad<ClassesData>(query, () => AnalyticsService.classes(new URLSearchParams(query)));
  const [evoClass, setEvoClass] = useState("");
  const classes = data?.classes ?? [];
  const selected = classes.find(c => (c.classe_id ?? "") === evoClass) ?? classes[0];
  return (
    <div className="space-y-4 sm:space-y-6">
      <AnalyticsTabs />
      <PageHeader title="Análise por classe" icon={Users} subtitle="Compare médias, distribuição, participação e aprovação entre as classes do seu escopo." />
      <FilterBar keys={["trimestre_id", "de", "ate", "classe_id", "professor_id", "avaliacao_id"]}>
        <ExportMenu params={new URLSearchParams(query)} canExport={!!scope?.capacidades.exportar} types={["classe", "trimestral"]} />
      </FilterBar>
      {error && <ErrorBlock message={error} />}
      {loading && !data && <LoadingBlock label="Calculando indicadores das classes..." />}
      {data && !classes.length && <EmptyState title="Nenhuma classe com avaliações" text="Não há alunos avaliados no seu escopo com estes filtros." />}
      {data && !!classes.length && (
        <div className={"space-y-4 sm:space-y-6 " + (loading ? "opacity-60" : "")}>
          {classes.some(c => c.acompanhamento) && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900" role="status">
              <p className="flex items-center gap-2 font-bold"><AlertTriangle size={18} aria-hidden /> Classes que pedem acompanhamento pedagógico</p>
              <ul className="mt-2 space-y-1">{classes.filter(c => c.acompanhamento).map(c => <li key={c.classe_id ?? "-"}><strong>{c.classe}:</strong> {c.motivos.join("; ")}.</li>)}</ul>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Média de aproveitamento" subtitle="Resultados finais de cada classe (classe atual do aluno).">
              <BarList reference={60} rows={classes.map(c => ({ key: c.classe_id ?? "-", label: c.classe, value: c.media_geral, hint: plural(c.resultados_finais, "resultado", "resultados") + (c.amostra_insuficiente ? " · amostra pequena" : ""),
                badge: c.acompanhamento ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-inset ring-amber-200"><AlertTriangle size={11} aria-hidden /> Acompanhar</span> : undefined }))} />
            </ChartCard>
            <ChartCard title="Participação" subtitle="Alunos que iniciaram ÷ alunos esperados nas avaliações encerradas.">
              <BarList rows={classes.map(c => ({ key: c.classe_id ?? "-", label: c.classe, value: c.taxa_participacao, hint: c.iniciaram + " de " + c.base_participacao + " · " + c.avaliacoes_nao_realizadas + " não realizada(s)" }))} />
            </ChartCard>
          </div>
          <ChartCard title="Comparativo detalhado" subtitle={data.criterios_acompanhamento}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead><tr><th className={th}>Classe</th><th className={th}>Avaliações</th><th className={th}>Resultados</th><th className={th}>Média</th><th className={th}>Mediana</th><th className={th}>Maior</th><th className={th}>Menor</th><th className={th}>Aprovação</th><th className={th}>Participação</th><th className={th}>Não realizadas</th><th className={th}>Pendentes</th></tr></thead>
                <tbody>
                  {classes.map(c => (
                    <tr key={c.classe_id ?? "-"} className="border-t border-slate-100">
                      <td className={td + " font-semibold text-slate-900"}>{c.classe}</td><td className={td}>{c.total_avaliacoes}</td><td className={td}>{c.resultados_finais}</td>
                      <td className={td}>{pct(c.media_geral)}</td><td className={td}>{pct(c.mediana)}</td><td className={td}>{pct(c.maior_nota)}</td><td className={td}>{pct(c.menor_nota)}</td>
                      <td className={td}>{pct(c.taxa_aprovacao)}</td><td className={td}>{pct(c.taxa_participacao)}</td><td className={td}>{c.avaliacoes_nao_realizadas}</td><td className={td}>{c.correcoes_pendentes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Evolução das médias" subtitle="Escolha a classe para ver a média mensal."
              actions={<select aria-label="Classe da evolução" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm" value={selected?.classe_id ?? ""} onChange={e => setEvoClass(e.target.value)}>{classes.map(c => <option key={c.classe_id ?? "-"} value={c.classe_id ?? ""}>{c.classe}</option>)}</select>}>
              {selected ? <LineChart label="Média" reference={60} points={selected.evolucao.map(e => ({ label: monthLabel(e.mes), value: e.media, detail: plural(e.resultados, "resultado", "resultados") }))} /> : <EmptyChart />}
            </ChartCard>
            <ChartCard title={"Distribuição das notas" + (selected ? " · " + selected.classe : "")} subtitle="Resultados finais por faixa de aproveitamento.">
              {selected ? <Histogram buckets={selected.distribuicao} /> : <EmptyChart />}
            </ChartCard>
          </div>
          {!!data.trimestres.length && (
            <ChartCard title="Comparação entre trimestres" subtitle="Média de aproveitamento (e aprovação) de cada classe por trimestre.">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px]">
                  <thead><tr><th className={th}>Classe</th>{data.trimestres.map(t => <th key={t.id} className={th}>{t.nome}</th>)}</tr></thead>
                  <tbody>{classes.map(c => (
                    <tr key={c.classe_id ?? "-"} className="border-t border-slate-100">
                      <td className={td + " font-semibold text-slate-900"}>{c.classe}</td>
                      {data.trimestres.map(t => { const x = data.comparativo.find(v => v.classe_id === c.classe_id && v.trimestre_id === t.id); return <td key={t.id} className={td}>{x && x.resultados ? <>{pct(x.media)} <span className="text-xs text-slate-500">({pct(x.taxa_aprovacao)} aprov.)</span></> : <span className="text-slate-400">Sem dados</span>}</td>; })}
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </ChartCard>
          )}
          <Denominators items={data.denominadores} />
        </div>
      )}
    </div>
  );
}

// ---------- Alunos ----------

export function AnalyticsStudentsPage() {
  const [params, setParams] = useSearchParams();
  const query = useFilterQuery();
  const busca = params.get("busca") ?? "", ordem = params.get("ordem") ?? "nome";
  const [term, setTerm] = useState(busca);
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState("");
  useEffect(() => {
    const t = setTimeout(() => { if (term !== busca) { const n = new URLSearchParams(params); if (term) n.set("busca", term); else n.delete("busca"); setParams(n, { replace: true }); } }, 350);
    return () => clearTimeout(t);
  }, [term, busca, params, setParams]);
  const request = (page: number) => {
    const q = new URLSearchParams(query);
    if (busca) q.set("busca", busca);
    q.set("ordem", ordem); q.set("pagina", String(page));
    return AnalyticsService.students(q);
  };
  const key = query + "|" + busca + "|" + ordem;
  const { data: list, error: loadError, update } = useKeyedLoad<Paged<StudentRow>>(key, () => request(1));
  const error = loadError || moreError;
  const loading = moreBusy;
  const more = () => {
    setMoreBusy(true);
    request((list?.pagina ?? 1) + 1).then(d => update(l => ({ ...d, itens: [...l.itens, ...d.itens] }))).catch(e => setMoreError(errorText(e))).finally(() => setMoreBusy(false));
  };
  const keep = new URLSearchParams(); for (const k of FILTER_KEYS) { const v = params.get(k); if (v && k !== "aluno_id") keep.set(k, v); }
  return (
    <div className="space-y-4 sm:space-y-6">
      <AnalyticsTabs />
      <PageHeader title="Perfil pedagógico dos alunos" icon={UserRound} subtitle="Escolha um aluno para ver histórico, evolução, dificuldades e recomendações." />
      <FilterBar keys={["trimestre_id", "de", "ate", "classe_id", "professor_id", "avaliacao_id"]} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <label className="relative flex-1"><span className="sr-only">Buscar aluno</span>
          <Search size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
          <input className={inputClass + " pl-10"} placeholder="Buscar pelo nome" value={term} onChange={e => setTerm(e.target.value)} />
        </label>
        <select aria-label="Ordenar" className={inputClass + " sm:w-56"} value={ordem} onChange={e => { const n = new URLSearchParams(params); n.set("ordem", e.target.value); setParams(n, { replace: true }); }}>
          <option value="nome">Nome (A–Z)</option><option value="media_desc">Maior média</option><option value="media_asc">Menor média</option><option value="nao_realizadas">Mais avaliações não realizadas</option>
        </select>
      </div>
      {error && <ErrorBlock message={error} />}
      {!list && !error && <LoadingBlock label="Carregando alunos..." />}
      {list && !list.itens.length && <EmptyState title="Nenhum aluno encontrado" text="Não há alunos com avaliações no seu escopo para estes filtros." />}
      {list && !!list.itens.length && (
        <>
          <ul className="grid gap-2.5 lg:grid-cols-2" aria-label="Alunos">
            {list.itens.map(s => (
              <li key={s.aluno_id}>
                <Link to={"/avaliacoes/analises/alunos/" + s.aluno_id + (keep.toString() ? "?" + keep : "")} className="flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-sm transition hover:border-blue-300 hover:shadow sm:p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-600" aria-hidden>{s.nome.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-bold text-slate-900">{s.nome}</p>
                    <p className="truncate text-xs text-slate-500">{[s.classe ?? "Sem classe", plural(s.resultados_finais, "resultado", "resultados"), s.nao_realizadas ? plural(s.nao_realizadas, "não realizada", "não realizadas") : null, s.provisorios ? s.provisorios + " em correção" : null].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={"text-lg font-extrabold tabular-nums " + (s.media === null ? "text-slate-400" : s.media < 60 ? "text-rose-700" : "text-slate-900")}>{s.media === null ? "—" : pct(s.media)}</p>
                    <p className="text-[11px] text-slate-500">particip. {pct(s.taxa_participacao)}</p>
                  </div>
                  <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
          <Pager total={list.total} shown={list.itens.length} more={list.tem_mais} loading={loading} onMore={more} noun="alunos" />
        </>
      )}
    </div>
  );
}

export function StudentProfilePage() {
  const { id = "" } = useParams();
  const { scope } = useAssessmentScope();
  const [params] = useSearchParams();
  const query = useFilterQuery();
  const { data, error, loading } = useKeyedLoad<Profile>(id + "?" + query, () => AnalyticsService.profile(id, new URLSearchParams(query)));
  const exportParams = new URLSearchParams(query); exportParams.set("aluno_id", id);
  const back = new URLSearchParams(); for (const k of FILTER_KEYS) { const v = params.get(k); if (v && k !== "aluno_id") back.set(k, v); }
  if (error) return <div className="space-y-4"><AnalyticsTabs /><ErrorBlock message={error} /></div>;
  if (!data) return <div className="space-y-4"><AnalyticsTabs /><LoadingBlock label="Montando o perfil pedagógico..." /></div>;
  const i = data.indicadores;
  return (
    <div className={"space-y-4 sm:space-y-6 " + (loading ? "opacity-60" : "")}>
      <AnalyticsTabs />
      <Link to={"/avaliacoes/analises/alunos" + (back.toString() ? "?" + back : "")} className="inline-flex min-h-[40px] items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-blue-700"><ArrowLeft size={16} aria-hidden /> Todos os alunos</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <PageHeader title={data.aluno.nome} icon={UserRound} subtitle={(data.aluno.classe ?? "Sem classe") + (data.aluno.ativo ? "" : " · cadastro inativo")} />
        <ExportMenu params={exportParams} canExport={!!scope?.capacidades.exportar} types={["individual"]} />
      </div>
      <FilterBar keys={["trimestre_id", "de", "ate", "avaliacao_id"]} />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-6" aria-label="Indicadores do aluno">
        <Kpi label="Média acumulada" value={pct(i.media_acumulada)} tone="text-blue-700" info={data.denominadores.media_geral} />
        <Kpi label="Avaliações" value={i.pares_alvo} hint={plural(i.resultados_finais, "resultado final", "resultados finais")} />
        <Kpi label="Participação" value={pct(i.taxa_participacao)} hint={i.iniciaram + " de " + i.base_participacao} info={data.denominadores.taxa_participacao} />
        <Kpi label="Aprovações" value={i.aprovados} tone="text-emerald-700" hint={i.reprovados + " abaixo da mínima"} />
        <Kpi label="Não realizadas" value={i.avaliacoes_nao_realizadas} tone={i.avaliacoes_nao_realizadas ? "text-amber-700" : "text-slate-900"} hint="não contam como zero" />
        <Kpi label="Em branco" value={i.questoes_em_branco} hint={"de " + i.questoes_avaliadas + " questões"} />
      </div>
      <section className="rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 to-white p-4 shadow-sm sm:p-5" aria-label="Recomendações pedagógicas">
        <h2 className="flex items-center gap-2 text-base font-bold text-teal-900"><Lightbulb size={18} aria-hidden /> Recomendações pedagógicas</h2>
        <p className="mt-0.5 text-xs text-teal-800/80">Geradas por regras a partir dos dados do aluno (sem inteligência artificial externa). Cada uma indica o dado que a originou.</p>
        <ul className="mt-3 space-y-2">
          {data.recomendacoes.map((r, k) => <li key={k} className="rounded-xl bg-white/80 px-3 py-2 text-sm text-slate-800 ring-1 ring-inset ring-teal-100">{r.texto}<span className="ml-1 text-xs text-slate-500">(base: {r.base})</span></li>)}
        </ul>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Evolução das notas" subtitle="Aproveitamento em cada avaliação, com a média acumulada na dica."
          table={<table className="w-full"><thead><tr><th className={th}>Avaliação</th><th className={th}>Aproveitamento</th><th className={th}>Média acumulada</th></tr></thead><tbody>{data.evolucao.map(e => <tr key={e.avaliacao_id} className="border-t border-slate-100"><td className={td}>{e.avaliacao}</td><td className={td}>{pct(e.percentual)}</td><td className={td}>{pct(e.media_acumulada)}</td></tr>)}</tbody></table>}>
          <LineChart label="Aproveitamento" reference={60} points={data.evolucao.map(e => ({ label: new Date(e.data).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }), value: e.percentual, detail: e.avaliacao + " · média acumulada " + pct(e.media_acumulada) }))} />
        </ChartCard>
        <ChartCard title="Desempenho por tipo de questão" subtitle="Pontos obtidos ÷ pontos possíveis (questões anuladas fora).">
          <BarList reference={60} rows={data.desempenho_por_tipo.map(t => ({ key: t.tipo, label: t.rotulo, value: t.aproveitamento, hint: plural(t.questoes, "questão", "questões") }))} />
        </ChartCard>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ContentList title="Conteúdos com maior dificuldade" icon={<TrendingUp size={18} className="rotate-180 text-rose-600" aria-hidden />} empty="Nenhum conteúdo abaixo de 60% (com ao menos 2 questões)." items={data.dificuldades} />
        <ContentList title="Pontos fortes" icon={<ThumbsUp size={18} className="text-emerald-600" aria-hidden />} empty="Ainda não há conteúdo com 80% ou mais (com ao menos 2 questões)." items={data.pontos_fortes} />
      </div>
      <ChartCard title="Histórico de avaliações">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px]">
            <thead><tr><th className={th}>Avaliação</th><th className={th}>Aplicação</th><th className={th}>Trimestre</th><th className={th}>Situação</th><th className={th}>Aproveitamento</th><th className={th}>Nota</th><th className={th}>Tentativas</th></tr></thead>
            <tbody>{data.historico.map(h => (
              <tr key={h.avaliacao_id} className="border-t border-slate-100">
                <td className={td + " font-semibold text-slate-900"}>{h.avaliacao}</td><td className={td}>{formatDateTime(h.data)}</td><td className={td}>{h.trimestre ?? "—"}</td>
                <td className={td}><span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + (SITUATION[h.situacao]?.className ?? "")}>{SITUATION[h.situacao]?.label ?? h.situacao}</span></td>
                <td className={td}>{pct(h.percentual)}</td><td className={td}>{formatNumber(h.nota)}</td><td className={td}>{h.tentativas}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Questões não respondidas" subtitle="Itens em branco nas tentativas consideradas no resultado.">
          {data.nao_respondidas.length ? (
            <ul className="space-y-2">{data.nao_respondidas.map((q, k) => (
              <li key={k} className="rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <p className="font-semibold text-slate-800">{q.avaliacao} · questão {q.numero}</p>
                {q.enunciado && <p className="line-clamp-2 text-slate-600">{q.enunciado}</p>}
                {q.referencia_biblica && <div className="mt-1"><BibleReferenceChips text={q.referencia_biblica} /></div>}
              </li>
            ))}</ul>
          ) : <EmptyChart text="Nenhuma questão em branco." />}
        </ChartCard>
        <ChartCard title="Histórico de tentativas">
          {data.tentativas.length ? (
            <ul className="space-y-2">{data.tentativas.map(t => (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <div className="min-w-0"><p className="truncate font-semibold text-slate-800">{t.avaliacao} · tentativa {t.numero}</p>
                  <p className="text-xs text-slate-500">{t.status === "EM_ANDAMENTO" ? "Em andamento" : t.status === "EXPIRADA" ? "Entregue pelo tempo" : t.status === "ANULADA" ? "Anulada" : "Entregue"}{t.finalizada_em ? " · " + formatDateTime(t.finalizada_em) : ""}{t.considerada ? " · considerada no resultado" : ""}</p></div>
                <span className="shrink-0 font-bold tabular-nums text-slate-900">{t.correcao_status === "CONCLUIDA" ? pct(t.percentual) : t.status === "EM_ANDAMENTO" ? "—" : "em correção"}</span>
              </li>
            ))}</ul>
          ) : <EmptyChart text="Nenhuma tentativa registrada." />}
        </ChartCard>
      </div>
    </div>
  );
}

function ContentList({ title, icon, items, empty }: { title: string; icon: ReactNode; items: Array<{ conteudo: string; questoes: number; aproveitamento: number }>; empty: string }) {
  return (
    <ChartCard title={title}>
      <div className="-mt-1 mb-2">{icon}</div>
      {items.length ? <BarList rows={items.map(c => ({ key: c.conteudo, label: c.conteudo, value: c.aproveitamento, hint: plural(c.questoes, "questão", "questões") }))} /> : <EmptyChart text={empty} />}
    </ChartCard>
  );
}

// ---------- Questões ----------

export function AnalyticsQuestionsPage() {
  const { scope } = useAssessmentScope();
  const [params, setParams] = useSearchParams();
  const query = useFilterQuery();
  const ordem = params.get("ordem") ?? "dificuldade";
  const [moreBusy, setMoreBusy] = useState(false);
  const [moreError, setMoreError] = useState("");
  const request = (page: number) => { const q = new URLSearchParams(query); q.set("ordem", ordem); q.set("pagina", String(page)); q.set("por_pagina", "20"); return AnalyticsService.questions(q); };
  const { data, error: loadError, update } = useKeyedLoad<QuestionsData>(query + "|" + ordem, () => request(1));
  const error = loadError || moreError;
  const loading = moreBusy;
  const more = () => {
    setMoreBusy(true);
    request((data?.pagina ?? 1) + 1).then(d => update(x => ({ ...d, itens: [...x.itens, ...d.itens] }))).catch(e => setMoreError(errorText(e))).finally(() => setMoreBusy(false));
  };
  return (
    <div className="space-y-4 sm:space-y-6">
      <AnalyticsTabs />
      <PageHeader title="Análise de questões" icon={BookOpen} subtitle="Acertos, erros, respostas em branco e alternativas escolhidas, para decidir o que revisar em aula." />
      <FilterBar keys={["trimestre_id", "de", "ate", "classe_id", "professor_id", "avaliacao_id"]}>
        <ExportMenu params={new URLSearchParams(query)} canExport={!!scope?.capacidades.exportar} types={["questoes"]} />
      </FilterBar>
      {error && <ErrorBlock message={error} />}
      {!data && !error && <LoadingBlock label="Analisando questões..." />}
      {data && !data.itens.length && <EmptyState title="Nenhuma questão com resultado final" text="As questões aparecem depois que houver resultados finais corrigidos no seu escopo." />}
      {data && !!data.itens.length && (
        <>
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
            <Kpi label="Questões" value={data.resumo.questoes} />
            <Kpi label="Anuladas" value={data.resumo.anuladas} hint="fora dos índices" />
            <Kpi label="Amostra insuficiente" value={data.resumo.amostra_insuficiente} hint={"menos de " + data.resumo.amostra_minima + " respostas"} />
          </div>
          {!!data.conteudos_revisar.length && (
            <ChartCard title="Conteúdos para revisar em aula" subtitle="Referências bíblicas das questões com aproveitamento abaixo de 50% e amostra suficiente.">
              <BarList reference={50} rows={data.conteudos_revisar.map(c => ({ key: c.conteudo, label: c.conteudo, value: c.aproveitamento, hint: plural(c.questoes, "questão", "questões") }))} />
            </ChartCard>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-500">{data.criterios}</p>
            <select aria-label="Ordenar questões" className={inputClass + " sm:w-64"} value={ordem} onChange={e => { const n = new URLSearchParams(params); n.set("ordem", e.target.value); setParams(n, { replace: true }); }}>
              <option value="dificuldade">Mais difíceis primeiro</option><option value="erros">Mais erros primeiro</option><option value="branco">Mais respostas em branco</option><option value="numero">Por avaliação e número</option>
            </select>
          </div>
          <ul className="grid gap-3 lg:grid-cols-2" aria-label="Questões">
            {data.itens.map(q => (
              <li key={q.avaliacao_id + q.questao_id} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">{q.avaliacao} · questão {q.numero} · {q.tipo_rotulo}</span>
                  <span className={"rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset " + DIFFICULTY[q.classificacao].className}>{DIFFICULTY[q.classificacao].label}</span>
                  {q.anulada && <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-semibold text-zinc-600 ring-1 ring-inset ring-zinc-200">Anulada{q.politica_anulacao === "DESCONSIDERAR" ? " (desconsiderada)" : q.politica_anulacao === "PONTUACAO_INTEGRAL" ? " (pontuação integral)" : ""}</span>}
                </div>
                <p className="mt-1.5 line-clamp-3 text-sm font-medium text-slate-800">{q.enunciado || "Enunciado indisponível."}</p>
                {q.referencia_biblica && <div className="mt-1.5"><BibleReferenceChips text={q.referencia_biblica} /></div>}
                <div className="mt-3">
                  <StackedBar parts={[{ label: "Acertos", value: q.taxa_acerto, color: SERIES.blue }, { label: "Parciais", value: q.taxa_parcial, color: "#84b9f3" }, { label: "Erros", value: q.taxa_erro, color: SERIES.orange }, { label: "Em branco", value: q.taxa_branco, color: SERIES.neutral }]} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-slate-50 px-2 py-1.5"><dt className="text-[10px] font-semibold uppercase text-slate-500">Respostas</dt><dd className="font-bold tabular-nums text-slate-900">{q.respostas}</dd></div>
                  <div className="rounded-xl bg-slate-50 px-2 py-1.5"><dt className="text-[10px] font-semibold uppercase text-slate-500">Pontuação média</dt><dd className="font-bold tabular-nums text-slate-900">{formatNumber(q.pontuacao_media)}<span className="text-xs font-normal text-slate-500"> / {formatNumber(q.pontuacao_maxima)}</span></dd></div>
                  <div className="rounded-xl bg-slate-50 px-2 py-1.5"><dt className="text-[10px] font-semibold uppercase text-slate-500">Facilidade</dt><dd className="font-bold tabular-nums text-slate-900">{q.indice_facilidade === null ? "—" : formatNumber(q.indice_facilidade, 3)}</dd></div>
                </dl>
                {!!q.alternativas.length && (
                  <details className="mt-3">
                    <summary className="cursor-pointer text-sm font-semibold text-slate-700">Distribuição das alternativas</summary>
                    <ul className="mt-2 space-y-1.5">{q.alternativas.map(a => (
                      <li key={a.letra} className="text-sm">
                        <div className="flex items-baseline justify-between gap-2"><span className="min-w-0 truncate"><strong>{a.letra})</strong> {a.texto}{a.correta && <span className="ml-1 rounded bg-emerald-50 px-1.5 text-[11px] font-semibold text-emerald-700">correta</span>}</span><span className="shrink-0 tabular-nums text-slate-700">{a.respostas} · {pct(a.percentual)}</span></div>
                        <div className="mt-0.5 h-2 rounded-[4px] bg-slate-100"><div className="h-2 rounded-[4px]" style={{ width: (a.percentual ?? 0) + "%", background: a.correta ? SERIES.blue : SERIES.orange }} /></div>
                      </li>
                    ))}</ul>
                  </details>
                )}
              </li>
            ))}
          </ul>
          <Pager total={data.total} shown={data.itens.length} more={data.tem_mais} loading={loading} onMore={more} noun="questões" />
        </>
      )}
    </div>
  );
}
