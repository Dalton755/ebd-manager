import {FinanceError} from './asaas-preview.mjs';
export function reportFilters(params){
 const values=[],clauses=[];
 for(const [key,op] of [['from','>='],['to','<=']]){const value=params.get(key);if(value){if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||Number.isNaN(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw new FinanceError('Período inválido.',400);clauses.push(`substr(COALESCE(p.paid_at,p.due_date,c.created_at),1,10) ${op} ?`);values.push(value);}}
 if(params.get('from')&&params.get('to')&&params.get('from')>params.get('to'))throw new FinanceError('Período inválido.',400);
 const frequency=params.get('frequency'),status=params.get('status');
 if(frequency){if(!['ONCE','MONTHLY'].includes(frequency))throw new FinanceError('Modalidade inválida.',400);clauses.push('c.frequency=?');values.push(frequency);}
 if(status){if(!['PENDING','CONFIRMED','OVERDUE','CANCELED','REFUNDED','FAILED'].includes(status))throw new FinanceError('Status inválido.',400);clauses.push('p.status=?');values.push(status);}
 return {where:clauses.length?' WHERE '+clauses.join(' AND '):'',values};
}
export async function financialReport(env,params){
 const {where,values}=reportFilters(params);
 const received="p.provider_status IN ('RECEIVED','RECEIVED_IN_CASH') AND p.status='CONFIRMED'";
 const retained=`CASE WHEN ${received} THEN MAX(0,p.amount_cents-p.refunded_cents) ELSE 0 END`;
 const base=' FROM platform_contributions c LEFT JOIN platform_contribution_payments p ON p.contribution_id=c.id';
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const totals=await env.DB.prepare(`SELECT COALESCE(SUM(${retained}),0) received_cents, COALESCE(SUM(CASE WHEN substr(p.paid_at,1,7)=? THEN ${retained} ELSE 0 END),0) month_cents, COALESCE(SUM(CASE WHEN substr(p.paid_at,1,4)=? THEN ${retained} ELSE 0 END),0) year_cents,COUNT(DISTINCT c.id) contributions,COUNT(DISTINCT CASE WHEN ${received} THEN c.pessoa_id END) contributors,COUNT(DISTINCT CASE WHEN c.frequency='ONCE' THEN c.id END) once_count,COUNT(DISTINCT CASE WHEN c.frequency='MONTHLY' THEN c.id END) monthly_count,COUNT(CASE WHEN p.status='PENDING' THEN 1 END) pending_count,COUNT(CASE WHEN p.status='OVERDUE' THEN 1 END) overdue_count,COUNT(CASE WHEN ${received} THEN 1 END) received_count,COALESCE(SUM(CASE WHEN ${received} AND p.net_cents IS NOT NULL AND p.refunded_cents=0 THEN p.amount_cents-p.net_cents ELSE 0 END),0) known_fees_cents,COALESCE(SUM(CASE WHEN ${received} AND p.net_cents IS NOT NULL AND p.refunded_cents=0 THEN p.net_cents ELSE 0 END),0) known_net_cents,COUNT(CASE WHEN ${received} AND (p.net_cents IS NULL OR p.refunded_cents>0) THEN 1 END) net_unavailable_count`+base+where).bind(today.slice(0,7),today.slice(0,4),...values).first();
 const subs=await env.DB.prepare(`SELECT COUNT(CASE WHEN subscription_status='ACTIVE' THEN 1 END) active_subscriptions,COUNT(CASE WHEN subscription_status='CANCELED' THEN 1 END) canceled_subscriptions,COALESCE(SUM(CASE WHEN subscription_status='ACTIVE' THEN amount_cents ELSE 0 END),0) estimated_mrr_cents FROM platform_contributions WHERE frequency='MONTHLY'`).first();
 const evolution=await env.DB.prepare(`SELECT substr(p.paid_at,1,7) month,SUM(${retained}) amount_cents`+base+where+(where?' AND ':' WHERE ')+`${received} GROUP BY substr(p.paid_at,1,7) ORDER BY month`).bind(...values).all();
 const page=Number(params.get('page')||0);if(!Number.isInteger(page)||page<0||page>100000)throw new FinanceError('Página inválida.',400);
 const rows=await env.DB.prepare(`SELECT c.id contribution_id,c.pessoa_id,c.frequency,c.billing_type,c.subscription_status,c.created_at,p.provider_payment_id,p.amount_cents,p.status,p.provider_status,p.paid_at,p.due_date,p.net_cents,p.refunded_cents`+base+where+' ORDER BY COALESCE(p.paid_at,p.due_date,c.created_at) DESC,c.id,p.provider_payment_id LIMIT 101 OFFSET ?').bind(...values,page*100).all();
 return {sandbox:true,totals:{...totals,...subs,average_cents:totals.received_count?Math.round(totals.received_cents/totals.received_count):0},evolution:evolution.results,transactions:rows.results.slice(0,100),has_more:rows.results.length>100,page,subscription_scope:'Assinaturas e receita recorrente estimada representam a posição atual global; os demais indicadores respeitam os filtros.',date_scope:'Período pela data de pagamento; para não pagos, vencimento ou criação. Taxas e líquido indisponíveis após estorno parcial ficam fora das somas conhecidas.'};
}
