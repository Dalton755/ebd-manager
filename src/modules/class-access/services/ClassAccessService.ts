export type ClassJoinResult = {
    pessoa: {
        id: string;
        nome: string;
        email: string;
        perfil: string;
        classe_id: string | null;
        igreja_id: string | null;
    };

    classe: {
        id: string;
        nome: string;
    };

    igreja: {
        id: string;
        nome: string;
    };
};


export class ClassAccessService {
 static async entrar(codigo:string):Promise<ClassJoinResult>{
  const response=await fetch("/api/class-access/join",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({codigo:codigo.replace(/\D/g,"")})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||"Não foi possível entrar na classe.");
  return data as ClassJoinResult;
 }
}
