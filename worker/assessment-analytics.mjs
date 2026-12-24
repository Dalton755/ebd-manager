// Missão 07: inteligência pedagógica. Indicadores, análise por classe, perfil individual, análise de questões,
// ranking e relatórios. Tudo é calculado por agregação SQL no D1 a partir dos resultados consolidados na Missão 06
// (avaliacao_resultados já aplica a política de múltiplas tentativas, anulações e revisões de nota).
//
// Regras de integridade aplicadas em todas as consultas:
// - Somente avaliações publicadas, já liberadas e NÃO canceladas entram nas métricas (a.cancelada_em IS NULL).
// - Desempenho (média, mediana, aprovação…) usa apenas resultados FINAIS; resultados PENDENTE/PARCIAL aparecem como provisórios.
// - Um aluno conta uma vez por avaliação (um resultado por par avaliação–aluno), por isso tentativas duplicadas não distorcem nada.
// - "Não realizada" é um par aluno–avaliação encerrada sem entrega; nunca vira nota zero.
// - Sem denominador, o indicador é nulo ("sem dados"), nunca 0%.
// - Professor enxerga somente alunos das classes pelas quais responde hoje (classScope recalculado a cada requisição).
import {isId, CHURCH_WIDE_ROLES, capabilities} from "./assessment-core.mjs";
import {RELEASE_REACHED_SQL} from "./assessment-grading-core.mjs";
import {STUDENT_ELIGIBLE_SQL} from "./assessment-lifecycle.mjs";
import {pageOf} from "./assessment-grading.mjs";
import {
 MIN_SAMPLE, r2, rate, distribution, bucketSql, attentionFor, difficulty, rankPositions, studentRankingView,
 recommendations, contentKey, validRange, RANKING_TYPES, RANKING_VISIBILITY, TYPE_LABEL
} from "./assessment-analytics-core.mjs";
import {buildPdf, buildXlsx} from "./report-files.mjs";

const reply = (data, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"}});
const fail = (error, status = 409, extra = {}) => reply({error, ...extra}, status);
const json = (text, fallback) => { try { return JSON.parse(text); } catch { return fallback; } };
const readBody = async req => { const b = await req.json().catch(() => null); return b && typeof b === "object" && !Array.isArray(b) ? b : null; };
const MANAGERS = ["ADMIN", "SUPERINTENDENTE", "PROFESSOR"];
const REF_SQL = "COALESCE(a.liberada_em,a.libera_em,a.publicada_em,a.created_at)";
const RELEASED_SQL = "(a.status IN ('LIBERADA','ENCERRADA','ARQUIVADA') OR (a.status='AGENDADA' AND a.libera_em IS NOT NULL AND a.libera_em<=?))";
const CLOSED_SQL = "CASE WHEN a.status IN ('ENCERRADA','ARQUIVADA') OR (a.encerra_em IS NOT NULL AND a.encerra_em<=?) THEN 1 ELSE 0 END";

// Denominadores documentados (também devolvidos pela API para a interface e os relatórios).
export const DENOMINATORS = {
 total_avaliacoes: "Avaliações publicadas, liberadas e não canceladas com ao menos um aluno no escopo e nos filtros.",
 alunos_avaliados: "Alunos distintos com pelo menos um resultado final.",
 taxa_participacao: "Pares aluno–avaliação que iniciaram ÷ pares de avaliações encerradas + pares que já iniciaram avaliações em andamento.",
 taxa_conclusao: "Pares que entregaram ÷ pares que iniciaram.",
 media_geral: "Média do aproveitamento (%) dos resultados finais (um por aluno e avaliação, já com a política de tentativas).",
 mediana: "Mediana do aproveitamento (%) dos resultados finais.",
 maior_nota: "Maior aproveitamento (%) entre os resultados finais.",
 menor_nota: "Menor aproveitamento (%) entre os resultados finais.",
 taxa_aprovacao: "Resultados finais aprovados ÷ resultados finais.",
 taxa_reprovacao: "Resultados finais abaixo da nota mínima ÷ resultados finais.",
 nao_realizadas: "Pares aluno–avaliação encerrada sem nenhuma entrega (não contam como nota zero).",
 correcoes_pendentes: "Tentativas entregues com correção ainda não concluída.",
 provisorios: "Resultados aguardando correção (não entram nas médias)."
};

// ---------- Filtros e escopo ----------

const FILTER_KEYS = ["trimestre_id", "classe_id", "professor_id", "avaliacao_id", "aluno_id"];

async function parseFilters(env, actor, scope, url) {
 const f = {};
 for (const key of FILTER_KEYS) {
  const v = url.searchParams.get(key);
  if (!v) continue;
  if (!isId(v)) return {error: "Filtro inválido: " + key + "."};
  f[key] = v;
 }
 for (const key of ["de", "ate"]) {
  const v = validRange(url.searchParams.get(key));
  if (v === undefined) return {error: "Período inválido."};
  if (v) f[key] = key === "ate" && /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get(key)) ? v.slice(0, 10) + "T23:59:59.999Z" : v;
 }
 if (f.de && f.ate && f.de > f.ate) return {error: "O início do período deve ser anterior ao fim."};
 const church = actor.igreja_id;
 // Turmas permitidas: escopo do perfil ∩ classe filtrada ∩ classes sob responsabilidade do professor filtrado.
 let classes = scope === null ? null : new Set(scope);
 if (f.classe_id) {
  const ok = await env.DB.prepare("SELECT 1 AS ok FROM classes WHERE igreja_id=? AND id=?").bind(church, f.classe_id).first();
  if (!ok || (classes && !classes.has(f.classe_id))) return {error: "Classe fora do seu escopo.", status: 403};
  classes = new Set([f.classe_id]);
 }
 if (f.professor_id) {
  const prof = await env.DB.prepare("SELECT id,classe_id FROM pessoas WHERE igreja_id=? AND id=? AND perfil='PROFESSOR'").bind(church, f.professor_id).first();
  if (!prof) return {error: "Professor não encontrado.", status: 404};
  if (actor.perfil === "PROFESSOR" && prof.id !== actor.id) return {error: "Professores só podem filtrar pelas próprias classes.", status: 403};
  const owned = new Set((await env.DB.prepare("SELECT c.id FROM classes c WHERE c.igreja_id=? AND c.ativa=1 AND (c.id=? OR c.id IN (SELECT au.classe_id FROM aulas au JOIN trimestres t ON t.id=au.trimestre_id WHERE t.igreja_id=? AND au.professor_id=?))").bind(church, prof.classe_id ?? "", church, prof.id).all()).results.map(r => r.id));
  classes = classes === null ? owned : new Set([...classes].filter(id => owned.has(id)));
 }
 if (f.aluno_id) {
  const st = await env.DB.prepare("SELECT classe_id FROM pessoas WHERE igreja_id=? AND id=? AND perfil='ALUNO'").bind(church, f.aluno_id).first();
  if (!st) return {error: "Aluno não encontrado.", status: 404};
  if (scope !== null && !(st.classe_id && scope.has(st.classe_id))) return {error: "Aluno fora do seu escopo.", status: 403};
 }
 if (f.trimestre_id && !(await env.DB.prepare("SELECT 1 AS ok FROM trimestres WHERE igreja_id=? AND id=?").bind(church, f.trimestre_id).first())) return {error: "Trimestre não encontrado.", status: 404};
 if (f.avaliacao_id && !(await env.DB.prepare("SELECT 1 AS ok FROM avaliacoes WHERE igreja_id=? AND id=?").bind(church, f.avaliacao_id).first())) return {error: "Avaliação não encontrada.", status: 404};
 return {filters: f, classes};
}

// Fuso da igreja como deslocamento fixo para agrupar por mês (America/Sao_Paulo não tem horário de verão desde 2019).
async function monthModifier(env, church) {
 const row = await env.DB.prepare("SELECT fuso_horario FROM avaliacao_configuracoes WHERE igreja_id=?").bind(church).first().catch(() => null);
 const zone = row?.fuso_horario || "America/Sao_Paulo";
 try {
  const parts = new Intl.DateTimeFormat("en-US", {timeZone: zone, timeZoneName: "longOffset"}).formatToParts(new Date());
  const m = (parts.find(p => p.type === "timeZoneName")?.value ?? "").match(/GMT([+-])(\d{2}):?(\d{2})?/);
  if (!m) return {mod: "+0 minutes", zone};
  return {mod: (m[1] === "-" ? "-" : "+") + (Number(m[2]) * 60 + Number(m[3] ?? 0)) + " minutes", zone};
 } catch { return {mod: "+0 minutes", zone}; }
}

