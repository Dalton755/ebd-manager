import {useCallback,useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {HeartHandshake,ShieldCheck} from 'lucide-react';
import {useAuth} from '@/modules/auth/hooks/useAuth';
import {FinanceApiError,financeApi,money,statusLabel,control,button,card,type Config,type History,type Payment} from '../api';
type Charge={status:string;invoice_url?:string;boleto_url?:string;pix?:{encodedImage:string;payload:string;expirationDate:string};boleto?:{identificationField:string}};
export function ApoiarProjetoPage(){
 const {user}=useAuth();
 const [config,setConfig]=useState<Config|null>(null),[history,setHistory]=useState<History>({contributions:[],payments:[]});
 const [amount,setAmount]=useState('20'),[frequency,setFrequency]=useState('ONCE'),[billing,setBilling]=useState('PIX');
 const [name,setName]=useState(user?.user_metadata?.full_name||''),[document,setDocument]=useState('');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [selected,setSelected]=useState<Payment|null>(null),[charge,setCharge]=useState<Charge|null>(null);
 const [cancelId,setCancelId]=useState<string|null>(null);
 const attempt=useRef<{key:string;payload:string}|null>(null);
 const load=useCallback(async()=>{const [c,h]=await Promise.all([financeApi<Config>('/config'),financeApi<History>('')]);setConfig(c);setHistory(h);},[]);
 useEffect(()=>{let active=true;load().catch(e=>{if(active)setError(e.message);}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};},[load]);
 useEffect(()=>{const timer=setInterval(()=>{if(!window.document.hidden)financeApi<History>('').then(setHistory).catch(()=>{});},15000);return()=>clearInterval(timer);},[]);
 async function act(fn:()=>Promise<void>){if(busy)return;setBusy(true);setError('');setMessage('');try{await fn();}catch(e){setError(e instanceof Error?e.message:'Não foi possível concluir.');}finally{setBusy(false);}}
 async function show(p:Payment){setSelected(p);setCharge(null);setCharge(await financeApi<Charge>('/'+p.contribution_id+'/payment?id='+encodeURIComponent(p.provider_payment_id)));}
 async function contribute(){
  const cents=Math.round(Number(amount.replace(',','.'))*100);
  const payload=JSON.stringify({amount_cents:cents,frequency,billing_type:billing,name,document});
  // Keep one key for retries, including after page reload. No document is persisted.
  const signature=JSON.stringify({amount_cents:cents,frequency,billing_type:billing});
  const storageKey='ebd-contribution-attempt:'+user?.id;
  if(!attempt.current){try{attempt.current=JSON.parse(sessionStorage.getItem(storageKey)||'null');}catch{}}
  if(attempt.current&&attempt.current.payload!==signature)throw new Error('Existe uma tentativa anterior. Consulte o histórico antes de alterar a contribuição.');
  if(!attempt.current){attempt.current={key:crypto.randomUUID(),payload:signature};sessionStorage.setItem(storageKey,JSON.stringify(attempt.current));}
  let result:{id:string;pending?:boolean};
  try{result=await financeApi<{id:string;pending?:boolean}>('',{method:'POST',headers:{'Idempotency-Key':attempt.current.key},body:payload});}
  catch(e){if(e instanceof FinanceApiError && [400,422].includes(e.status)){attempt.current=null;sessionStorage.removeItem(storageKey);}throw e;}
  const h=await financeApi<History>('');setHistory(h);
  if(result.pending){setMessage('Tentativa em reconciliação. Atualize o histórico; não gere outra cobrança.');return;}
  attempt.current=null;sessionStorage.removeItem(storageKey);setDocument('');
  setMessage('Contribuição de teste registrada. Nenhum pagamento real deve ser feito.');
  const payment=h.payments.find(p=>p.contribution_id===result.id);if(payment)await show(payment);
 }
 async function copy(text:string){try{await navigator.clipboard.writeText(text);setMessage('Código copiado.');}catch{setMessage('Selecione o código abaixo para copiar.');}}
 return <main className="mx-auto max-w-4xl space-y-5 pb-8">
  <section className="rounded-3xl border border-amber-100 bg-gradient-to-br from-amber-50 via-white to-blue-50 p-5 sm:p-8">
   <HeartHandshake className="mb-4 text-amber-700" size={32}/><h1 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">Ajude este projeto a continuar transformando vidas</h1>
   <div className="mt-4 space-y-3 text-sm leading-7 text-slate-700">
    <p>O EBD Manager foi desenvolvido para ajudar igrejas, professores, superintendentes e alunos a organizarem suas Escolas Bíblicas Dominicais.</p>
    <p>Todos os recursos são disponibilizados gratuitamente. Entretanto, manter essa estrutura funcionando envolve custos com servidores, armazenamento, tecnologia, desenvolvimento e manutenção.</p>
    <p>Se este aplicativo tem contribuído com sua igreja e seu crescimento espiritual, considere apoiar voluntariamente este projeto.</p>
    <p>Sua contribuição nos ajuda a continuar desenvolvendo novas funcionalidades e disponibilizando ferramentas gratuitas para mais igrejas.</p>
    <p className="font-semibold text-emerald-800"><ShieldCheck className="mr-2 inline" size={18}/>Nenhuma contribuição é obrigatória. Todos os recursos continuarão disponíveis gratuitamente.</p>
   </div>
  </section>
  <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">Ambiente de testes Asaas Sandbox. Não pague com dinheiro real.</p>
  {config?.owner&&<Link className="inline-block font-semibold text-blue-700 underline" to="/administracao/contribuicoes">Abrir financeiro da plataforma</Link>}
  {error&&<p role="alert" className="rounded-xl bg-red-50 p-4 text-red-800">{error}</p>}
  {message&&<p role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-900">{message}</p>}
  {loading?<p role="status">Carregando contribuições…</p>:<>
   {!config?.available&&<p className={card}>Contribuições temporariamente indisponíveis. Você pode continuar usando o aplicativo normalmente.</p>}
   <form className={card+' space-y-4'} onSubmit={e=>{e.preventDefault();void act(contribute);}}>
    <h2 className="text-lg font-bold">Contribuir voluntariamente</h2>
    <fieldset disabled={busy||!config?.available} className="space-y-4 disabled:opacity-60">
     <legend className="sr-only">Dados da contribuição</legend>
     <div className="flex flex-wrap gap-2">{[5,10,20,50,100].map(v=><button type="button" key={v} aria-pressed={amount===String(v)} onClick={()=>setAmount(String(v))} className={'min-h-11 rounded-xl border px-4 '+(amount===String(v)?'border-blue-700 bg-blue-50 font-bold text-blue-800':'border-slate-300')}>{money(v*100)}</button>)}</div>
     <label className="block text-sm font-medium">Valor (R$)<input className={control+' mt-1'} type="number" inputMode="decimal" min="5" max="50000" step="0.01" required value={amount} onChange={e=>setAmount(e.target.value)}/></label>
     <div className="grid gap-4 sm:grid-cols-2">
      <label className="text-sm font-medium">Frequência<select className={control+' mt-1'} value={frequency} onChange={e=>setFrequency(e.target.value)}><option value="ONCE">Contribuição única</option><option value="MONTHLY">Contribuição mensal</option></select></label>
      <label className="text-sm font-medium">Forma de pagamento<select className={control+' mt-1'} value={billing} onChange={e=>setBilling(e.target.value)}><option value="PIX">Pix</option><option value="BOLETO">Boleto bancário</option></select></label>
     </div>
     {frequency==='MONTHLY'&&<p className="rounded-xl bg-blue-50 p-3 text-sm text-blue-900">Uma nova cobrança será gerada a cada mês. Você precisa pagar cada Pix ou boleto manualmente: não haverá débito automático. É possível cancelar a recorrência pelo histórico.</p>}
     <label className="block text-sm font-medium">Nome completo do contribuinte<input className={control+' mt-1'} required minLength={3} maxLength={150} autoComplete="name" value={name} onChange={e=>setName(e.target.value)}/></label>
     <label className="block text-sm font-medium">CPF ou CNPJ<input className={control+' mt-1'} required inputMode="numeric" maxLength={18} autoComplete="off" value={document} onChange={e=>setDocument(e.target.value)}/></label>
     <p className="text-xs leading-5 text-slate-600">Nome e documento são enviados ao Asaas para identificar o pagador. O documento não é salvo no banco do EBD Manager. Valor mínimo: R$ 5,00.</p>
     <button className={button+' w-full'} type="submit">{busy?'Processando…':'Contribuir — gerar cobrança de teste'}</button>
    </fieldset>
   </form>
   {selected&&<section className={card+' space-y-3'} aria-label="Dados do pagamento">
    <div className="flex items-center justify-between gap-3"><h2 className="font-bold">Pagamento de teste · {money(selected.amount_cents)}</h2><button className="min-h-11 px-3" onClick={()=>{setSelected(null);setCharge(null);}}>Fechar</button></div>
    {!charge?<p>Carregando pagamento…</p>:<>
     <p>{charge.status==='CONFIRMED'?'Pagamento confirmado, aguardando liberação pelo Asaas.':statusLabel(charge.status)}</p>
     {charge.pix&&<><img className="mx-auto h-auto w-56 max-w-full" src={'data:image/png;base64,'+charge.pix.encodedImage} alt="QR Code Pix da contribuição de teste"/><label className="block text-sm">Pix copia e cola<textarea readOnly className={control+' mt-1 break-all'} value={charge.pix.payload}/></label><button className={button} onClick={()=>void copy(charge.pix!.payload)}>Copiar código Pix</button><p className="text-xs text-slate-600">Validade informada pelo Asaas: {charge.pix.expirationDate}</p></>}
     {charge.boleto&&<><label className="block text-sm">Linha digitável<textarea className={control} readOnly value={charge.boleto.identificationField}/></label><button className={button} onClick={()=>void copy(charge.boleto!.identificationField)}>Copiar linha digitável</button></>}
     <div className="flex flex-wrap gap-4">{charge.invoice_url&&<a className="py-2 font-semibold text-blue-700 underline" href={charge.invoice_url} target="_blank" rel="noopener noreferrer">Abrir fatura Sandbox</a>}{charge.boleto_url&&<a className="py-2 font-semibold text-blue-700 underline" href={charge.boleto_url} target="_blank" rel="noopener noreferrer">Abrir boleto</a>}</div>
    </>}
   </section>}
   <section className={card+' space-y-4'}><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-bold">Minhas contribuições</h2><button disabled={busy} className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>void act(load)}>Atualizar histórico</button></div>
    {!history.contributions.length&&<p className="text-sm text-slate-600">Você ainda não registrou contribuições.</p>}
    {history.contributions.map(c=><article key={c.id} className="space-y-3 rounded-xl border border-slate-200 p-4">
     <div className="flex flex-wrap justify-between gap-2"><strong>{money(c.amount_cents)} · {c.frequency==='MONTHLY'?'Mensal':'Única'}</strong><span className="text-sm">{c.billing_type} · {new Date(c.created_at).toLocaleDateString('pt-BR')}</span></div>
     {c.frequency==='MONTHLY'&&<p className="text-sm">Recorrência: {statusLabel(c.subscription_status||c.creation_state)}</p>}
     {c.creation_state!=='READY'&&<p className="text-sm text-amber-800">{statusLabel(c.creation_state)}. Consulte o Asaas pelo botão abaixo antes de tentar gerar outra cobrança.</p>}
     {history.payments.filter(p=>p.contribution_id===c.id).map(p=><div key={p.provider_payment_id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><span>{money(p.amount_cents)} · {p.provider_status==='CONFIRMED'?'Confirmado; aguardando liberação':statusLabel(p.status)}<small className="block text-slate-500">Vencimento: {p.due_date||'—'}</small></span><button disabled={busy} className="min-h-11 rounded-xl bg-slate-100 px-3" onClick={()=>void act(()=>show(p))}>Ver pagamento</button></div>)}
     <div className="flex flex-wrap gap-2"><button disabled={busy} className="min-h-11 rounded-xl border px-3 text-sm" onClick={()=>void act(async()=>{setHistory(await financeApi<History>('/'+c.id+'/refresh',{method:'POST'}));setMessage('Consulta ao Asaas concluída.');})}>Consultar no Asaas</button>
     {c.frequency==='MONTHLY'&&c.subscription_status==='ACTIVE'&&<button disabled={busy} className="min-h-11 rounded-xl border border-red-200 px-3 text-sm text-red-700" onClick={()=>setCancelId(c.id)}>Cancelar recorrência</button>}</div>
     {cancelId===c.id&&<div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm"><p>Encerrar cobranças futuras? O Asaas também cancela cobranças pendentes e vencidas desta recorrência. Pagamentos realizados permanecem no histórico.</p><div className="mt-3 flex gap-3"><button disabled={busy} className={button} onClick={()=>void act(async()=>{await financeApi('/'+c.id+'/cancel',{method:'POST'});setCancelId(null);await load();setMessage('Recorrência cancelada. Seu acesso ao app permanece gratuito.');})}>Confirmar cancelamento</button><button className="min-h-11 px-2" onClick={()=>setCancelId(null)}>Voltar</button></div></div>}
    </article>)}
   </section>
  </>}
 </main>;
}
