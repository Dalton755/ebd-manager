// Missão 07: regras puras de inteligência pedagógica (sem acesso ao banco).
// Toda comparação entre avaliações usa o aproveitamento percentual (0 a 100), que normaliza pontuações máximas diferentes.

export const MIN_SAMPLE = 5; // abaixo disso, índices de questão e alertas de classe são marcados como amostra insuficiente
export const ATTENTION = {media: 60, aprovacao: 60, participacao: 50}; // limites (%) para sinalizar acompanhamento pedagógico
export const RANKING_TYPES = ["avaliacao", "classe", "trimestre", "periodo", "igreja"];
export const RANKING_VISIBILITY = ["OCULTO", "POSICAO_PROPRIA", "TOP_ANONIMO", "COMPLETO"];
export const TYPE_LABEL = {MULTIPLA_UMA: "Escolha única", MULTIPLA_VARIAS: "Múltipla escolha", VERDADEIRO_FALSO: "Verdadeiro ou falso", LACUNAS: "Lacunas", DISCURSIVA: "Discursiva"};

export const r2 = v => v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100;
export const rate = (part, total) => total > 0 ? r2(100 * part / total) : null; // sem denominador não há taxa (nunca 0%)

export function median(values) {
 const v = values.filter(x => x !== null && x !== undefined && Number.isFinite(Number(x))).map(Number).sort((a, b) => a - b);
 if (!v.length) return null;
 const m = Math.floor(v.length / 2);
 return r2(v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2);
}

// Faixas de 10 pontos percentuais: 0–9,99 … 90–100 (100% entra na última faixa).
export function distribution(percentuals) {
 const buckets = Array.from({length: 10}, (_, i) => ({faixa: i * 10 + "–" + (i === 9 ? 100 : i * 10 + 10), de: i * 10, ate: i === 9 ? 100 : i * 10 + 10, alunos: 0}));
 for (const p of percentuals) if (p !== null && p !== undefined) buckets[Math.min(9, Math.max(0, Math.floor(Number(p) / 10)))].alunos++;
 return buckets;
}

export const bucketSql = col => "MIN(9,MAX(0,CAST(" + col + "/10 AS INTEGER)))";

// Sinalização de classes que precisam de acompanhamento (com motivos legíveis).
export function attentionFor(row) {
 const reasons = [];
 const enough = (row.resultados ?? 0) >= MIN_SAMPLE;
 if (enough && row.media !== null && row.media < ATTENTION.media) reasons.push("Média de aproveitamento abaixo de " + ATTENTION.media + "%");
 if (enough && row.aprovacao !== null && row.aprovacao < ATTENTION.aprovacao) reasons.push("Aprovação abaixo de " + ATTENTION.aprovacao + "%");
 if ((row.alvo ?? 0) >= MIN_SAMPLE && row.participacao !== null && row.participacao < ATTENTION.participacao) reasons.push("Participação abaixo de " + ATTENTION.participacao + "%");
 return {acompanhamento: reasons.length > 0, motivos: reasons, amostra_insuficiente: !enough};
}

// Índice de facilidade p = pontuação média ÷ pontuação máxima (0 a 1). Dificuldade = 1 − p.
export function difficulty(p, n) {
 if (p === null || p === undefined) return {indice_facilidade: null, indice_dificuldade: null, classificacao: "SEM_DADOS", amostra_insuficiente: true};
 const insufficient = n < MIN_SAMPLE;
 const ip = Math.round(p * 1000) / 1000;
 return {
  indice_facilidade: ip, indice_dificuldade: Math.round((1 - p) * 1000) / 1000, amostra_insuficiente: insufficient,
  classificacao: insufficient ? "AMOSTRA_INSUFICIENTE" : p < 0.3 ? "DIFICIL" : p <= 0.7 ? "MEDIA" : "FACIL"
 };
}

// Ranking: média dos percentuais (desc) → mais avaliações concluídas (desc) → menor tempo médio (asc).
// Persistindo o empate, as posições são compartilhadas (1, 1, 3). A ordem de exibição dentro do empate é alfabética.
// Missão 08: o desempate pelo menor tempo médio é opcional ({tempo: true}); sem ele, prevalece o desempenho pedagógico.
export function rankPositions(rows, {tempo = false} = {}) {
 const key = r => [-(r.media ?? -1), -(r.avaliacoes ?? 0), tempo ? r.tempo_medio ?? Number.MAX_SAFE_INTEGER : 0];
 const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
 const sorted = [...rows].sort((a, b) => cmp(a, b) || String(a.nome ?? "").localeCompare(String(b.nome ?? ""), "pt-BR"));
 let position = 0;
 return sorted.map((r, i) => {
  if (i === 0 || cmp(sorted[i - 1], r) !== 0) position = i + 1;
  return {...r, posicao: position, empatado: (i > 0 && cmp(sorted[i - 1], r) === 0) || (i < sorted.length - 1 && cmp(sorted[i + 1], r) === 0)};
 });
}

