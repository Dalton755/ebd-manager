import {NotificationRepository} from "../repositories/NotificationRepository";
export const NotificationService={
 buscarInbox:()=>NotificationRepository.buscarInbox(),
 buscar:(f:Parameters<typeof NotificationRepository.buscar>[0])=>NotificationRepository.buscar(f),
 destino:(item:Parameters<typeof NotificationRepository.destino>[0])=>NotificationRepository.destino(item),
 listarPorPessoa:(id:string)=>NotificationRepository.listarPorPessoa(id),
 contarNaoLidas:(id:string)=>NotificationRepository.contarNaoLidas(id),
 marcarComoLida:(id:string)=>NotificationRepository.marcarComoLida(id),
 marcarTodasComoLidas:()=>NotificationRepository.marcarTodasComoLidas(),
};