// CTE base: um par por (avaliação, aluno) do público-alvo ou que tenha tentativa, com totais de tentativas e o resultado consolidado.
// Missão 08: cada par é atribuído à classe histórica, não à classe atual do aluno:
//  - com tentativa: a classe registrada na tentativa considerada (ou evidência confiável preenchida pela migration 0021);
//  - sem tentativa, avaliação encerrada: a classe do aluno no público registrado no encerramento;
//  - avaliação ainda aberta (ou encerrada antes da Missão 08, sem registro): a classe atual (classe_origem = ATUAL).
// Tentativas cuja classe original não pôde ser determinada ficam com classe nula e origem INDETERMINADA (sinalizadas).
function pairsCte(church, ctx, now) {
 const {filters: f, classes} = ctx;
 const args = [now, church, now];
 let av = "a.igreja_id=? AND a.versao_publicada_id IS NOT NULL AND a.cancelada_em IS NULL AND a.status<>'RASCUNHO' AND " + RELEASED_SQL;
 if (f.trimestre_id) { av += " AND a.trimestre_id=?"; args.push(f.trimestre_id); }
 if (f.avaliacao_id) { av += " AND a.id=?"; args.push(f.avaliacao_id); }
 if (f.de) { av += " AND " + REF_SQL + ">=?"; args.push(f.de); }
 if (f.ate) { av += " AND " + REF_SQL + "<=?"; args.push(f.ate); }
 args.push(church, church, church, church, church, church, church);
 let stu = "1=1";
 if (classes !== null) {
  const ids = [...classes];
  stu = ids.length ? "classe_id IN (" + ids.map(() => "?").join(",") + ")" : "0=1";
  args.push(...ids);
 }
 if (f.aluno_id) { stu += " AND pessoa_id=?"; args.push(f.aluno_id); }
 const sql = "WITH av AS (SELECT a.id,a.titulo,a.trimestre_id,a.publico_modo," + REF_SQL + " AS ref," + CLOSED_SQL + " AS encerrada FROM avaliacoes a WHERE " + av + "),"
  + " alvo0 AS (SELECT ph.avaliacao_id,ph.pessoa_id,ph.classe_id AS alvo_classe,'PUBLICO_ENCERRAMENTO' AS alvo_origem FROM avaliacao_publico_historico ph JOIN av ON av.id=ph.avaliacao_id WHERE ph.igreja_id=?"
  + " UNION ALL SELECT av.id,p.id,p.classe_id,'ATUAL' FROM av JOIN avaliacao_classes ac ON ac.avaliacao_id=av.id AND ac.igreja_id=? JOIN pessoas p ON p.igreja_id=ac.igreja_id AND p.classe_id=ac.classe_id AND p.perfil='ALUNO' AND p.ativo=1 AND p.status='ATIVO'"
  + " WHERE NOT EXISTS (SELECT 1 FROM avaliacao_publico_historico ph WHERE ph.avaliacao_id=av.id)"
  + " AND (av.publico_modo<>'ALUNOS' OR EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=av.id AND ap.pessoa_id=p.id AND ap.tipo='INCLUIDO'))"
  + " AND NOT EXISTS (SELECT 1 FROM avaliacao_participantes ap WHERE ap.avaliacao_id=av.id AND ap.pessoa_id=p.id AND ap.tipo='EXCLUIDO')"
  + " UNION ALL SELECT t.avaliacao_id,t.pessoa_id,NULL,NULL FROM avaliacao_tentativas t JOIN av ON av.id=t.avaliacao_id WHERE t.igreja_id=? AND t.status<>'ANULADA'),"
  + " alvo AS (SELECT avaliacao_id,pessoa_id,MAX(alvo_classe) AS alvo_classe,MAX(alvo_origem) AS alvo_origem FROM alvo0 GROUP BY avaliacao_id,pessoa_id),"
  + " tt AS (SELECT avaliacao_id,pessoa_id,SUM(status<>'ANULADA') AS iniciadas,SUM(status IN ('ENVIADA','EXPIRADA')) AS entregues,SUM(status IN ('ENVIADA','EXPIRADA') AND COALESCE(correcao_status,'')<>'CONCLUIDA') AS pendentes FROM avaliacao_tentativas WHERE igreja_id=? AND avaliacao_id IN (SELECT id FROM av) GROUP BY avaliacao_id,pessoa_id),"
  + " pairs0 AS (SELECT al.avaliacao_id,al.pessoa_id,p.nome,p.classe_id AS classe_atual,al.alvo_classe,al.alvo_origem,"
  + "(SELECT COALESCE(t2.classe_origem,'LEGADO')||'|'||COALESCE(t2.classe_id,'') FROM avaliacao_tentativas t2 WHERE t2.avaliacao_id=al.avaliacao_id AND t2.pessoa_id=al.pessoa_id AND t2.status<>'ANULADA' ORDER BY (t2.id=r.tentativa_id) DESC,t2.numero DESC LIMIT 1) AS tc,"
  + "av.titulo,av.trimestre_id,av.ref,av.encerrada,"
  + "COALESCE(tt.iniciadas,0) AS iniciadas,COALESCE(tt.entregues,0) AS entregues,COALESCE(tt.pendentes,0) AS pendentes,r.status AS rstatus,r.tentativa_id,"
  + "CASE WHEN r.status='FINAL' THEN r.percentual END AS pct,CASE WHEN r.status='FINAL' THEN r.aprovado END AS aprovado,CASE WHEN r.status='FINAL' THEN r.nota END AS nota,CASE WHEN r.status='FINAL' THEN r.tempo_segundos END AS tempo,r.tentativas"
  + " FROM alvo al JOIN av ON av.id=al.avaliacao_id JOIN pessoas p ON p.id=al.pessoa_id AND p.igreja_id=?"
  + " LEFT JOIN tt ON tt.avaliacao_id=al.avaliacao_id AND tt.pessoa_id=al.pessoa_id"
  + " LEFT JOIN avaliacao_resultados r ON r.avaliacao_id=al.avaliacao_id AND r.pessoa_id=al.pessoa_id AND r.igreja_id=?),"
  + " pairs1 AS (SELECT *,CASE WHEN tc IS NULL THEN (CASE WHEN alvo_origem='PUBLICO_ENCERRAMENTO' THEN alvo_classe ELSE classe_atual END) WHEN tc LIKE 'LEGADO|%' THEN classe_atual ELSE NULLIF(substr(tc,instr(tc,'|')+1),'') END AS classe_id,"
  + "CASE WHEN tc IS NULL THEN COALESCE(alvo_origem,'ATUAL') WHEN tc LIKE 'LEGADO|%' THEN 'ATUAL' ELSE substr(tc,1,instr(tc,'|')-1) END AS classe_origem FROM pairs0),"
  + " pairs AS (SELECT pairs1.*,c.nome AS classe_nome FROM pairs1 LEFT JOIN classes c ON c.id=pairs1.classe_id AND c.igreja_id=? WHERE " + stu.replaceAll("classe_id IN", "pairs1.classe_id IN").replaceAll("pessoa_id=?", "pairs1.pessoa_id=?") + ") ";
 return {sql, args};
}

const q = async (env, cte, select, extra = []) => (await env.DB.prepare(cte.sql + select).bind(...cte.args, ...extra).all()).results;
const q1 = async (env, cte, select, extra = []) => (await q(env, cte, select, extra))[0] ?? {};

const SUMMARY_SQL = "SELECT count(DISTINCT avaliacao_id) AS avaliacoes,count(*) AS pares,count(DISTINCT CASE WHEN pct IS NOT NULL THEN pessoa_id END) AS alunos_avaliados,"
 + "COALESCE(SUM(encerrada=1 OR iniciadas>0),0) AS base_participacao,COALESCE(SUM(iniciadas>0),0) AS iniciaram,COALESCE(SUM(entregues>0),0) AS entregaram,"
 + "COALESCE(SUM(encerrada=1 AND entregues=0),0) AS nao_realizadas,COALESCE(SUM(pendentes),0) AS correcoes_pendentes,COALESCE(SUM(rstatus IN ('PENDENTE','PARCIAL')),0) AS provisorios,"
 + "count(pct) AS finais,AVG(pct) AS media,MAX(pct) AS maior,MIN(pct) AS menor,COALESCE(SUM(aprovado=1),0) AS aprovados,COALESCE(SUM(aprovado=0),0) AS reprovados ";

function summaryOf(s, mediana) {
 return {
  total_avaliacoes: s.avaliacoes ?? 0, total_alunos_avaliados: s.alunos_avaliados ?? 0, pares_alvo: s.pares ?? 0,
  taxa_participacao: rate(s.iniciaram ?? 0, s.base_participacao ?? 0), taxa_conclusao: rate(s.entregaram ?? 0, s.iniciaram ?? 0),
  media_geral: r2(s.media), mediana: mediana ?? null, maior_nota: r2(s.maior), menor_nota: r2(s.menor),
  taxa_aprovacao: rate(s.aprovados ?? 0, s.finais ?? 0), taxa_reprovacao: rate(s.reprovados ?? 0, s.finais ?? 0),
  avaliacoes_nao_realizadas: s.nao_realizadas ?? 0, correcoes_pendentes: s.correcoes_pendentes ?? 0, resultados_provisorios: s.provisorios ?? 0,
  resultados_finais: s.finais ?? 0, aprovados: s.aprovados ?? 0, reprovados: s.reprovados ?? 0,
  iniciaram: s.iniciaram ?? 0, entregaram: s.entregaram ?? 0, base_participacao: s.base_participacao ?? 0
 };
}

