import type { Aula } from "../types/Aula";
import type { Trimestre } from "../types/Trimestre";
import type {
    TrimestreComClasses,
} from "../types/TrimestreClasse";

import { LessonRepository } from "../repositories/LessonRepository";
import { ClassRepository } from "../../classes/repositories/ClassRepository";


export type AulaComStatus = Aula & {
    statusProfessor: "DEFINIDO" | "PENDENTE";
};

function validarHorarioAula(
    horaInicio: string | null | undefined,
    horaFim: string | null | undefined,
    obrigatorio = false
) {

    const inicio =
        horaInicio?.slice(0, 5) ?? "";

    const fim =
        horaFim?.slice(0, 5) ?? "";

    if (
        obrigatorio &&
        (!inicio || !fim)
    ) {
        throw new Error(
            "Informe a hora de início e a hora de término da aula."
        );
    }

    if (
        (inicio && !fim) ||
        (!inicio && fim)
    ) {
        throw new Error(
            "Informe a hora de início e a hora de término da aula."
        );
    }

    if (
        inicio &&
        fim &&
        fim <= inicio
    ) {
        throw new Error(
            "A hora de término deve ser posterior à hora de início."
        );
    }
}

export const LessonService = {

    async listarTrimestres(
        igrejaId: string
    ): Promise<Trimestre[]> {
        return LessonRepository.listarTrimestres(igrejaId);
    },

    async listarTrimestresComClasses(
        igrejaId: string
    ): Promise<TrimestreComClasses[]> {

        const [
            trimestres,
            classes,
            vinculos,
            aulas,
        ] =
            await Promise.all([
                LessonRepository
                    .listarTrimestres(
                        igrejaId
                    ),

                ClassRepository
                    .listar(
                        igrejaId
                    ),

                LessonRepository
                    .listarTrimestresClasses(
                        igrejaId
                    ),

                LessonRepository
                    .listarResumoAulasPorIgreja(
                        igrejaId
                    ),
            ]);


        const classesAtivas =
            classes.filter(
                (classe) =>
                    classe.ativa !== false &&
                    Boolean(
                        classe.id
                    )
            );


        return trimestres.map(
            (trimestre) => ({

                id:
                    trimestre.id,

                numero:
                    trimestre.numero,

                ano:
                    trimestre.ano,

                ativo:
                    trimestre.ativo,


                classes:
                    classesAtivas.map(
                        (classe) => {

                            const classeId =
                                classe.id as string;


                            const vinculo =
                                vinculos.find(
                                    (item) =>
                                        item.trimestre_id ===
                                        trimestre.id &&
                                        item.classe_id ===
                                        classeId
                                );


                            const totalAulas =
                                aulas.filter(
                                    (aula) =>
                                        aula.trimestre_id ===
                                        trimestre.id &&
                                        aula.classe_id ===
                                        classeId
                                ).length;


                            return {

                                vinculo_id:
                                    vinculo?.id ??
                                    null,

                                classe_id:
                                    classeId,

                                classe_nome:
                                    classe.nome,

                                classe_cor:
                                    classe.cor ??
                                    null,

                                tema:
                                    vinculo?.tema ??
                                    null,

                                total_aulas:
                                    totalAulas,
                            };
                        }
                    ),
            })
        );
    },

    async salvarTemaClasseTrimestre(
        igrejaId: string,
        trimestreId: string,
        classeId: string,
        tema: string
    ) {

        const temaNormalizado =
            tema.trim();


        if (!temaNormalizado) {
            throw new Error(
                "Informe o tema da classe."
            );
        }


        /*
         * Confirma que o trimestre pertence
         * à igreja logada.
         */
        const trimestres =
            await LessonRepository
                .listarTrimestres(
                    igrejaId
                );


        const trimestreValido =
            trimestres.some(
                (trimestre) =>
                    trimestre.id ===
                    trimestreId
            );


        if (!trimestreValido) {
            throw new Error(
                "Trimestre não encontrado."
            );
        }


        /*
         * Confirma que a classe pertence
         * à mesma igreja.
         */
        const classes =
            await ClassRepository.listar(
                igrejaId
            );


        const classeValida =
            classes.some(
                (classe) =>
                    classe.id ===
                    classeId
            );


        if (!classeValida) {
            throw new Error(
                "Classe não encontrada."
            );
        }


        return LessonRepository
            .salvarTemaClasseTrimestre(
                trimestreId,
                classeId,
                temaNormalizado
            );
    },

    async listarAulasDaClasseNoTrimestre(
        trimestreId: string,
        classeId: string
    ): Promise<AulaComStatus[]> {

        const aulas =
            await LessonRepository
                .listarAulasPorTrimestreEClasse(
                    trimestreId,
                    classeId
                );


        return aulas.map(
            (aula) => ({
                ...aula,

                statusProfessor:
                    aula.professor_id
                        ? "DEFINIDO"
                        : "PENDENTE",
            })
        );
    },

    async buscarTrimestreAtivo(
        igrejaId: string
    ): Promise<Trimestre | null> {
        return LessonRepository.buscarTrimestreAtivo(igrejaId);
    },

    async criarTrimestre(
        igrejaId: string,
        numero: number,
        ano: number,
        tema: string,
        maxTrimestres: number
    ): Promise<Trimestre> {

        const trimestres =
            await LessonRepository.listarTrimestres(igrejaId);

        const jaExiste = trimestres.some(
            (trimestre) =>
                trimestre.numero === numero &&
                trimestre.ano === ano
        );

        if (jaExiste) {
            throw new Error(
                "Este trimestre já está cadastrado."
            );
        }

        // -1 = ilimitado
        if (
            maxTrimestres !== -1 &&
            trimestres.length >= maxTrimestres
        ) {
            throw new Error(
                `Seu plano permite no máximo  ${maxTrimestres} trimestre${maxTrimestres === 1 ? "" : "s"} cadastrados.`
            );
        }

        return LessonRepository.criarTrimestre(
            igrejaId,
            {
                numero,
                ano,
                tema,
                ativo: false,
            }
        );
    },

    async ativarTrimestre(igrejaId: string, trimestreId: string): Promise<void> {
        // D1 Worker switches the active quarter in one atomic batch.
        await LessonRepository.atualizarTrimestre(igrejaId,trimestreId,{ativo:true});
    },
    async atualizarTrimestre(
        igrejaId: string,
        trimestreId: string,
        dados: Partial<
            Pick<
                Trimestre,
                "numero" | "ano" | "tema" | "ativo"
            >
        >
    ): Promise<Trimestre> {

        if (dados.numero !== undefined) {
            if (
                !Number.isInteger(dados.numero) ||
                dados.numero < 1 ||
                dados.numero > 4
            ) {
                throw new Error(
                    "O número do trimestre deve estar entre 1 e 4."
                );
            }
        }

        if (
            dados.ano !== undefined &&
            (!Number.isInteger(dados.ano) ||
                dados.ano < 2000)
        ) {
            throw new Error(
                "Informe um ano válido."
            );
        }

        if (
            dados.tema !== undefined &&
            !dados.tema.trim()
        ) {
            throw new Error(
                "Informe o tema do trimestre."
            );
        }

        return LessonRepository.atualizarTrimestre(
            igrejaId,
            trimestreId,
            dados
        );
    },

    async listarAulasDoTrimestre(
        trimestreId: string
    ): Promise<AulaComStatus[]> {

        const aulas =
            await LessonRepository
                .listarAulasPorTrimestre(trimestreId);

        return aulas.map((aula) => ({
            ...aula,
            statusProfessor: aula.professor_id
                ? "DEFINIDO"
                : "PENDENTE",
        }));
    },


    async criarAula(
        aula: Omit<
            Aula,
            "id" | "created_at" | "updated_at"
        >,
        _igrejaId: string
    ): Promise<Aula> {

        if (!aula.classe_id) {
            throw new Error(
                "Selecione a classe da aula."
            );
        }

        if (!aula.numero || aula.numero < 1) {
            throw new Error(
                "Informe um número de aula válido."
            );
        }

        if (!aula.titulo.trim()) {
            throw new Error(
                "Informe o título da aula."
            );
        }

        if (!aula.data) {
            throw new Error(
                "Informe a data da aula."
            );
        }

        validarHorarioAula(
            aula.hora_inicio,
            aula.hora_fim,
            true
        );

        return LessonRepository.criarAula(aula);
    },

    async buscarProximaAula(
        igrejaId: string
    ): Promise<{
        trimestre: Trimestre;
        aula: AulaComStatus | null;
    } | null> {

        const trimestre =
            await LessonRepository.buscarTrimestreAtivo(
                igrejaId
            );

        if (!trimestre) {
            return null;
        }

        const aulas =
            await this.listarAulasDoTrimestre(
                trimestre.id
            );

        const hoje = new Date();
        hoje.setHours(0, 0, 0, 0);

        const proximaAula =
            aulas.find((aula) => {

                const dataAula =
                    new Date(
                        `${aula.data}T00:00:00`
                    );

                return dataAula >= hoje;

            }) ?? null;

        return {
            trimestre,
            aula: proximaAula,
        };
    },

    async definirProfessor(aulaId:string,professorId:string|null):Promise<Aula>{
        return LessonRepository.atualizarAula(aulaId,{professor_id:professorId});
    },

    async atualizarAula(
        aulaId: string,
        dados: Partial<
            Omit<
                Aula,
                "id" | "created_at" | "updated_at"
            >
        >
    ): Promise<Aula> {

        if (
            "hora_inicio" in dados ||
            "hora_fim" in dados
        ) {
            validarHorarioAula(
                dados.hora_inicio,
                dados.hora_fim,
                true
            );
        }


        return LessonRepository.atualizarAula(aulaId,dados);
    },

    async cancelarAula(aulaId:string,pessoaId:string,motivo?:string|null):Promise<Aula>{
        return LessonRepository.cancelarAula(aulaId,pessoaId,motivo);
    },
};
