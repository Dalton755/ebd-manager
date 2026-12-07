import { AttendanceRepository as D1AttendanceRepository } from "@/modules/attendance/repositories/AttendanceRepository";
import type { AttendanceRecord } from "../types/AttendanceRecord";
export class AttendanceRepository {
 static async listar(): Promise<AttendanceRecord[]> {
  const rows=await D1AttendanceRepository.listarTodas();
  return rows.map(r=>({id:r.id,pessoa_id:r.pessoa_id,nome:r.pessoas?.nome??"Aluno não encontrado",data:r.data,hora_checkin:r.hora_checkin,latitude:r.latitude,longitude:r.longitude,precisao:r.precisao,distancia_metros:r.distancia_metros,localizacao_status:r.localizacao_status}));
 }
}
