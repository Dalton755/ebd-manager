import {NotificationRepository} from "../repositories/NotificationRepository";
export const NotificationService={
 buscarInbox:()=>NotificationRepository.buscarInbox(),
 listarPorPessoa:(id:string)=>NotificationRepository.listarPorPessoa(id),
 contarNaoLidas:(id:string)=>NotificationRepository.contarNaoLidas(id),
 marcarComoLida:(id:string)=>NotificationRepository.marcarComoLida(id),
 marcarTodasComoLidas:()=>NotificationRepository.marcarTodasComoLidas(),
};
