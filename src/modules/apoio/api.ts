export type Contribution={id:string;amount_cents:number;frequency:'ONCE'|'MONTHLY';billing_type:'PIX'|'BOLETO';status:string;creation_state:string;subscription_status:string|null;created_at:string};
export type Payment={provider_payment_id:string;contribution_id:string;amount_cents:number;status:string;provider_status:string;paid_at:string|null;due_date:string|null;invoice_url:string|null;boleto_url:string|null};
export type History={contributions:Contribution[];payments:Payment[]};
export type Config={sandbox:boolean;available:boolean;owner:boolean;min_cents:number;max_cents:number};
export class FinanceApiError extends Error { status:number; constructor(message:string,status:number){super(message);this.status=status;} }
export async function financeApi<T>(path:string,options:RequestInit={}):Promise<T>{
 const response=await fetch('/api/contributions'+path,{...options,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json',...options.headers}});
 const data=await response.json().catch(()=>({error:'Resposta indisponível. Consulte o histórico antes de tentar novamente.'}));
 if(!response.ok)throw new FinanceApiError(data.error||'Não foi possível concluir a operação.',response.status);return data;
}
export const money=(cents:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(cents/100);
export const statusLabel=(status:string)=>({PENDING:'Aguardando pagamento',CONFIRMED:'Recebido',OVERDUE:'Vencido',CANCELED:'Cancelado',REFUNDED:'Estornado',FAILED:'Não gerado',RECEIVED:'Recebido',NEW:'Aguardando geração',ATTEMPTED:'Em confirmação',ACTIVE:'Ativa',INACTIVE:'Suspensa'})[status]||status;
export const control='min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-slate-900';
export const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 font-semibold text-white disabled:opacity-50';
export const card='rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6';
