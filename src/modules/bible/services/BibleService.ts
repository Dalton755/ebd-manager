import type { PassagemBiblica, VersiculoBiblia } from "@/modules/bible/types/Bible";
import type { ReferenciaBiblica } from "@/modules/lessons/utils/bibleReferenceParser";
const CHAVE_PREFERENCIA="ebd:traducao-biblica";
export type OpcaoTraducaoBiblia={codigo:string;abreviacao:string;nome:string;credito:string;fonte:string;local:boolean};
const editions=[
 ["ARC","Almeida Revista e Corrigida","Sociedade Bíblica do Brasil"],
 ["ACF","Almeida Corrigida Fiel","Sociedade Bíblica Trinitariana do Brasil"],
 ["ARA","Almeida Revista e Atualizada","Sociedade Bíblica do Brasil"],
 ["NVI","Nova Versão Internacional","Biblica"],
 ["AEC","Almeida Edição Contemporânea","Editora Vida"],
 ["NAA","Nova Almeida Atualizada","Sociedade Bíblica do Brasil"],
 ["ALM1911","Almeida 1911 (alternativa livre)","Midvash / Almeida 1911"]
];
export const VERSOES_BIBLICAS:OpcaoTraducaoBiblia[]=editions.map(([codigo,nome,fonte])=>({codigo,abreviacao:codigo,nome,credito:fonte,fonte,local:codigo!=="ALM1911"}));
const CODIGOS_LIVROS:
    Record<string, string> = {
        "Gênesis": "GN",
        "Êxodo": "EX",
        "Levítico": "LV",
        "Números": "NM",
        "Deuteronômio": "DT",
        "Josué": "JS",
        "Juízes": "JZ",
        "Rute": "RT",
        "1 Samuel": "1SM",
        "2 Samuel": "2SM",
        "1 Reis": "1RS",
        "2 Reis": "2RS",
        "1 Crônicas": "1CR",
        "2 Crônicas": "2CR",
        "Esdras": "ED",
        "Neemias": "NE",
        "Ester": "ET",
        "Jó": "JO",
        "Salmos": "SL",
        "Provérbios": "PV",
        "Eclesiastes": "EC",
        "Cantares": "CT",
        "Isaías": "IS",
        "Jeremias": "JR",
        "Lamentações": "LM",
        "Ezequiel": "EZ",
        "Daniel": "DN",
        "Oseias": "OS",
        "Joel": "JL",
        "Amós": "AM",
        "Obadias": "OB",
        "Jonas": "JN",
        "Miqueias": "MQ",
        "Naum": "NA",
        "Habacuque": "HC",
        "Sofonias": "SF",
        "Ageu": "AG",
        "Zacarias": "ZC",
        "Malaquias": "ML",
        "Mateus": "MT",
        "Marcos": "MC",
        "Lucas": "LC",
        "João": "JOA",
        "Atos": "AT",
        "Romanos": "RM",
        "1 Coríntios": "1CO",
        "2 Coríntios": "2CO",
        "Gálatas": "GL",
        "Efésios": "EF",
        "Filipenses": "FP",
        "Colossenses": "CL",
        "1 Tessalonicenses": "1TS",
        "2 Tessalonicenses": "2TS",
        "1 Timóteo": "1TM",
        "2 Timóteo": "2TM",
        "Tito": "TT",
        "Filemom": "FM",
        "Hebreus": "HB",
        "Tiago": "TG",
        "1 Pedro": "1PE",
        "2 Pedro": "2PE",
        "1 João": "1JO",
        "2 João": "2JO",
        "3 João": "3JO",
        "Judas": "JD",
        "Apocalipse": "AP",
    };



