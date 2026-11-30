import {
    useEffect,
    useState,
} from "react";

import {
    useNavigate,
} from "react-router-dom";

import { toast } from "sonner";

import { CheckinCard } from "../components/CheckinCard";
import { useAuth } from "@/modules/auth/hooks/useAuth";
import { StudentCheckinService } from "../services/StudentCheckinService";


type AulaHoje = {
    id: string;
    numero: number;
    titulo: string;
    data: string;
    hora_inicio: string | null;
    hora_fim: string | null;
    link_drive: string | null;

    professor:
        | {
            id: string;
            nome: string;
        }
        | {
            id: string;
            nome: string;
        }[]
        | null;

    trimestre:
        | {
            numero: number;
            ano: number;
            tema: string;
            ativo: boolean;
            igreja_id: string;
        }
        | {
            numero: number;
            ano: number;
            tema: string;
            ativo: boolean;
            igreja_id: string;
        }[]
        | null;
};


function horarioParaMinutos(
    horario: string
) {

    const [
        hora,
        minuto,
    ] =
        horario
            .slice(0, 5)
            .split(":")
            .map(Number);


    return hora * 60 + minuto;
}


function formatarMinutosHorario(
    minutos: number
) {

    const normalizado =
        ((minutos % 1440) + 1440) % 1440;


    const hora =
        Math.floor(
            normalizado / 60
        );


    const minuto =
        normalizado % 60;


    return `${String(hora).padStart(2, "0")}:${String(minuto).padStart(2, "0")}`;
}


function primeiroRelacionamento<T>(
    valor: T | T[] | null | undefined
): T | null {

    if (!valor) {
        return null;
    }


    return Array.isArray(valor)
        ? valor[0] ?? null
        : valor;
}


export function StudentCheckinPage() {

    const navigate =
        useNavigate();
    const { pessoa } = useAuth();


    const [
        loading,
        setLoading,
    ] =
        useState(false);


    const [
        checkedIn,
        setCheckedIn,
    ] =
        useState(false);


    const [
        checkinDisponivel,
        setCheckinDisponivel,
    ] =
        useState(false);


    const [
        mensagemCheckin,
        setMensagemCheckin,
    ] =
        useState(
            "Verificando disponibilidade..."
        );


    const [
        horarioCheckin,
        setHorarioCheckin,
    ] =
        useState("");


    const [
        aulaHoje,
        setAulaHoje,
    ] =
        useState<AulaHoje | null>(
            null
        );


    const [
        classeNome,
        setClasseNome,
    ] =
        useState<string | null>(
            null
        );


    useEffect(() => {
        let ativo = true;
        async function verificarDisponibilidade() {
            if (!pessoa?.id || !pessoa.igreja_id || !pessoa.classe_id || pessoa.perfil !== "ALUNO") {
                setCheckinDisponivel(false);
                setMensagemCheckin("Você precisa estar vinculado a uma classe como aluno.");
                return;
            }
            try {
                const situacao = await StudentCheckinService.buscarSituacaoAulaHoje(pessoa.id, pessoa.igreja_id, pessoa.classe_id);
                if (!ativo) return;
                setClasseNome(situacao.classeNome);
                setAulaHoje(situacao.aula);
                setCheckedIn(situacao.presencaRegistrada);
                setCheckinDisponivel(situacao.checkinDisponivel);
                setMensagemCheckin(situacao.mensagem);
                const aula = situacao.aula;
                if (aula?.hora_inicio && aula.hora_fim) {
                    const abertura = Math.max(0, horarioParaMinutos(aula.hora_inicio) - 30);
                    const fechamento = Math.min(1439, horarioParaMinutos(aula.hora_fim) + 30);
                    setHorarioCheckin("Disponível das " + formatarMinutosHorario(abertura) + " às " + formatarMinutosHorario(fechamento));
                } else setHorarioCheckin("");
                if (situacao.presencaRegistrada && aula) navigate("/minhas-aulas?aula=" + aula.id + "&material=1", { replace: true });
            } catch (error) {
                if (!ativo) return;
                setCheckinDisponivel(false);
                setMensagemCheckin(error instanceof Error ? error.message : "Não foi possível verificar o check-in.");
            }
        }
        void verificarDisponibilidade();
        const intervalo = window.setInterval(verificarDisponibilidade, 30000);
        return () => { ativo = false; window.clearInterval(intervalo); };
    }, [navigate, pessoa?.id, pessoa?.igreja_id, pessoa?.classe_id, pessoa?.perfil]);

    async function handleCheckin() {
        const pid = pessoa?.id, church = pessoa?.igreja_id, classe = pessoa?.classe_id, aulaId = aulaHoje?.id;
        if (loading || !checkinDisponivel || !pid || !church || !classe || !aulaId || pessoa?.perfil !== "ALUNO") return;
        if (!navigator.geolocation) { toast.error("Seu dispositivo não suporta localização."); return; }
        try {
            setLoading(true);
            const position = await new Promise<GeolocationPosition>((resolve, reject) =>
                navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
            );
            const { latitude, longitude, accuracy } = position.coords;
            const registro = await StudentCheckinService.realizarCheckin(pid, church, classe, latitude, longitude, accuracy, aulaId);
            setCheckedIn(true);
            setCheckinDisponivel(false);
            toast.success(registro.localizacao_status === "FORA" ? "Check-in enviado fora do raio. Aguarde a validação." : registro.status_validacao === "VALIDADO" ? "Presença registrada!" : "Check-in enviado para validação.");
            navigate("/minhas-aulas?aula=" + aulaId + "&material=1", { replace: true });
        } catch (error) {
            const code = (error as { code?: number })?.code;
            toast.error(code === 1 ? "Permissão de localização negada." : code === 2 ? "Localização indisponível." : code === 3 ? "Tempo limite para obter sua localização." : error instanceof Error ? error.message : "Não foi possível realizar o check-in.");
        } finally {
            setLoading(false);
        }
    }

    const professor =
        primeiroRelacionamento(
            aulaHoje?.professor
        );


    const trimestre =
        primeiroRelacionamento(
            aulaHoje?.trimestre
        );


    return (
        <div className="min-h-full bg-transparent px-0 py-2 sm:px-2 sm:py-6">

            <div className="mx-auto w-full max-w-2xl">

                <div className="mb-4 text-center sm:mb-6">

                    <h1 className="text-2xl font-black tracking-tight text-blue-600 sm:text-3xl">
                        EBD Manager
                    </h1>


                    <p className="mt-1 text-sm text-slate-500">
                        Sua localização será usada para verificar a distância da igreja e ficará disponível à equipe autorizada para validar sua presença.
                    </p>

                </div>


                <CheckinCard
                    checkedIn={checkedIn}
                    loading={loading}
                    onCheckin={handleCheckin}
                    checkinDisponivel={checkinDisponivel}
                    mensagemCheckin={mensagemCheckin}
                    horarioCheckin={horarioCheckin}
                    classeNome={classeNome}
                    aula={
                        aulaHoje
                            ? {
                                numero:
                                    aulaHoje.numero,

                                titulo:
                                    aulaHoje.titulo,

                                data:
                                    aulaHoje.data,

                                hora_inicio:
                                    aulaHoje.hora_inicio,

                                hora_fim:
                                    aulaHoje.hora_fim,

                                tema:
                                    trimestre?.tema ??
                                    null,

                                professorNome:
                                    professor?.nome ??
                                    null,
                            }
                            : null
                    }
                />

            </div>

        </div>
    );
}