const MEDIAN_SQL = (partition = "") => "SELECT " + (partition ? partition + " AS grupo," : "") + "AVG(pct) AS mediana FROM (SELECT " + (partition ? partition + "," : "") + "pct,ROW_NUMBER() OVER (" + (partition ? "PARTITION BY " + partition + " " : "") + "ORDER BY pct) AS rn,COUNT(*) OVER (" + (partition ? "PARTITION BY " + partition : "") + ") AS n FROM pairs WHERE pct IS NOT NULL) WHERE rn IN ((n+1)/2,(n+2)/2)" + (partition ? " GROUP BY " + partition : "");

// ---------- Painel ----------

export async function panelData(env, actor, ctx) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const cte = pairsCte(church, ctx, now);
 const {mod} = await monthModifier(env, church);
 const [s, med, evo, dist] = await Promise.all([
  q1(env, cte, SUMMARY_SQL + "FROM pairs"),
  q1(env, cte, MEDIAN_SQL()),
  q(env, cte, "SELECT strftime('%Y-%m',ref,?) AS mes,count(pct) AS resultados,AVG(pct) AS media,SUM(aprovado=1) AS aprovados,count(DISTINCT avaliacao_id) AS avaliacoes FROM pairs WHERE pct IS NOT NULL GROUP BY mes ORDER BY mes", [mod]),
  q(env, cte, "SELECT " + bucketSql("pct") + " AS faixa,count(*) AS n FROM pairs WHERE pct IS NOT NULL GROUP BY faixa")
 ]);
 const buckets = distribution([]);
 for (const d of dist) buckets[d.faixa].alunos = d.n;
 return {
  indicadores: summaryOf(s, r2(med.mediana)),
  evolucao: evo.map(e => ({mes: e.mes, resultados: e.resultados, avaliacoes: e.avaliacoes, media: r2(e.media), taxa_aprovacao: rate(e.aprovados, e.resultados)})),
  distribuicao: buckets,
  denominadores: DENOMINATORS
 };
}

// ---------- Classes ----------

export async function classesData(env, actor, ctx) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const cte = pairsCte(church, ctx, now);
 const {mod} = await monthModifier(env, church);
 const [rows, meds, evo, dist, tri] = await Promise.all([
  q(env, cte, SUMMARY_SQL.replace("SELECT ", "SELECT classe_id,MIN(classe_nome) AS classe_nome,") + "FROM pairs GROUP BY classe_id"),
  q(env, cte, MEDIAN_SQL("classe_id")),
  q(env, cte, "SELECT classe_id,strftime('%Y-%m',ref,?) AS mes,count(pct) AS resultados,AVG(pct) AS media FROM pairs WHERE pct IS NOT NULL GROUP BY classe_id,mes ORDER BY mes", [mod]),
  q(env, cte, "SELECT classe_id," + bucketSql("pct") + " AS faixa,count(*) AS n FROM pairs WHERE pct IS NOT NULL GROUP BY classe_id,faixa"),
  q(env, cte, "SELECT pairs.classe_id,pairs.trimestre_id,t.numero,t.ano,count(pct) AS resultados,AVG(pct) AS media,SUM(aprovado=1) AS aprovados,COALESCE(SUM(encerrada=1 OR iniciadas>0),0) AS base,COALESCE(SUM(iniciadas>0),0) AS iniciaram FROM pairs LEFT JOIN trimestres t ON t.id=pairs.trimestre_id GROUP BY pairs.classe_id,pairs.trimestre_id ORDER BY t.ano,t.numero")
 ]);
 const medMap = new Map(meds.map(m => [m.grupo, r2(m.mediana)]));
 const classes = rows.map(r => {
  const sum = summaryOf(r, medMap.get(r.classe_id) ?? null);
  const buckets = distribution([]);
  for (const d of dist.filter(d => d.classe_id === r.classe_id)) buckets[d.faixa].alunos = d.n;
  const att = attentionFor({resultados: sum.resultados_finais, media: sum.media_geral, aprovacao: sum.taxa_aprovacao, participacao: sum.taxa_participacao, alvo: sum.base_participacao});
  return {classe_id: r.classe_id, classe: r.classe_nome ?? (r.classe_id ? "Sem classe" : "Classe original não determinada"), classe_indeterminada: !r.classe_id, ...sum, ...att, distribuicao: buckets,
   evolucao: evo.filter(e => e.classe_id === r.classe_id).map(e => ({mes: e.mes, resultados: e.resultados, media: r2(e.media)}))};
 }).sort((a, b) => String(a.classe).localeCompare(String(b.classe), "pt-BR"));
 const trimestres = [...new Map(tri.filter(t => t.trimestre_id).map(t => [t.trimestre_id, {id: t.trimestre_id, nome: t.numero + "º trimestre de " + t.ano}])).values()];
 const comparativo = tri.map(t => ({classe_id: t.classe_id, trimestre_id: t.trimestre_id, trimestre: t.trimestre_id ? t.numero + "º/" + t.ano : "Sem trimestre",
  resultados: t.resultados, media: r2(t.media), taxa_aprovacao: rate(t.aprovados, t.resultados), taxa_participacao: rate(t.iniciaram, t.base)}));
 return {classes, trimestres, comparativo, denominadores: DENOMINATORS, criterios_acompanhamento: "Classe sinalizada quando, com ao menos " + MIN_SAMPLE + " resultados finais, a média ou a aprovação fica abaixo de 60%, ou quando, com ao menos " + MIN_SAMPLE + " alunos na base, a participação fica abaixo de 50%."};
}

// ---------- Alunos (lista paginada) ----------

const STUDENT_ORDER = {nome: "nome COLLATE NOCASE,pessoa_id", media_desc: "media IS NULL,media DESC,nome COLLATE NOCASE", media_asc: "media IS NULL,media ASC,nome COLLATE NOCASE", nao_realizadas: "nao_realizadas DESC,nome COLLATE NOCASE"};

export async function studentsData(env, actor, ctx, url, all = false) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const cte = pairsCte(church, ctx, now);
 const busca = (url.searchParams.get("busca") ?? "").trim().slice(0, 80);
 const order = STUDENT_ORDER[url.searchParams.get("ordem")] ?? STUDENT_ORDER.nome;
 const where = busca ? " WHERE nome LIKE ? ESCAPE '\\'" : "";
 const extra = busca ? ["%" + busca.replace(/[\\%_]/g, m => "\\" + m) + "%"] : [];
 const grouped = "SELECT pessoa_id,MIN(nome) AS nome,MIN(classe_nome) AS classe,count(*) AS pares,COALESCE(SUM(encerrada=1 OR iniciadas>0),0) AS base_participacao,COALESCE(SUM(iniciadas>0),0) AS iniciaram,COALESCE(SUM(entregues>0),0) AS entregaram,count(pct) AS finais,AVG(pct) AS media,COALESCE(SUM(aprovado=1),0) AS aprovados,COALESCE(SUM(aprovado=0),0) AS reprovados,COALESCE(SUM(encerrada=1 AND entregues=0),0) AS nao_realizadas,COALESCE(SUM(rstatus IN ('PENDENTE','PARCIAL')),0) AS provisorios FROM pairs GROUP BY pessoa_id";
 const {page, size, offset} = pageOf(url);
 const [count, rows] = await Promise.all([
  q1(env, cte, "SELECT count(*) AS n FROM (" + grouped + ")" + where, extra),
  q(env, cte, "SELECT * FROM (" + grouped + ")" + where + " ORDER BY " + order + (all ? "" : " LIMIT ? OFFSET ?"), all ? extra : [...extra, size, offset])
 ]);
 const itens = rows.map(r => ({aluno_id: r.pessoa_id, nome: r.nome, classe: r.classe, avaliacoes: r.pares, resultados_finais: r.finais, media: r2(r.media),
  taxa_participacao: rate(r.iniciaram, r.base_participacao), aprovados: r.aprovados, reprovados: r.reprovados, nao_realizadas: r.nao_realizadas, provisorios: r.provisorios,
  iniciaram: r.iniciaram, entregaram: r.entregaram, base_participacao: r.base_participacao}));
 return {itens, total: count.n ?? 0, pagina: page, por_pagina: size, tem_mais: !all && offset + itens.length < (count.n ?? 0)};
}

// ---------- Perfil individual ----------