// Visão do ranking para o aluno conforme a configuração do administrador.
export function studentRankingView(ranked, me, {visibilidade, posicoes}) {
 const own = ranked.find(r => r.pessoa_id === me) ?? null;
 const mine = own ? {posicao: own.posicao, media: own.media, avaliacoes: own.avaliacoes, empatado: own.empatado} : null;
 if (visibilidade === "POSICAO_PROPRIA") return {itens: [], minha_posicao: mine, total: ranked.length};
 const top = ranked.filter(r => r.posicao <= posicoes).slice(0, Math.max(posicoes, 0) + 20);
 return {
  total: ranked.length, minha_posicao: mine,
  itens: top.map((r, i) => ({posicao: r.posicao, media: r.media, avaliacoes: r.avaliacoes, empatado: r.empatado, voce: r.pessoa_id === me,
   nome: visibilidade === "COMPLETO" || r.pessoa_id === me ? r.nome : "Participante " + (i + 1)}))
 };
}

// Recomendações pedagógicas determinísticas: cada uma cita o dado que a originou. Sem dados suficientes, nada é inventado.
export function recommendations({resultados, media, porTipo, naoRespondidas, totalItens, naoRealizadas, evolucao, dificuldades}) {
 const out = [];
 if (resultados < 2) return [{tipo: "DADOS", texto: "Ainda há poucos resultados definitivos (" + resultados + ") para recomendações confiáveis. Acompanhe as próximas avaliações.", base: "resultados definitivos"}];
 if (media !== null && media < ATTENTION.media) out.push({tipo: "ACOMPANHAMENTO", texto: "A média de aproveitamento (" + fmt(media) + "%) está abaixo de " + ATTENTION.media + "%. Considere um acompanhamento individual e a revisão dos conteúdos em sala.", base: "média acumulada"});
 for (const t of porTipo) if (t.questoes >= 3 && t.aproveitamento !== null && t.aproveitamento < ATTENTION.media) out.push({tipo: "TIPO_QUESTAO", texto: "Desempenho de " + fmt(t.aproveitamento) + "% em questões de " + (TYPE_LABEL[t.tipo] ?? t.tipo).toLowerCase() + ". Pratique esse formato com exemplos em aula.", base: t.questoes + " questões desse tipo"});
 if (totalItens >= 5 && naoRespondidas / totalItens >= 0.2) out.push({tipo: "EM_BRANCO", texto: naoRespondidas + " de " + totalItens + " questões ficaram sem resposta. Incentive o aluno a responder todas e a administrar o tempo.", base: "questões em branco"});
 if (naoRealizadas > 0) out.push({tipo: "PARTICIPACAO", texto: naoRealizadas + " avaliação(ões) encerrada(s) sem entrega. Converse sobre a participação e as dificuldades de acesso.", base: "avaliações não realizadas"});
 if (evolucao.length >= 3) {
  const last = evolucao.slice(-3).map(e => e.percentual);
  if (last[0] > last[1] && last[1] > last[2]) out.push({tipo: "TENDENCIA", texto: "Queda nas três últimas avaliações (" + last.map(fmt).join("% → ") + "%). Vale uma conversa de acompanhamento.", base: "evolução das notas"});
  if (last[0] < last[1] && last[1] < last[2]) out.push({tipo: "PROGRESSO", texto: "Melhora contínua nas três últimas avaliações (" + last.map(fmt).join("% → ") + "%). Reconheça e incentive o progresso.", base: "evolução das notas"});
 }
 if (dificuldades.length) out.push({tipo: "CONTEUDO", texto: "Revisar com o aluno: " + dificuldades.slice(0, 3).map(d => d.conteudo + " (" + fmt(d.aproveitamento) + "%)").join(", ") + ".", base: "conteúdos com menor aproveitamento"});
 if (!out.length) out.push({tipo: "MANTER", texto: "Desempenho consistente nos dados disponíveis. Mantenha o acompanhamento regular.", base: "indicadores do aluno"});
 return out;
}

const fmt = v => v === null || v === undefined ? "—" : Number(v).toLocaleString("pt-BR", {maximumFractionDigits: 1});

// Conteúdo de uma questão para agrupamento: a referência bíblica (livro e capítulo) quando existir.
export function contentKey(reference) {
 if (!reference || typeof reference !== "string") return null;
 const first = reference.split(/[;,]/)[0].trim();
 const m = first.match(/^((?:\d\s*)?[A-Za-zÀ-ÿ]+(?:\s+[A-Za-zÀ-ÿ]+)*)\s*(\d+)?/);
 return m ? (m[1].trim() + (m[2] ? " " + m[2] : "")) : first.slice(0, 60);
}

export function validRange(value) {
 if (!value) return null;
 if (typeof value !== "string" || value.length > 40) return undefined;
 const d = new Date(value);
 return Number.isFinite(d.getTime()) ? d.toISOString() : undefined;
}