const bookCodes="GN EX LV NM DT JS JZ RT 1SM 2SM 1RS 2RS 1CR 2CR ED NE ET JO SL PV EC CT IS JR LM EZ DN OS JL AM OB JN MQ NA HC SF AG ZC ML MT MC LC JOA AT RM 1CO 2CO GL EF FP CL 1TS 2TS 1TM 2TM TT FM HB TG 1PE 2PE 1JO 2JO 3JO JD AP".split(" ");
const usfm="GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV".split(" ");
function formatar(r:ReferenciaBiblica){const a=r.versiculoInicial,b=r.versiculoFinal??a;return r.livro+" "+r.capitulo+(r.versiculosSelecionados?.length?":"+r.versiculosSelecionados.join(","):a===null?"":":"+a+(a===b?"":"-"+b));}
export class BibleService{
 static listarTraducoes(){return VERSOES_BIBLICAS;}
 static obterTraducaoPreferida(){const saved=typeof window==="undefined"?null:window.localStorage.getItem(CHAVE_PREFERENCIA);return VERSOES_BIBLICAS.some(v=>v.codigo===saved)?saved!:"ALM1911";}
 static salvarTraducaoPreferida(codigo:string){if(typeof window!=="undefined"&&VERSOES_BIBLICAS.some(v=>v.codigo===codigo))window.localStorage.setItem(CHAVE_PREFERENCIA,codigo);}
 static obterLinkExterno(r:ReferenciaBiblica,codigo:string):string|null{
  const book=CODIGOS_LIVROS[r.livro],index=bookCodes.indexOf(book);if(index<0)return null;
  const ids:Record<string,string>={ARC:"212",ARA:"1608",NVI:"129",NAA:"1840"};
  const a=r.versiculoInicial,b=r.versiculoFinal??a;
  const range=r.versiculosSelecionados?.length?r.versiculosSelecionados.join(","):a===null?"":a+(b!==a?"-"+b:"");
  if(ids[codigo])return "https://www.bible.com/pt/bible/"+ids[codigo]+"/"+usfm[index]+"."+r.capitulo+(range?"."+range:"");
  if(codigo==="ACF")return "https://www.bibliaonline.com.br/acf/busca?q="+encodeURIComponent(formatar(r));
  return null;
 }
 static async buscarPassagem(r:ReferenciaBiblica,codigo=BibleService.obterTraducaoPreferida()):Promise<PassagemBiblica>{
  const opcao=VERSOES_BIBLICAS.find(v=>v.codigo===codigo);
  const livroCodigo=CODIGOS_LIVROS[r.livro];if(!opcao||!livroCodigo)throw new Error("Tradução ou livro não suportado.");
  const selected=r.versiculosSelecionados?.length?new Set(r.versiculosSelecionados):null;
  const inicio=selected?Math.min(...selected):r.versiculoInicial??1;
  const fim=selected?Math.max(...selected):r.versiculoFinal??(r.versiculoInicial===null?200:inicio);
  const response=await fetch("/api/bible/passage",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({versao:codigo,livroCodigo,capitulo:r.capitulo,versiculoInicio:inicio,versiculoFim:fim})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"Não foi possível consultar a passagem.");
  if(data.versao!==codigo||!Array.isArray(data.versos)||!data.credito)throw new Error("A fonte não confirmou a tradução.");
  const versiculos:VersiculoBiblia[]=data.versos.filter((v:{numero:number})=>!selected||selected.has(v.numero)).map((v:{numero:number;texto:string},i:number)=>({id:i+1,traducao_id:codigo,livro_numero:bookCodes.indexOf(livroCodigo)+1,livro:r.livro,livro_abreviado:r.livroAbreviado,capitulo:r.capitulo,versiculo:v.numero,texto:v.texto}));
  if(!versiculos.length)throw new Error("Texto bíblico não encontrado.");
  return {referencia:formatar(r),traducao:{id:codigo,codigo,nome:opcao.nome,idioma:"pt-BR",provedor:data.provider==="LOCAL"?"LOCAL":"API_BIBLE",licenca:data.credito,fonte:opcao.fonte,atribuicao:data.credito,ativa:true},livro:r.livro,livroAbreviado:r.livroAbreviado,capitulo:r.capitulo,versiculoInicial:inicio,versiculoFinal:versiculos.at(-1)!.versiculo,versiculos,fumsToken:typeof data.fumsToken==="string"?data.fumsToken:undefined};
 }
}