async function snapshots(env, church, assessmentIds) {
 const map = new Map();
 if (!assessmentIds.length) return map;
 for (let i = 0; i < assessmentIds.length; i += 80) {
  const ids = assessmentIds.slice(i, i + 80);
  const rows = (await env.DB.prepare("SELECT a.id AS avaliacao_id,v.questoes_json FROM avaliacoes a JOIN avaliacao_versoes v ON v.id=a.versao_publicada_id AND v.igreja_id=a.igreja_id WHERE a.igreja_id=? AND a.id IN (" + ids.map(() => "?").join(",") + ")").bind(church, ...ids).all()).results;
  for (const r of rows) map.set(r.avaliacao_id, new Map(json(r.questoes_json, []).map(q => [q.id, q])));
 }
 return map;
}

export async function studentProfile(env, actor, scope, studentId, ctxIn) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const person = await env.DB.prepare("SELECT p.id,p.nome,p.classe_id,p.ativo,p.status,c.nome AS classe FROM pessoas p LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE p.igreja_id=? AND p.id=? AND p.perfil='ALUNO'").bind(church, studentId).first();
 if (!person || (scope !== null && !(person.classe_id && scope.has(person.classe_id)))) return null;
 const ctx = {filters: {...ctxIn.filters, aluno_id: studentId}, classes: ctxIn.classes};
 const cte = pairsCte(church, ctx, now);
 const [s, hist] = await Promise.all([
  q1(env, cte, SUMMARY_SQL + "FROM pairs"),
  q(env, cte, "SELECT pairs.*,t.numero AS tri_numero,t.ano AS tri_ano FROM pairs LEFT JOIN trimestres t ON t.id=pairs.trimestre_id ORDER BY ref,avaliacao_id")
 ]);
 const ids = hist.map(h => h.avaliacao_id);
 const considered = hist.filter(h => h.pct !== null && h.tentativa_id).map(h => h.tentativa_id);
 const chunks = (arr, n) => Array.from({length: Math.ceil(arr.length / n)}, (_, i) => arr.slice(i * n, i * n + n));
 const items = [], attempts = [];
 for (const part of chunks(considered, 80)) items.push(...(await env.DB.prepare("SELECT avaliacao_id,tentativa_id,questao_id,numero,tipo,maximo_cent,pontuacao_cent,situacao,considerada FROM avaliacao_correcao_itens WHERE igreja_id=? AND tentativa_id IN (" + part.map(() => "?").join(",") + ")").bind(church, ...part).all()).results);
 for (const part of chunks(ids, 80)) attempts.push(...(await env.DB.prepare("SELECT id,avaliacao_id,numero,status,iniciada_em,finalizada_em,finalizacao,correcao_status,percentual,nota FROM avaliacao_tentativas WHERE igreja_id=? AND pessoa_id=? AND avaliacao_id IN (" + part.map(() => "?").join(",") + ") ORDER BY created_at").bind(church, studentId, ...part).all()).results);
 const snaps = await snapshots(env, church, [...new Set(items.map(i => i.avaliacao_id))]);
 const titleOf = new Map(hist.map(h => [h.avaliacao_id, h.titulo]));
 // Desempenho por tipo e por conteúdo: soma de pontos obtidos ÷ soma de pontos possíveis (questões anuladas ficam de fora).
 const byType = new Map(), byContent = new Map();
 let blank = 0, valid = 0;
 const blanks = [];
 for (const i of items) {
  if (i.situacao === "ANULADA" || i.considerada !== 1) continue;
  valid++;
  const t = byType.get(i.tipo) ?? {tipo: i.tipo, questoes: 0, obt: 0, max: 0};
  t.questoes++; t.obt += i.pontuacao_cent ?? 0; t.max += i.maximo_cent; byType.set(i.tipo, t);
  const snapQ = snaps.get(i.avaliacao_id)?.get(i.questao_id);
  const key = contentKey(snapQ?.referencia_biblica);
  if (key) { const c = byContent.get(key) ?? {conteudo: key, questoes: 0, obt: 0, max: 0}; c.questoes++; c.obt += i.pontuacao_cent ?? 0; c.max += i.maximo_cent; byContent.set(key, c); }
  if (i.situacao === "EM_BRANCO") { blank++; blanks.push({avaliacao_id: i.avaliacao_id, avaliacao: titleOf.get(i.avaliacao_id), numero: i.numero, tipo: i.tipo, enunciado: String(snapQ?.enunciado ?? "").slice(0, 200), referencia_biblica: snapQ?.referencia_biblica ?? null}); }
 }
 const porTipo = [...byType.values()].map(t => ({tipo: t.tipo, rotulo: TYPE_LABEL[t.tipo] ?? t.tipo, questoes: t.questoes, aproveitamento: t.max ? r2(100 * t.obt / t.max) : null})).sort((a, b) => (a.aproveitamento ?? 0) - (b.aproveitamento ?? 0));
 const contents = [...byContent.values()].filter(c => c.questoes >= 2 && c.max > 0).map(c => ({conteudo: c.conteudo, questoes: c.questoes, aproveitamento: r2(100 * c.obt / c.max)}));
 const dificuldades = contents.filter(c => c.aproveitamento < 60).sort((a, b) => a.aproveitamento - b.aproveitamento).slice(0, 8);
 const fortes = contents.filter(c => c.aproveitamento >= 80).sort((a, b) => b.aproveitamento - a.aproveitamento).slice(0, 8);
 let acc = 0, n = 0;
 const evolucao = hist.filter(h => h.pct !== null).map(h => { acc += h.pct; n++; return {avaliacao_id: h.avaliacao_id, avaliacao: h.titulo, data: h.ref, percentual: r2(h.pct), media_acumulada: r2(acc / n)}; });
 const summary = summaryOf(s, null);
 const historico = hist.map(h => ({avaliacao_id: h.avaliacao_id, avaliacao: h.titulo, data: h.ref, trimestre: h.tri_numero ? h.tri_numero + "º/" + h.tri_ano : null,
  situacao: h.pct !== null ? (h.aprovado === 1 ? "APROVADO" : "ABAIXO_MINIMA") : h.rstatus ? "AGUARDANDO_CORRECAO" : h.encerrada === 1 && h.entregues === 0 ? "NAO_REALIZADA" : h.iniciadas > 0 ? "EM_ANDAMENTO" : "PENDENTE",
  percentual: h.pct === null ? null : r2(h.pct), nota: h.nota, tentativas: h.iniciadas}));
 const considSet = new Set(considered);
 return {
  aluno: {id: person.id, nome: person.nome, classe: person.classe, ativo: person.ativo === 1 && person.status === "ATIVO"},
  indicadores: {...summary, media_acumulada: summary.media_geral, questoes_em_branco: blank, questoes_avaliadas: valid},
  historico, evolucao, desempenho_por_tipo: porTipo, dificuldades, pontos_fortes: fortes, nao_respondidas: blanks.slice(0, 50),
  tentativas: attempts.map(t => ({id: t.id, avaliacao_id: t.avaliacao_id, avaliacao: titleOf.get(t.avaliacao_id), numero: t.numero, status: t.status, finalizacao: t.finalizacao, iniciada_em: t.iniciada_em, finalizada_em: t.finalizada_em,
   correcao_status: t.correcao_status, percentual: t.correcao_status === "CONCLUIDA" ? t.percentual : null, considerada: considSet.has(t.id)})),
  recomendacoes: recommendations({resultados: summary.resultados_finais, media: summary.media_geral, porTipo, naoRespondidas: blank, totalItens: valid, naoRealizadas: summary.avaliacoes_nao_realizadas, evolucao, dificuldades}),
  denominadores: DENOMINATORS
 };
}

// ---------- Questões ----------

const QUESTION_ORDER = {dificuldade: "p IS NULL,p ASC,incorretas DESC,numero", erros: "erros_pct IS NULL,erros_pct DESC,numero", numero: "titulo COLLATE NOCASE,avaliacao_id,numero", branco: "branco_pct IS NULL,branco_pct DESC,numero"};

