import test from "node:test";
import assert from "node:assert/strict";
import {dispatchReminders} from "../worker/reminders-preview.mjs";

test("lembrete de escala alcança docente independentemente do perfil administrativo",async()=>{
 const queries=[];
 const DB={
  prepare(sql){return{bind(...args){queries.push({sql,args});return this;},async all(){return{results:[]};}}},
  async batch(){throw new Error("Nenhum envio deve ser feito sem registros");}
 };
 await dispatchReminders({DB},new Date("2026-12-07T12:45:00.000Z"));
 assert.equal(queries.length,6);
 const teacher=queries.filter(q=>q.sql.includes("p.id=a.professor_id"));
 assert.equal(teacher.length,2);
 for(const {sql,args} of teacher){
  assert.match(sql,/p\.perfil IN \('ADMIN','SUPERINTENDENTE','PASTOR','PROFESSOR'\)/);
  assert.equal(args.length,5);
 }
 for(const {sql,args} of queries.filter(q=>!teacher.includes(q))){
  assert.match(sql,/p\.perfil=\?/);
  assert.equal(args.length,6);
 }
});
