// Missão 07: dados sintéticos gravados direto nas tabelas (somente no banco simulado dos testes).
// Reproduz o estado consolidado pela Missão 06: versão publicada, tentativas corrigidas, resultado por aluno e itens de correção.
import {IG_A} from "./assessment-fixture.mjs";

// Identificadores no formato UUID aceito pelo isId do Worker.
let counter = 5000;
export const nid = () => "00000000-0000-4000-9000-" + String(++counter).padStart(12, "0");

export function addStudent(db, {church = IG_A, classe, nome, ativo = 1}) {
 const id = nid();
 db.prepare("INSERT INTO pessoas(id,igreja_id,classe_id,nome,email,perfil,status,ativo) VALUES (?,?,?,?,?,'ALUNO','ATIVO',?)").run(id, church, classe, nome, id + "@t", ativo);
 return id;
}

export function addAssessment(db, {church = IG_A, titulo, classes, autor, status = "ENCERRADA", liberada_em = "2026-10-05T12:00:00.000Z", encerra_em = null,
 trimestre_id = null, cancelada = false, exibir_ranking = 0, exibir_nota = 1, divulgacao_modo = "AUTOMATICA", nota_minima = 6, questions = [], publico_modo = "CLASSES"}) {
 const id = nid(), vid = nid();
 const qs = questions.map((q, i) => ({id: q.id ?? nid(), numero: i + 1, tipo: q.tipo ?? "MULTIPLA_UMA", enunciado: q.enunciado ?? "Questão " + (i + 1), pontuacao: q.pontuacao ?? 2,
  referencia_biblica: q.referencia_biblica ?? null, alternativas: (q.alternativas ?? []).map((a, j) => ({id: a.id ?? nid(), texto: a.texto ?? "Alt " + j, correta: a.correta ? 1 : 0}))}));
 db.prepare("INSERT INTO avaliacoes(id,igreja_id,titulo,status,criado_por,atualizado_por,created_at,updated_at,trimestre_id,liberada_em,publicada_em,encerra_em,cancelada_em,exibir_ranking,exibir_nota,divulgacao_modo,nota_minima,pontuacao_maxima,publico_modo,versao_publicada_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,10,?,NULL)")
  .run(id, church, titulo, status, autor, autor, liberada_em, liberada_em, trimestre_id, liberada_em, liberada_em, encerra_em, cancelada ? "2026-11-30T00:00:00.000Z" : null, exibir_ranking, exibir_nota, divulgacao_modo, nota_minima, publico_modo);
 db.prepare("INSERT INTO avaliacao_versoes(id,igreja_id,avaliacao_id,numero,configuracao_json,questoes_json,total_questoes,pontuacao_total,hash,publicada_por,created_at) VALUES (?,?,?,1,'{}',?,?,?,?,?,?)")
  .run(vid, church, id, JSON.stringify(qs), Math.max(1, qs.length), qs.reduce((s, q) => s + q.pontuacao, 0) || 10, "a".repeat(64), autor, liberada_em);
 db.prepare("UPDATE avaliacoes SET versao_publicada_id=? WHERE id=?").run(vid, id);
 for (const q of qs) db.prepare("INSERT INTO avaliacao_questoes(id,igreja_id,avaliacao_id,tipo,enunciado,criado_por,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)").run(q.id, church, id, q.tipo, q.enunciado, autor, liberada_em, liberada_em);
 for (const c of classes) db.prepare("INSERT INTO avaliacao_classes(avaliacao_id,igreja_id,classe_id,created_at) VALUES (?,?,?,?)").run(id, church, c, liberada_em);
 return {id, vid, questions: qs};
}

// Uma tentativa entregue e corrigida; `status` do resultado: FINAL, PENDENTE ou PARCIAL. `itens`: [{questao, situacao, max, pts}] em pontos.
export function addResult(db, {church = IG_A, avaliacao, pessoa, percentual, status = "FINAL", nota_minima = 6, tempo = 600, tentativas = 1, itens = [], vid = null, numero = 1, respostas = {}}) {
 const tid = nid();
 const iniciada = "2026-10-05T13:00:00.000Z", fim = new Date(Date.parse(iniciada) + tempo * 1000).toISOString();
 const nota = percentual === null ? null : Math.round(percentual * 10) / 100;
 const corr = status === "FINAL" ? "CONCLUIDA" : "PENDENTE";
 const aprovado = status === "FINAL" ? (nota >= nota_minima ? 1 : 0) : null;
 db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,finalizada_em,finalizacao,created_at,updated_at,correcao_status,percentual,nota,aprovado,versao_publicada_id) VALUES (?,?,?,?,?,'EM_ANDAMENTO',?,?,'ALUNO',?,?,?,?,?,?,?)")
  .run(tid, church, avaliacao, pessoa, numero, iniciada, fim, iniciada, fim, corr, status === "FINAL" ? percentual : null, status === "FINAL" ? nota : null, aprovado, vid);
 for (const [qid, value] of Object.entries(respostas)) db.prepare("INSERT INTO avaliacao_respostas(id,igreja_id,tentativa_id,questao_id,resposta_json,salva_em) VALUES (?,?,?,?,?,?)").run(nid(), church, tid, qid, JSON.stringify(value), iniciada);
 db.prepare("UPDATE avaliacao_tentativas SET status='ENVIADA' WHERE id=?").run(tid); // respostas entregues ficam imutáveis (gatilho da Missão 06)
 db.prepare("INSERT INTO avaliacao_resultados(id,igreja_id,avaliacao_id,pessoa_id,tentativa_id,pontuacao,nota,aprovado,status,tempo_segundos,pontuacao_maxima,percentual,politica_nota,tentativas,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,10,?,'MAIOR',?,?,?) ON CONFLICT(avaliacao_id,pessoa_id) DO UPDATE SET tentativa_id=excluded.tentativa_id,percentual=excluded.percentual,nota=excluded.nota,aprovado=excluded.aprovado,status=excluded.status,tentativas=excluded.tentativas")
  .run(nid(), church, avaliacao, pessoa, tid, nota, status === "FINAL" ? nota : null, aprovado, status, tempo, status === "FINAL" ? percentual : null, tentativas, fim, fim);
 itens.forEach((it, i) => {
  db.prepare("INSERT INTO avaliacao_correcao_itens(id,igreja_id,avaliacao_id,tentativa_id,pessoa_id,questao_id,numero,tipo,maximo_cent,pontuacao_cent,automatica_cent,situacao,origem,considerada,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'AUTOMATICA',?,?,?)")
   .run(nid(), church, avaliacao, tid, pessoa, it.questao.id, it.questao.numero ?? i + 1, it.questao.tipo, Math.round((it.max ?? 2) * 100), it.situacao === "PENDENTE" ? null : Math.round((it.pts ?? 0) * 100), null, it.situacao, it.considerada ?? 1, fim, fim);
 });
 return tid;
}

// Tentativa iniciada e ainda em andamento (sem resultado).
export function addOpenAttempt(db, {church = IG_A, avaliacao, pessoa}) {
 const tid = nid();
 db.prepare("INSERT INTO avaliacao_tentativas(id,igreja_id,avaliacao_id,pessoa_id,numero,status,iniciada_em,created_at,updated_at) VALUES (?,?,?,?,1,'EM_ANDAMENTO',?,?,?)").run(tid, church, avaliacao, pessoa, new Date().toISOString(), new Date().toISOString(), new Date().toISOString());
 return tid;
}