export async function questionsData(env, actor, ctx, url, all = false) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const cte = pairsCte(church, ctx, now);
 // Itens da tentativa considerada no resultado final de cada aluno (respeita política de tentativas, anulações e revisões).
 const base = "SELECT i.avaliacao_id,i.questao_id,MIN(pairs.titulo) AS titulo,MIN(i.numero) AS numero,MIN(i.tipo) AS tipo,count(*) AS n,SUM(i.situacao='ANULADA' OR i.considerada=0) AS anuladas,"
  + "SUM(i.situacao<>'ANULADA' AND i.considerada=1) AS validos,SUM(i.situacao='CORRETA') AS corretas,SUM(i.situacao='INCORRETA') AS incorretas,SUM(i.situacao='EM_BRANCO') AS brancos,SUM(i.situacao='PARCIAL') AS parciais,"
  + "SUM(CASE WHEN i.situacao<>'ANULADA' AND i.considerada=1 THEN i.pontuacao_cent END) AS obt,SUM(CASE WHEN i.situacao<>'ANULADA' AND i.considerada=1 THEN i.maximo_cent END) AS maxc "
  + "FROM pairs JOIN avaliacao_correcao_itens i ON i.igreja_id=? AND i.tentativa_id=pairs.tentativa_id WHERE pairs.pct IS NOT NULL GROUP BY i.avaliacao_id,i.questao_id";
 const metrics = "SELECT *,CASE WHEN maxc>0 THEN 1.0*obt/maxc END AS p,CASE WHEN validos>0 THEN 100.0*incorretas/validos END AS erros_pct,CASE WHEN validos>0 THEN 100.0*brancos/validos END AS branco_pct FROM (" + base + ")";
 const order = QUESTION_ORDER[url.searchParams.get("ordem")] ?? QUESTION_ORDER.dificuldade;
 const {page, size, offset} = pageOf(url);
 const [count, rows, hard] = await Promise.all([
  q1(env, cte, "SELECT count(*) AS n,SUM(anuladas>0) AS anuladas,SUM(validos<" + MIN_SAMPLE + ") AS insuficientes FROM (" + base + ")", [church]),
  q(env, cte, "SELECT * FROM (" + metrics + ") ORDER BY " + order + (all ? "" : " LIMIT ? OFFSET ?"), all ? [church] : [church, size, offset]),
  q(env, cte, "SELECT avaliacao_id,questao_id,validos,obt,maxc FROM (" + metrics + ") WHERE validos>=" + MIN_SAMPLE + " AND p<0.5 ORDER BY p LIMIT 200", [church])
 ]);
 const snaps = await snapshots(env, church, [...new Set([...rows, ...hard].map(r => r.avaliacao_id))]);
 // Distribuição das alternativas (somente questões objetivas da página) por json_each sobre as respostas da tentativa considerada.
 const objective = rows.filter(r => ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO"].includes(r.tipo));
 const altCounts = new Map();
 if (objective.length) {
  const pairsSql = objective.map(() => "(i.avaliacao_id=? AND i.questao_id=?)").join(" OR ");
  const alt = await q(env, cte, "SELECT i.avaliacao_id,i.questao_id,j.value AS alternativa,count(*) AS n FROM pairs JOIN avaliacao_correcao_itens i ON i.igreja_id=? AND i.tentativa_id=pairs.tentativa_id JOIN avaliacao_respostas rs ON rs.igreja_id=i.igreja_id AND rs.tentativa_id=i.tentativa_id AND rs.questao_id=i.questao_id, json_each(CASE WHEN json_valid(rs.resposta_json) THEN rs.resposta_json ELSE 'null' END) j WHERE pairs.pct IS NOT NULL AND j.type='text' AND (" + pairsSql + ") GROUP BY i.avaliacao_id,i.questao_id,j.value", [church, ...objective.flatMap(r => [r.avaliacao_id, r.questao_id])]);
  for (const a of alt) altCounts.set(a.avaliacao_id + "|" + a.questao_id + "|" + a.alternativa, a.n);
 }
 const annul = new Map();
 const annulIds = [...new Set(rows.filter(r => r.anuladas > 0).map(r => r.avaliacao_id))];
 if (annulIds.length) for (const a of (await env.DB.prepare("SELECT avaliacao_id,questao_id,politica FROM avaliacao_anulacoes WHERE igreja_id=? AND avaliacao_id IN (" + annulIds.map(() => "?").join(",") + ")").bind(church, ...annulIds).all()).results) annul.set(a.avaliacao_id + "|" + a.questao_id, a.politica);
 const view = r => {
  const sq = snaps.get(r.avaliacao_id)?.get(r.questao_id);
  const d = difficulty(r.maxc > 0 ? r.obt / r.maxc : null, r.validos);
  const alternativas = ["MULTIPLA_UMA", "MULTIPLA_VARIAS", "VERDADEIRO_FALSO"].includes(r.tipo) ? (sq?.alternativas ?? []).map((a, i) => {
   const n = altCounts.get(r.avaliacao_id + "|" + r.questao_id + "|" + a.id) ?? 0;
   return {letra: String.fromCharCode(65 + i), texto: String(a.texto ?? "").slice(0, 160), correta: Number(a.correta) === 1 || a.correta === true, respostas: n, percentual: rate(n, r.validos)};
  }) : [];
  return {
   avaliacao_id: r.avaliacao_id, avaliacao: r.titulo, questao_id: r.questao_id, numero: r.numero, tipo: r.tipo, tipo_rotulo: TYPE_LABEL[r.tipo] ?? r.tipo,
   enunciado: String(sq?.enunciado ?? "").slice(0, 400), referencia_biblica: sq?.referencia_biblica ?? null,
   respostas: r.validos, taxa_acerto: rate(r.corretas, r.validos), taxa_erro: rate(r.incorretas, r.validos), taxa_branco: rate(r.brancos, r.validos), taxa_parcial: rate(r.parciais, r.validos),
   pontuacao_media: r.validos ? r2(r.obt / 100 / r.validos) : null, pontuacao_maxima: r.validos ? r2(r.maxc / 100 / r.validos) : null,
   ...d, anulada: r.anuladas > 0, politica_anulacao: annul.get(r.avaliacao_id + "|" + r.questao_id) ?? (r.anuladas > 0 ? "ANULADA" : null), alternativas
  };
 };
 // Conteúdos a revisar: referências bíblicas das questões com aproveitamento abaixo de 50% e amostra suficiente.
 const review = new Map();
 for (const h of hard) {
  const key = contentKey(snaps.get(h.avaliacao_id)?.get(h.questao_id)?.referencia_biblica) ?? "Sem referência bíblica";
  const c = review.get(key) ?? {conteudo: key, questoes: 0, obt: 0, max: 0};
  c.questoes++; c.obt += h.obt; c.max += h.maxc; review.set(key, c);
 }
 return {
  itens: rows.map(view), total: count.n ?? 0, pagina: page, por_pagina: size, tem_mais: !all && offset + rows.length < (count.n ?? 0),
  resumo: {questoes: count.n ?? 0, anuladas: count.anuladas ?? 0, amostra_insuficiente: count.insuficientes ?? 0, amostra_minima: MIN_SAMPLE},
  conteudos_revisar: [...review.values()].map(c => ({conteudo: c.conteudo, questoes: c.questoes, aproveitamento: c.max ? r2(100 * c.obt / c.max) : null})).sort((a, b) => (a.aproveitamento ?? 0) - (b.aproveitamento ?? 0)).slice(0, 12),
  criterios: "Índice de facilidade p = pontuação média ÷ pontuação máxima (0 a 1); dificuldade = 1 − p. Difícil: p < 0,30; média: 0,30 a 0,70; fácil: p > 0,70. Abaixo de " + MIN_SAMPLE + " respostas válidas, a amostra é insuficiente e a questão não é classificada. Questões anuladas ficam fora dos índices."
 };
}

// ---------- Ranking ----------

// Missão 08: sem configuração salva (igreja nova), o ranking fica desabilitado. Configurações existentes são preservadas.
// O desempate pelo menor tempo é opcional (padrão: desligado, priorizando o desempenho pedagógico).
export async function rankingConfig(env, church) {
 const row = await env.DB.prepare("SELECT ranking_habilitado,ranking_visivel_alunos,ranking_posicoes,ranking_desempate_tempo FROM avaliacao_configuracoes WHERE igreja_id=?").bind(church).first();
 return {habilitado: row ? row.ranking_habilitado === 1 : false, visibilidade_alunos: row?.ranking_visivel_alunos ?? "OCULTO", posicoes: row?.ranking_posicoes ?? 10, desempate_tempo: row?.ranking_desempate_tempo === 1};
}

// Exportar: administradores e superintendentes (Missão 01); professores somente quando o administrador autorizar
// (Missão 08). O conteúdo exportado continua limitado ao escopo de classes de quem exporta.
export async function canExport(env, actor) {
 if (capabilities(actor.perfil).exportar) return true;
 if (actor.perfil !== "PROFESSOR") return false;
 const row = await env.DB.prepare("SELECT exportacao_professores FROM avaliacao_configuracoes WHERE igreja_id=?").bind(actor.igreja_id).first().catch(() => null);
 return row?.exportacao_professores === 1;
}

async function saveRankingConfig(env, actor, req) {
 if (actor.perfil !== "ADMIN") return fail("Somente o administrador configura o ranking.", 403);
 const body = await readBody(req);
 if (!body) return fail("Dados inválidos.", 400);
 const cur = await rankingConfig(env, actor.igreja_id);
 const desempate = body.desempate_tempo === undefined ? cur.desempate_tempo : body.desempate_tempo;
 if (typeof desempate !== "boolean") return fail("Informe se o tempo de resolução desempata.", 400);
 const habilitado = body.habilitado === undefined ? cur.habilitado : body.habilitado;
 const vis = body.visibilidade_alunos ?? cur.visibilidade_alunos;
 const pos = body.posicoes ?? cur.posicoes;
 if (typeof habilitado !== "boolean") return fail("Informe se o ranking está habilitado.", 400);
 if (!RANKING_VISIBILITY.includes(vis)) return fail("Visibilidade inválida.", 400);
 if (!Number.isInteger(pos) || pos < 3 || pos > 100) return fail("A quantidade de posições deve ficar entre 3 e 100.", 400);
 const now = new Date().toISOString();
 await env.DB.batch([
  env.DB.prepare("INSERT INTO avaliacao_configuracoes(igreja_id,ranking_habilitado,ranking_visivel_alunos,ranking_posicoes,ranking_desempate_tempo,atualizado_por,updated_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(igreja_id) DO UPDATE SET ranking_habilitado=excluded.ranking_habilitado,ranking_visivel_alunos=excluded.ranking_visivel_alunos,ranking_posicoes=excluded.ranking_posicoes,ranking_desempate_tempo=excluded.ranking_desempate_tempo,atualizado_por=excluded.atualizado_por,updated_at=excluded.updated_at").bind(actor.igreja_id, habilitado ? 1 : 0, vis, pos, desempate ? 1 : 0, actor.id, now),
  env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) VALUES (?,?,NULL,?,?,?,?)").bind(crypto.randomUUID(), actor.igreja_id, actor.id, "RANKING_CONFIGURADO", JSON.stringify({antes: cur, depois: {habilitado, visibilidade_alunos: vis, posicoes: pos, desempate_tempo: desempate}}), now)
 ]);
 return reply(await rankingConfig(env, actor.igreja_id));
}

export const rankingCriteria = (desempateTempo = false) => [
 "Somente resultados finais (já com a política de múltiplas tentativas, anulações e revisões aplicadas) de avaliações não canceladas.",
 "Aproveitamento percentual normalizado (0 a 100) para comparar avaliações com pontuações diferentes; média arredondada a 2 casas.",
 "1º critério: maior média de aproveitamento (desempenho pedagógico).",
 "2º critério (desempate): maior número de avaliações com resultado final no período.",
 ...(desempateTempo ? ["3º critério (desempate, habilitado pelo administrador): menor tempo médio de resolução."] : []),
 "Persistindo o empate, os alunos dividem a mesma posição (ex.: 1º, 1º, 3º) e são listados em ordem alfabética.",
 "Para alunos, entram apenas avaliações com resultado já divulgado, nota visível e ranking autorizado na avaliação."
];
export const RANKING_CRITERIA = rankingCriteria(false);

export async function rankingData(env, actor, scope, url) {
 const church = actor.igreja_id, now = new Date().toISOString();
 const config = await rankingConfig(env, church);
 const student = actor.perfil === "ALUNO";
 if (student && (!config.habilitado || config.visibilidade_alunos === "OCULTO")) return {error: "O ranking não está disponível para alunos.", status: 403};
 if (!student && !config.habilitado && actor.perfil !== "ADMIN") return {error: "O ranking está desabilitado pelo administrador.", status: 403};
 const tipo = url.searchParams.get("tipo") || "igreja";
 if (!RANKING_TYPES.includes(tipo)) return {error: "Tipo de ranking inválido.", status: 400};
 const args = [church];
 let where = "r.igreja_id=? AND r.status='FINAL' AND r.percentual IS NOT NULL AND a.cancelada_em IS NULL AND a.versao_publicada_id IS NOT NULL AND p.perfil='ALUNO'";
 const filtros = {tipo};
 const need = key => { const v = url.searchParams.get(key); if (!v || !isId(v)) return null; filtros[key] = v; return v; };
 if (tipo === "avaliacao") {
  const id = need("avaliacao_id"); if (!id) return {error: "Escolha a avaliação.", status: 400};
  if (student && !(await env.DB.prepare("SELECT 1 AS ok FROM avaliacoes a WHERE a.id=? AND a.igreja_id=? AND " + STUDENT_ELIGIBLE_SQL).bind(id, church, actor.classe_id ?? "", actor.id, actor.id).first())) return {error: "Avaliação não encontrada.", status: 404};
  where += " AND a.id=?"; args.push(id);
 } else if (tipo === "classe") {
  const id = student ? actor.classe_id : need("classe_id");
  if (!id) return {error: "Escolha a classe.", status: 400};
  if (!student && scope !== null && !scope.has(id)) return {error: "Classe fora do seu escopo.", status: 403};
  filtros.classe_id = id; where += " AND p.classe_id=?"; args.push(id);
 } else if (tipo === "trimestre") {
  const id = need("trimestre_id"); if (!id) return {error: "Escolha o trimestre.", status: 400};
  where += " AND a.trimestre_id=?"; args.push(id);
 } else if (tipo === "periodo") {
  const de = validRange(url.searchParams.get("de")), ate = validRange(url.searchParams.get("ate"));
  if (!de || !ate) return {error: "Informe o início e o fim do período.", status: 400};
  const ateFull = /^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("ate")) ? ate.slice(0, 10) + "T23:59:59.999Z" : ate;
  if (de > ateFull) return {error: "O início do período deve ser anterior ao fim.", status: 400};
  filtros.de = de; filtros.ate = ateFull; where += " AND " + REF_SQL + ">=? AND " + REF_SQL + "<=?"; args.push(de, ateFull);
 }
 if (student) { where += " AND a.exibir_ranking=1 AND a.exibir_nota=1 AND " + RELEASE_REACHED_SQL("?"); args.push(now); }
 else if (scope !== null) { const ids = [...scope]; where += ids.length ? " AND p.classe_id IN (" + ids.map(() => "?").join(",") + ")" : " AND 0=1"; args.push(...ids); }
 const rows = (await env.DB.prepare("SELECT r.pessoa_id,MIN(p.nome) AS nome,MIN(c.nome) AS classe,round(AVG(r.percentual),2) AS media,count(*) AS avaliacoes,CAST(round(AVG(r.tempo_segundos)) AS INTEGER) AS tempo_medio FROM avaliacao_resultados r JOIN avaliacoes a ON a.id=r.avaliacao_id AND a.igreja_id=r.igreja_id JOIN pessoas p ON p.id=r.pessoa_id AND p.igreja_id=r.igreja_id LEFT JOIN classes c ON c.id=p.classe_id AND c.igreja_id=p.igreja_id WHERE " + where + " GROUP BY r.pessoa_id").bind(...args).all()).results;
 const ranked = rankPositions(rows, {tempo: config.desempate_tempo});
 const base = {tipo, filtros, configuracao: config, criterios: rankingCriteria(config.desempate_tempo)};
 if (student) return {...base, perfil: "ALUNO", ...studentRankingView(ranked, actor.id, {visibilidade: config.visibilidade_alunos, posicoes: config.posicoes}), podio_autorizado: ["TOP_ANONIMO", "COMPLETO"].includes(config.visibilidade_alunos)};
 const all = url.searchParams.get("todos") === "1";
 const {page, size, offset} = pageOf(url);
 const list = all ? ranked : ranked.slice(offset, offset + size);
 return {...base, perfil: actor.perfil, total: ranked.length, pagina: page, por_pagina: size, tem_mais: !all && offset + list.length < ranked.length, podio_autorizado: true,
  podio: ranked.filter(r => r.posicao <= 3).slice(0, 6).map(r => ({posicao: r.posicao, nome: r.nome, classe: r.classe, media: r.media, avaliacoes: r.avaliacoes, empatado: r.empatado})),
  itens: list.map(r => ({posicao: r.posicao, aluno_id: r.pessoa_id, nome: r.nome, classe: r.classe, media: r.media, avaliacoes: r.avaliacoes, tempo_medio: r.tempo_medio, empatado: r.empatado}))};
}

// ---------- Opções de filtro ----------

async function optionsData(env, actor, scope) {
 const church = actor.igreja_id;
 const ids = scope === null ? null : [...scope];
 const classWhere = ids === null ? "" : ids.length ? " AND c.id IN (" + ids.map(() => "?").join(",") + ")" : " AND 0=1";
 const [tri, cls, prof, av, alu] = await Promise.all([
  env.DB.prepare("SELECT id,numero,ano,ativo FROM trimestres WHERE igreja_id=? ORDER BY ano DESC,numero DESC").bind(church).all(),
  env.DB.prepare("SELECT c.id,c.nome FROM classes c WHERE c.igreja_id=?" + classWhere + " ORDER BY c.nome COLLATE NOCASE").bind(church, ...(ids ?? [])).all(),
  actor.perfil === "PROFESSOR" ? {results: [{id: actor.id, nome: actor.nome}]} : env.DB.prepare("SELECT id,nome FROM pessoas WHERE igreja_id=? AND perfil='PROFESSOR' AND ativo=1 ORDER BY nome COLLATE NOCASE").bind(church).all(),
  env.DB.prepare("SELECT a.id,a.titulo AS nome FROM avaliacoes a WHERE a.igreja_id=? AND a.versao_publicada_id IS NOT NULL AND a.cancelada_em IS NULL" + (ids === null ? "" : " AND EXISTS (SELECT 1 FROM avaliacao_classes ac WHERE ac.avaliacao_id=a.id AND ac.igreja_id=a.igreja_id AND ac.classe_id IN (" + (ids.length ? ids.map(() => "?").join(",") : "NULL") + "))") + " ORDER BY " + REF_SQL + " DESC LIMIT 500").bind(church, ...(ids ?? [])).all(),
  env.DB.prepare("SELECT p.id,p.nome FROM pessoas p WHERE p.igreja_id=? AND p.perfil='ALUNO'" + (ids === null ? "" : ids.length ? " AND p.classe_id IN (" + ids.map(() => "?").join(",") + ")" : " AND 0=1") + " ORDER BY p.nome COLLATE NOCASE LIMIT 1000").bind(church, ...(ids ?? [])).all()
 ]);
 return {trimestres: tri.results.map(t => ({id: t.id, nome: t.numero + "º trimestre de " + t.ano, ativo: t.ativo === 1})), classes: cls.results, professores: prof.results, avaliacoes: av.results, alunos: alu.results};
}

// ---------- Relatórios (PDF/XLSX) ----------

const REPORTS = {
 individual: "Resultado individual", classe: "Desempenho por classe", avaliacao: "Resultado por avaliação", trimestral: "Desempenho trimestral",
 ranking: "Ranking", questoes: "Análise de questões", participacao: "Participação dos alunos"
};
const pct = v => v === null || v === undefined ? "Sem dados" : v;
const SITUATION_LABEL = {APROVADO: "Aprovado", ABAIXO_MINIMA: "Abaixo da mínima", AGUARDANDO_CORRECAO: "Aguardando correção", NAO_REALIZADA: "Não realizada", EM_ANDAMENTO: "Em andamento", PENDENTE: "Ainda não realizada"};
const DIFF_LABEL = {FACIL: "Fácil", MEDIA: "Média", DIFICIL: "Difícil", AMOSTRA_INSUFICIENTE: "Amostra insuficiente", SEM_DADOS: "Sem dados"};
const indicatorRows = i => [
 ["Total de avaliações", i.total_avaliacoes], ["Alunos avaliados", i.total_alunos_avaliados], ["Taxa de participação (%)", pct(i.taxa_participacao)], ["Taxa de conclusão (%)", pct(i.taxa_conclusao)],
 ["Média geral (%)", pct(i.media_geral)], ["Mediana (%)", pct(i.mediana)], ["Maior nota (%)", pct(i.maior_nota)], ["Menor nota (%)", pct(i.menor_nota)],
 ["Taxa de aprovação (%)", pct(i.taxa_aprovacao)], ["Taxa de reprovação (%)", pct(i.taxa_reprovacao)], ["Avaliações não realizadas", i.avaliacoes_nao_realizadas],
 ["Correções pendentes", i.correcoes_pendentes], ["Resultados provisórios (fora das médias)", i.resultados_provisorios]
];

async function filterLabels(env, church, f) {
 const out = [];
 const name = async (sql, id) => (await env.DB.prepare(sql).bind(church, id).first())?.n ?? id;
 if (f.tipo) out.push(["Tipo de ranking", {avaliacao: "Por avaliação", classe: "Por classe", trimestre: "Por trimestre", periodo: "Período personalizado", igreja: "Igreja"}[f.tipo] ?? f.tipo]);
 if (f.trimestre_id) out.push(["Trimestre", await name("SELECT numero||'º trimestre de '||ano AS n FROM trimestres WHERE igreja_id=? AND id=?", f.trimestre_id)]);
 if (f.classe_id) out.push(["Classe", await name("SELECT nome AS n FROM classes WHERE igreja_id=? AND id=?", f.classe_id)]);
 if (f.professor_id) out.push(["Professor", await name("SELECT nome AS n FROM pessoas WHERE igreja_id=? AND id=?", f.professor_id)]);
 if (f.avaliacao_id) out.push(["Avaliação", await name("SELECT titulo AS n FROM avaliacoes WHERE igreja_id=? AND id=?", f.avaliacao_id)]);
 if (f.aluno_id) out.push(["Aluno", await name("SELECT nome AS n FROM pessoas WHERE igreja_id=? AND id=?", f.aluno_id)]);
 const day = s => s.slice(8, 10) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4);
 if (f.de) out.push(["Período: início", day(f.de)]);
 if (f.ate) out.push(["Período: fim", day(f.ate)]);
 return out;
}

async function buildReport(env, actor, scope, tipo, url) {
 const church = actor.igreja_id;
 const parsed = await parseFilters(env, actor, scope, url);
 if (parsed.error) return parsed;
 const all = new URL(url); all.searchParams.delete("pagina");
 let indicadores = [], tabelas = [], notas = [], filtros = parsed.filters;
 if (tipo === "individual") {
  if (!parsed.filters.aluno_id) return {error: "Escolha o aluno.", status: 400};
  const p = await studentProfile(env, actor, scope, parsed.filters.aluno_id, parsed);
  if (!p) return {error: "Aluno não encontrado.", status: 404};
  indicadores = [["Aluno", p.aluno.nome], ["Classe", p.aluno.classe ?? "Sem classe"], ...indicatorRows(p.indicadores), ["Média acumulada (%)", pct(p.indicadores.media_acumulada)], ["Questões em branco", p.indicadores.questoes_em_branco]];
  tabelas = [
   {titulo: "Histórico", colunas: ["Avaliação", "Data", "Trimestre", "Situação", "Aproveitamento (%)", "Nota", "Tentativas"], linhas: p.historico.map(h => [h.avaliacao, h.data?.slice(0, 10) ?? "", h.trimestre ?? "", SITUATION_LABEL[h.situacao] ?? h.situacao, h.percentual, h.nota, h.tentativas])},
   {titulo: "Desempenho por tipo", colunas: ["Tipo de questão", "Questões", "Aproveitamento (%)"], linhas: p.desempenho_por_tipo.map(t => [t.rotulo, t.questoes, t.aproveitamento])},
   {titulo: "Conteúdos com dificuldade", colunas: ["Conteúdo", "Questões", "Aproveitamento (%)"], linhas: p.dificuldades.map(d => [d.conteudo, d.questoes, d.aproveitamento])},
   {titulo: "Pontos fortes", colunas: ["Conteúdo", "Questões", "Aproveitamento (%)"], linhas: p.pontos_fortes.map(d => [d.conteudo, d.questoes, d.aproveitamento])},
   {titulo: "Recomendações", colunas: ["Recomendação", "Base"], linhas: p.recomendacoes.map(r => [r.texto, r.base])}
  ];
 } else if (tipo === "classe" || tipo === "trimestral") {
  const [panel, cls] = await Promise.all([panelData(env, actor, parsed), classesData(env, actor, parsed)]);
  indicadores = indicatorRows(panel.indicadores);
  tabelas = [{titulo: "Classes", colunas: ["Classe", "Resultados finais", "Média (%)", "Mediana (%)", "Aprovação (%)", "Participação (%)", "Não realizadas", "Acompanhamento"],
   linhas: cls.classes.map(c => [c.classe, c.resultados_finais, c.media_geral, c.mediana, c.taxa_aprovacao, c.taxa_participacao, c.avaliacoes_nao_realizadas, c.acompanhamento ? c.motivos.join("; ") : c.amostra_insuficiente ? "Amostra insuficiente" : "Não"])}];
  if (tipo === "trimestral") {
   const names = new Map(cls.classes.map(c => [c.classe_id, c.classe]));
   tabelas.push({titulo: "Comparativo por trimestre", colunas: ["Classe", "Trimestre", "Resultados", "Média (%)", "Aprovação (%)", "Participação (%)"], linhas: cls.comparativo.map(c => [names.get(c.classe_id) ?? "Sem classe", c.trimestre, c.resultados, c.media, c.taxa_aprovacao, c.taxa_participacao])});
   tabelas.push({titulo: "Evolução mensal", colunas: ["Mês", "Avaliações", "Resultados", "Média (%)", "Aprovação (%)"], linhas: panel.evolucao.map(e => [e.mes, e.avaliacoes, e.resultados, e.media, e.taxa_aprovacao])});
  }
  notas = [cls.criterios_acompanhamento];
 } else if (tipo === "avaliacao") {
  if (!parsed.filters.avaliacao_id) return {error: "Escolha a avaliação.", status: 400};
  const panel = await panelData(env, actor, parsed);
  const now = new Date().toISOString();
  const cte = pairsCte(church, parsed, now);
  const rows = await q(env, cte, "SELECT nome,classe_nome,encerrada,iniciadas,entregues,rstatus,pct,nota,aprovado,tentativas FROM pairs ORDER BY nome COLLATE NOCASE");
  indicadores = indicatorRows(panel.indicadores);
  tabelas = [{titulo: "Alunos", colunas: ["Aluno", "Classe", "Situação", "Aproveitamento (%)", "Nota", "Tentativas"], linhas: rows.map(r => [r.nome, r.classe_nome ?? "", r.pct !== null ? (r.aprovado === 1 ? "Aprovado" : "Abaixo da mínima") : r.rstatus ? "Aguardando correção" : r.encerrada === 1 && r.entregues === 0 ? "Não realizada" : r.iniciadas > 0 ? "Em andamento" : "Ainda não realizada", r2(r.pct), r.pct !== null ? r.nota : null, r.iniciadas])}];
 } else if (tipo === "questoes") {
  const qd = await questionsData(env, actor, parsed, all, true);
  indicadores = [["Questões analisadas", qd.resumo.questoes], ["Questões anuladas", qd.resumo.anuladas], ["Questões com amostra insuficiente", qd.resumo.amostra_insuficiente], ["Amostra mínima", qd.resumo.amostra_minima]];
  tabelas = [
   {titulo: "Questões", colunas: ["Avaliação", "Nº", "Tipo", "Referência", "Respostas", "Acertos (%)", "Erros (%)", "Em branco (%)", "Pontuação média", "Índice de facilidade", "Classificação", "Anulada"],
    linhas: qd.itens.map(i => [i.avaliacao, i.numero, i.tipo_rotulo, i.referencia_biblica ?? "", i.respostas, i.taxa_acerto, i.taxa_erro, i.taxa_branco, i.pontuacao_media, i.indice_facilidade, DIFF_LABEL[i.classificacao] ?? i.classificacao, i.anulada ? "Sim" : "Não"])},
   {titulo: "Conteúdos a revisar", colunas: ["Conteúdo", "Questões", "Aproveitamento (%)"], linhas: qd.conteudos_revisar.map(c => [c.conteudo, c.questoes, c.aproveitamento])}
  ];
  notas = [qd.criterios];
 } else if (tipo === "participacao") {
  const [panel, st] = await Promise.all([panelData(env, actor, parsed), studentsData(env, actor, parsed, all, true)]);
  indicadores = indicatorRows(panel.indicadores);
  tabelas = [{titulo: "Participação", colunas: ["Aluno", "Classe", "Avaliações", "Iniciadas", "Entregues", "Não realizadas", "Participação (%)", "Média (%)"], linhas: st.itens.map(s => [s.nome, s.classe ?? "", s.avaliacoes, s.iniciaram, s.entregaram, s.nao_realizadas, s.taxa_participacao, s.media])}];
 } else if (tipo === "ranking") {
  const full = new URL(all); full.searchParams.set("todos", "1");
  const rk = await rankingData(env, actor, scope, full);
  if (rk.error) return rk;
  filtros = rk.filtros;
  indicadores = [["Participantes", rk.total], ["Situação do ranking", rk.configuracao.habilitado ? "Habilitado" : "Desabilitado"]];
  tabelas = [{titulo: "Ranking", colunas: ["Posição", "Aluno", "Classe", "Média (%)", "Avaliações", "Tempo médio (min)", "Empate"], linhas: rk.itens.map(r => [r.posicao, r.nome, r.classe ?? "", r.media, r.avaliacoes, r.tempo_medio === null ? null : r2(r.tempo_medio / 60), r.empatado ? "Sim" : ""])}];
  notas = rk.criterios;
 }
 if (tipo !== "ranking" && tipo !== "questoes") notas = [...notas, ...Object.entries(DENOMINATORS).map(([k, v]) => k.replaceAll("_", " ") + ": " + v)];
 const igreja = (await env.DB.prepare("SELECT nome FROM igrejas WHERE id=?").bind(church).first())?.nome ?? "";
 const {zone} = await monthModifier(env, church);
 const now = new Date();
 const texto = new Intl.DateTimeFormat("pt-BR", {timeZone: zone, dateStyle: "short", timeStyle: "short"}).format(now);
 return {report: {titulo: REPORTS[tipo], igreja, gerado_em: now.toISOString(), gerado_em_texto: texto + " (" + zone + ")", filtros: await filterLabels(env, church, filtros), indicadores, tabelas, notas: [...notas, "Gerado por " + actor.nome + "."]}};
}

async function exportReport(env, actor, scope, tipo, url) {
 // Administradores e superintendentes exportam desde a Missão 01; professores, só com autorização do administrador (Missão 08).
 if (!(await canExport(env, actor))) return fail(actor.perfil === "PROFESSOR" ? "A exportação de relatórios por professores não está autorizada pelo administrador." : "Exportações são restritas a administradores e superintendentes.", 403);
 if (!REPORTS[tipo]) return fail("Relatório desconhecido.", 404);
 const formato = url.searchParams.get("formato") ?? "pdf";
 if (!["pdf", "xlsx", "json"].includes(formato)) return fail("Formato inválido.", 400);
 const built = await buildReport(env, actor, scope, tipo, url);
 if (built.error) return fail(built.error, built.status ?? 400);
 await env.DB.prepare("INSERT INTO avaliacao_eventos(id,igreja_id,avaliacao_id,pessoa_id,tipo,detalhes_json,created_at) VALUES (?,?,?,?,?,?,?)")
  .bind(crypto.randomUUID(), actor.igreja_id, url.searchParams.get("avaliacao_id") && isId(url.searchParams.get("avaliacao_id")) ? url.searchParams.get("avaliacao_id") : null, actor.id, "RELATORIO_EXPORTADO",
   JSON.stringify({tipo, formato, filtros: Object.fromEntries([...url.searchParams].filter(([k]) => k !== "formato"))}), new Date().toISOString()).run().catch(() => null);
 if (formato === "json") return reply(built.report);
 const bytes = formato === "pdf" ? buildPdf(built.report) : buildXlsx(built.report);
 const name = "ebd-" + tipo + "-" + built.report.gerado_em.slice(0, 10) + "." + formato;
 return new Response(bytes, {headers: {
  "Content-Type": formato === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "Content-Disposition": "attachment; filename=\"" + name + "\"", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"
 }});
}

// ---------- Rotas ----------

export async function analyticsRoutes(env, actor, scope, parts, method, req, url) {
 const head = parts[1];
 if (head === "ranking") {
  if (parts.length === 3 && parts[2] === "configuracao") {
   if (method === "GET") return MANAGERS.includes(actor.perfil) ? reply({...(await rankingConfig(env, actor.igreja_id)), pode_editar: actor.perfil === "ADMIN", criterios: rankingCriteria((await rankingConfig(env, actor.igreja_id)).desempate_tempo)}) : fail("Acesso negado.", 403);
   if (method === "PUT") return saveRankingConfig(env, actor, req);
   return fail("Método não permitido.", 405);
  }
  if (parts.length !== 2 || method !== "GET") return fail("Rota não encontrada.", 404);
  const data = await rankingData(env, actor, scope, url);
  return data.error ? fail(data.error, data.status) : reply(data);
 }
 if (!MANAGERS.includes(actor.perfil)) return fail("A inteligência pedagógica é restrita a professores, superintendentes e administradores.", 403);
 if (method !== "GET") return fail("Método não permitido.", 405);
 if (head === "relatorios" && parts.length === 3) return exportReport(env, actor, scope, parts[2], url);
 if (head !== "analises") return fail("Rota não encontrada.", 404);
 const view = parts[2];
 if (view === "opcoes" && parts.length === 3) return reply({...(await optionsData(env, actor, scope)), escopo_igreja: CHURCH_WIDE_ROLES.includes(actor.perfil)});
 const parsed = await parseFilters(env, actor, scope, url);
 if (parsed.error) return fail(parsed.error, parsed.status ?? 400);
 if (view === "painel" && parts.length === 3) return reply({...(await panelData(env, actor, parsed)), filtros: parsed.filters});
 if (view === "classes" && parts.length === 3) return reply({...(await classesData(env, actor, parsed)), filtros: parsed.filters});
 if (view === "alunos" && parts.length === 3) return reply({...(await studentsData(env, actor, parsed, url)), filtros: parsed.filters});
 if (view === "alunos" && parts.length === 4) {
  if (!isId(parts[3])) return fail("Aluno não encontrado.", 404);
  const p = await studentProfile(env, actor, scope, parts[3], parsed);
  return p ? reply({...p, filtros: parsed.filters}) : fail("Aluno não encontrado.", 404);
 }
 if (view === "questoes" && parts.length === 3) return reply({...(await questionsData(env, actor, parsed, url)), filtros: parsed.filters});
 return fail("Rota não encontrada.", 404);
}
