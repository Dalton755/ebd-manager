import {
    useEffect,
    useState,
} from "react";

import {
    useNavigate,
    useParams,
} from "react-router-dom";

import {
    ArrowLeft,
    Ban,
    BookOpen,
    CalendarDays,
    Clock3,
    ExternalLink,
    GraduationCap,
    Loader2,
    Pencil,
    Plus,
    UserRound,
    Upload,
    X,
} from "lucide-react";

import { toast } from "sonner";

import { LessonService } from "../services/LessonService";

import {
    LessonImageService,
} from "../services/LessonImageService";

import {
    LessonImage,
} from "../components/LessonImage";

import {
    LessonImageEditor,
} from "../components/LessonImageEditor";

import {
    PresentationService,
} from "../services/PresentationService";

import type {
    ApresentacaoAula,
} from "../types/ApresentacaoAula";

import { PeopleService } from "../../people/services/PeopleService";

import type { Pessoa } from "../../people/types/Pessoa";

import type {
    AulaComStatus,
} from "../services/LessonService";

import type {
    Aula,
} from "../types/Aula";

import type {
    ClasseNoTrimestre,
    TrimestreComClasses,
} from "../types/TrimestreClasse";

import { useAuth } from "@/modules/auth/hooks/useAuth";

import { temPermissao } from "@/shared/auth/permissions";

import { useFormDraft } from "@/shared/hooks/useFormDraft";

import {
    obterAulaEmFoco,
    obterEstadoAula,
    ordenarAulasPorRelevancia,
} from "../utils/lessonFocus";


function formatarData(
    data: string
) {

    if (!data) {
        return "-";
    }

    return new Intl.DateTimeFormat(
        "pt-BR"
    ).format(
        new Date(
            `${data}T00:00:00`
        )
    );
}


function formatarHora(
    hora: string | null
) {

    return hora
        ? hora.slice(
            0,
            5
        )
        : "-";
}


type ContextoPagina = {
    trimestre: TrimestreComClasses;
    classe: ClasseNoTrimestre;
};


const formularioVazio = {
    numero: "",
    titulo: "",
    data: "",
    horaInicio: "",
    horaFim: "",
    linkDrive: "",
};


export function ClassLessonsPage() {

    const {
        trimestreId,
        classeId,
    } =
        useParams();


    const navigate =
        useNavigate();


    const {
        pessoa,
    } =
        useAuth();


    const perfilUsuario =
        pessoa?.perfil ===
            "PENDENTE"
            ? undefined
            : pessoa?.perfil;


    const podeGerenciarAulas =
        temPermissao(
            perfilUsuario,
            "GERENCIAR_AULAS"
        );

    const podeEditarApresentacao =
        temPermissao(
            perfilUsuario,
            "EDITAR_APRESENTACAO"
        );


    const [
        contexto,
        setContexto,
    ] =
        useState<ContextoPagina | null>(
            null
        );


    const [
        aulas,
        setAulas,
    ] =
        useState<AulaComStatus[]>(
            []
        );

    const [
        apresentacoes,
        setApresentacoes,
    ] =
        useState<
            Record<
                string,
                ApresentacaoAula | null
            >
        >({});


    const [
        aulaEnviandoPdf,
        setAulaEnviandoPdf,
    ] =
        useState<string | null>(
            null
        );


    const [
        loading,
        setLoading,
    ] =
        useState(
            true
        );


    const [
        modalNovaAula,
        setModalNovaAula,
    ] =
        useState(
            false
        );


    const [
        aulaSelecionada,
        setAulaSelecionada,
    ] =
        useState<AulaComStatus | null>(
            null
        );


    const [
        aulaParaEditar,
        setAulaParaEditar,
    ] =
        useState<AulaComStatus | null>(
            null
        );


    const [
        formularioEdicao,
        setFormularioEdicao,
    ] =
        useState(
            formularioVazio
        );


    const [
        saving,
        setSaving,
    ] =
        useState(
            false
        );

    const [
        imagemArquivo,
        setImagemArquivo,
    ] =
        useState<File | null>(
            null
        );

    const [
        imagemRemovida,
        setImagemRemovida,
    ] =
        useState(
            false
        );

    const [
        imagemPosicaoX,
        setImagemPosicaoX,
    ] =
        useState(
            50
        );

    const [
        imagemPosicaoY,
        setImagemPosicaoY,
    ] =
        useState(
            50
        );

    const [
        imagemZoom,
        setImagemZoom,
    ] =
        useState(
            1
        );


    const [
        professores,
        setProfessores,
    ] =
        useState<Pessoa[]>(
            []
        );


    const [
        modalProfessor,
        setModalProfessor,
    ] =
        useState(
            false
        );


    const [
        carregandoProfessores,
        setCarregandoProfessores,
    ] =
        useState(
            false
        );


    const [
        salvandoProfessor,
        setSalvandoProfessor,
    ] =
        useState(
            false
        );


    const [
        professorSelecionadoId,
        setProfessorSelecionadoId,
    ] =
        useState(
            ""
        );

    const [
        modalCancelarAula,
        setModalCancelarAula,
    ] =
        useState(
            false
        );


    const [
        motivoCancelamento,
        setMotivoCancelamento,
    ] =
        useState(
            ""
        );


    const [
        cancelandoAula,
        setCancelandoAula,
    ] =
        useState(
            false
        );


    const {
        valores:
        formulario,

        setValores:
        setFormulario,

        limparRascunho,

        rascunhoRecuperado,
    } =
        useFormDraft(
            `nova-aula-${trimestreId ?? "sem-trimestre"}-${classeId ?? "sem-classe"}`,
            formularioVazio
        );

    const formularioAtivo =
        aulaParaEditar
            ? formularioEdicao
            : formulario;

    const aulaMesmoNumero = aulas.find(
        (aula) =>
            aula.numero === Number(formularioAtivo.numero) &&
            aula.id !== aulaParaEditar?.id
    );


    function prepararImagemFormulario(
        aula?: Aula | null
    ) {

        setImagemArquivo(
            null
        );

        setImagemRemovida(
            false
        );

        setImagemPosicaoX(
            aula?.imagem_posicao_x ??
            50
        );

        setImagemPosicaoY(
            aula?.imagem_posicao_y ??
            50
        );

        setImagemZoom(
            Number(
                aula?.imagem_zoom ??
                1
            )
        );
    }


    async function importarPdf(
        aula: AulaComStatus,
        arquivo: File
    ) {

        if (
            !podeEditarApresentacao ||
            !pessoa?.igreja_id ||
            !pessoa?.id
        ) {
            toast.error(
                "Você não tem permissão para importar esta apresentação."
            );

            return;
        }


        try {

            setAulaEnviandoPdf(
                aula.id
            );


            const apresentacao =
                await PresentationService
                    .importar(
                        arquivo,
                        aula.id,
                        pessoa.igreja_id,
                        pessoa.id
                    );


            setApresentacoes(
                (estadoAtual) => ({
                    ...estadoAtual,

                    [aula.id]:
                        apresentacao,
                })
            );


            toast.success(
                apresentacoes[aula.id]
                    ? "PDF substituído com sucesso."
                    : "PDF importado com sucesso."
            );

        } catch (error) {

            console.error(
                "[APRESENTAÇÃO] Erro ao importar PDF:",
                error
            );


            toast.error(
                error instanceof Error
                    ? error.message
                    : "Não foi possível importar o PDF."
            );

        } finally {

            setAulaEnviandoPdf(
                null
            );
        }
    }


    async function carregarDados(
        silencioso = false
    ) {

        if (
            !trimestreId ||
            !classeId ||
            !pessoa?.igreja_id
        ) {
            return;
        }


        try {

            if (!silencioso) {
                setLoading(
                    true
                );
            }


            const [
                trimestres,
                aulasDaClasse,
            ] =
                await Promise.all([
                    LessonService
                        .listarTrimestresComClasses(
                            pessoa.igreja_id
                        ),

                    LessonService
                        .listarAulasDaClasseNoTrimestre(
                            trimestreId,
                            classeId
                        ),
                ]);


            const trimestre =
                trimestres.find(
                    (item) =>
                        item.id ===
                        trimestreId
                );


            const classe =
                trimestre?.classes.find(
                    (item) =>
                        item.classe_id ===
                        classeId
                );


            if (
                !trimestre ||
                !classe
            ) {

                throw new Error(
                    "Classe ou trimestre não encontrado."
                );
            }


            setContexto({
                trimestre,
                classe,
            });


            setAulas(
                aulasDaClasse
            );

        } catch (error) {

            console.error(
                error
            );


            toast.error(
                error instanceof Error
                    ? error.message
                    : "Não foi possível carregar as aulas."
            );

        } finally {

            if (!silencioso) {
                setLoading(
                    false
                );
            }
        }
    }


    useEffect(() => {

        if (
            !trimestreId ||
            !classeId
        ) {

            navigate(
                "/aulas"
            );

            return;
        }


        if (
            !pessoa?.igreja_id
        ) {
            return;
        }


        void carregarDados();

    }, [
        trimestreId,
        classeId,
        pessoa?.igreja_id,
    ]);


    useEffect(() => {

        async function carregarApresentacoes() {

            if (
                !podeEditarApresentacao ||
                aulas.length === 0
            ) {

                setApresentacoes(
                    {}
                );

                return;
            }


            try {

                const resultados =
                    await Promise.all(
                        aulas.map(
                            async (aula) => {

                                const apresentacao =
                                    await PresentationService
                                        .buscar(
                                            aula.id
                                        );


                                return [
                                    aula.id,
                                    apresentacao,
                                ] as const;
                            }
                        )
                    );


                setApresentacoes(
                    Object.fromEntries(
                        resultados
                    )
                );

            } catch (error) {

                console.error(
                    "[APRESENTAÇÃO] Erro ao carregar PDFs:",
                    error
                );

            }
        }


        void carregarApresentacoes();

    }, [
        aulas,
        perfilUsuario,
    ]);


    function atualizarCampo(
        campo:
            keyof typeof formularioVazio,
        valor: string
    ) {

        if (aulaParaEditar) {

            setFormularioEdicao(
                (
                    atual
                ) => ({
                    ...atual,
                    [campo]:
                        valor,
                })
            );

            return;
        }


        setFormulario(
            (
                atual
            ) => ({
                ...atual,
                [campo]:
                    valor,
            })
        );
    }

    function abrirNovaAula() {

        setAulaParaEditar(
            null
        );

        prepararImagemFormulario(
            null
        );

        setModalNovaAula(
            true
        );
    }


    function abrirEdicaoAula() {

        if (!aulaSelecionada) {
            return;
        }


        setFormularioEdicao({

            numero:
                String(
                    aulaSelecionada.numero
                ),

            titulo:
                aulaSelecionada.titulo,

            data:
                aulaSelecionada.data,

            horaInicio:
                aulaSelecionada.hora_inicio
                    ?.slice(
                        0,
                        5
                    ) ?? "",

            horaFim:
                aulaSelecionada.hora_fim
                    ?.slice(
                        0,
                        5
                    ) ?? "",

            linkDrive:
                aulaSelecionada.link_drive ??
                "",
        });


        prepararImagemFormulario(
            aulaSelecionada
        );


        setAulaParaEditar(
            aulaSelecionada
        );


        setAulaSelecionada(
            null
        );


        setModalNovaAula(
            true
        );
    }


    function fecharModalAula() {

        setModalNovaAula(
            false
        );


        if (aulaParaEditar) {

            setAulaParaEditar(
                null
            );

            setFormularioEdicao(
                formularioVazio
            );
        }


        prepararImagemFormulario(
            null
        );
    }

    async function abrirSelecaoProfessor() {

        if (
            !aulaSelecionada ||
            !pessoa?.igreja_id
        ) {
            return;
        }


        setProfessorSelecionadoId(
            aulaSelecionada.professor_id ??
            ""
        );


        setModalProfessor(
            true
        );


        try {

            setCarregandoProfessores(
                true
            );


            const pessoas =
                await PeopleService.listar(
                    pessoa.igreja_id
                );


            const ministrantesAtivos =
                pessoas
                    .filter(
                        (item) =>
                            item.perfil !== "ALUNO" &&
                            item.perfil !== "PENDENTE" &&
                            item.ativo === true &&
                            item.status === "ATIVO"
                    )
                    .sort(
                        (a, b) =>
                            a.nome.localeCompare(
                                b.nome,
                                "pt-BR"
                            )
                    );


            setProfessores(
                ministrantesAtivos
            );

        } catch (error) {

            console.error(
                error
            );


            toast.error(
                "Não foi possível carregar os professores."
            );


            setModalProfessor(
                false
            );

        } finally {

            setCarregandoProfessores(
                false
            );
        }
    }

    async function salvarProfessor() {

        if (
            !aulaSelecionada
        ) {
            return;
        }


        try {

            setSalvandoProfessor(
                true
            );


            const professorId =
                professorSelecionadoId ||
                null;


            await LessonService
                .definirProfessor(
                    aulaSelecionada.id,
                    professorId
                );


            const professor =
                professores.find(
                    (item) =>
                        item.id ===
                        professorId
                );


            if (professor) {

                toast.success(
                    aulaSelecionada.professor_id
                        ? `${professor.nome} foi definido como novo professor.`
                        : `${professor.nome} foi escalado com sucesso.`
                );

            } else {

                toast.success(
                    "Professor removido da aula."
                );
            }


            setModalProfessor(
                false
            );


            setAulaSelecionada(
                null
            );


            await carregarDados(
                true
            );

        } catch (error) {

            console.error(
                error
            );


            toast.error(
                error instanceof Error
                    ? error.message
                    : "Não foi possível atualizar o professor."
            );

        } finally {

            setSalvandoProfessor(
                false
            );
        }
    }

    async function confirmarCancelamentoAula() {

        if (
            !aulaSelecionada ||
            !pessoa?.id
        ) {
            return;
        }


        try {

            setCancelandoAula(
                true
            );


            await LessonService
                .cancelarAula(
                    aulaSelecionada.id,
                    pessoa.id,
                    motivoCancelamento
                );


            toast.success(
                "Aula cancelada com sucesso."
            );


            setModalCancelarAula(
                false
            );

            setMotivoCancelamento(
                ""
            );

            setAulaSelecionada(
                null
            );


            await carregarDados(
                true
            );

        } catch (error) {

            console.error(
                error
            );


            toast.error(
                error instanceof Error
                    ? error.message
                    : "Não foi possível cancelar a aula."
            );

        } finally {

            setCancelandoAula(
                false
            );
        }
    }


    async function salvarAula(
        event:
            React.FormEvent<HTMLFormElement>
    ) {

        event.preventDefault();


        if (
            !trimestreId ||
            !classeId ||
            !pessoa?.igreja_id
        ) {
            return;
        }

        if (aulaMesmoNumero) {
            toast.error(
                `A aula ${aulaMesmoNumero.numero} já existe neste trimestre e classe. Abra a aula cadastrada para editá-la.`
            );
            return;
        }

        let dadosGravados: Aula | null = null;
        try {

            setSaving(
                true
            );


            // Check R2 before persisting a new lesson with a selected image.
            if (imagemArquivo || aulaParaEditar?.imagem_path) {
                await LessonImageService.verificarArmazenamento();
            }
            const dadosAula = {

                numero:
                    Number(
                        formularioAtivo.numero
                    ),

                titulo:
                    formularioAtivo.titulo
                        .trim(),

                data:
                    formularioAtivo.data,

                hora_inicio:
                    formularioAtivo.horaInicio,

                hora_fim:
                    formularioAtivo.horaFim,

                link_drive:
                    formularioAtivo.linkDrive
                        .trim()
                        ? formularioAtivo.linkDrive
                            .trim()
                        : null,
            };


            let aulaSalva:
                Aula;


            /*
             * EDIÇÃO
             */
            if (aulaParaEditar) {

                aulaSalva =
                    await LessonService
                        .atualizarAula(
                            aulaParaEditar.id,
                            dadosAula
                        );

            } else {

                /*
                 * NOVA AULA
                 */
                aulaSalva =
                    await LessonService
                        .criarAula(
                            {
                                trimestre_id:
                                    trimestreId,

                                classe_id:
                                    classeId,

                                ...dadosAula,

                                professor_id:
                                    null,

                                imagem_path:
                                    null,

                                imagem_nome:
                                    null,

                                imagem_posicao_x:
                                    50,

                                imagem_posicao_y:
                                    50,

                                imagem_zoom:
                                    1,
                            },

                            pessoa.igreja_id
                        );
            }


            dadosGravados = aulaSalva;
            if (
                imagemRemovida &&
                aulaSalva.imagem_path
            ) {

                aulaSalva =
                    await LessonImageService
                        .removerImagem(
                            aulaSalva
                        );

            } else if (
                imagemArquivo
            ) {

                aulaSalva =
                    await LessonImageService
                        .salvarImagem({
                            aula:
                                aulaSalva,

                            igrejaId:
                                pessoa.igreja_id,

                            arquivo:
                                imagemArquivo,

                            ajuste: {
                                posicaoX:
                                    imagemPosicaoX,

                                posicaoY:
                                    imagemPosicaoY,

                                zoom:
                                    imagemZoom,
                            },
                        });

            } else if (
                aulaSalva.imagem_path
            ) {

                aulaSalva =
                    await LessonImageService
                        .atualizarAjuste(
                            aulaSalva.id,
                            {
                                posicaoX:
                                    imagemPosicaoX,

                                posicaoY:
                                    imagemPosicaoY,

                                zoom:
                                    imagemZoom,
                            }
                        );
            }


            if (aulaParaEditar) {

                toast.success(
                    "Aula atualizada com sucesso!"
                );

                setAulaParaEditar(
                    null
                );

                setFormularioEdicao(
                    formularioVazio
                );

            } else {

                limparRascunho();

                setFormulario(
                    formularioVazio
                );

                toast.success(
                    "Aula cadastrada com sucesso!"
                );
            }


            prepararImagemFormulario(
                null
            );


            setModalNovaAula(
                false
            );


            await carregarDados(
                true
            );

        } catch (error) {
            if (dadosGravados) {
                setAulaParaEditar({...dadosGravados, statusProfessor: dadosGravados.professor_id ? 'DEFINIDO' : 'PENDENTE'});
                setFormularioEdicao({...formularioAtivo});
                if (!aulaParaEditar) limparRascunho();
                await carregarDados(true);
                toast.error('Os dados da aula foram salvos. A imagem não foi salva; tente novamente sem criar outra aula.');
                return;
            }

            console.error(
                error
            );

            const duplicidadeNoBanco =
                typeof error === "object" &&
                error !== null &&
                "code" in error &&
                error.code === "23505";

            toast.error(
                duplicidadeNoBanco
                    ? "Este número de aula já está cadastrado para esta classe e trimestre. Abra a aula existente para editá-la."
                    : error instanceof Error
                        ? error.message
                        : aulaParaEditar
                            ? "Não foi possível atualizar a aula."
                            : "Não foi possível cadastrar a aula."
            );

        } finally {

            setSaving(
                false
            );
        }
    }


    const aulaEmFoco =
        obterAulaEmFoco(
            aulas
        );

    const estadoAulaEmFoco =
        aulaEmFoco
            ? obterEstadoAula(
                aulaEmFoco
            )
            : null;

    const aulasRestantes =
        ordenarAulasPorRelevancia(
            aulas
        )
            .filter(
                (aula) =>
                    aula.id !==
                    aulaEmFoco?.id
            );


    if (loading) {

        return (
            <div className="flex min-h-[55vh] items-center justify-center">

                <div className="text-center">

                    <Loader2 className="mx-auto h-8 w-8 animate-spin text-blue-600" />

                    <p className="mt-3 text-sm text-slate-500">
                        Carregando aulas...
                    </p>

                </div>

            </div>
        );
    }


    if (!contexto) {

        return (
            <div className="p-6">

                <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center text-red-700">
                    Não foi possível localizar esta classe no trimestre.
                </div>

            </div>
        );
    }


    return (
        <div className="mx-auto w-full max-w-7xl space-y-4 sm:space-y-6">

            {/* CABEÇALHO */}

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">

                    <div className="flex items-start gap-4">

                        <button
                            type="button"
                            onClick={() =>
                                navigate(
                                    "/aulas"
                                )
                            }
                            className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50"
                            title="Voltar"
                        >
                            <ArrowLeft size={19} />
                        </button>


                        <div>

                            <div className="flex flex-wrap items-center gap-2">

                                <h1 className="text-xl font-bold text-slate-900 sm:text-3xl">
                                    {contexto.classe.classe_nome}
                                </h1>


                                {contexto.trimestre.ativo && (
                                    <span className="rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
                                        Trimestre atual
                                    </span>
                                )}

                            </div>


                            <p className="mt-1 text-sm text-slate-500">

                                {contexto.trimestre.numero}º Trimestre de{" "}
                                {contexto.trimestre.ano}

                            </p>


                            <p className="mt-2 text-base font-medium text-blue-700">

                                {contexto.classe.tema ??
                                    "Tema não definido"}

                            </p>

                        </div>

                    </div>


                    {podeGerenciarAulas && (

                        <button
                            type="button"
                            onClick={
                                abrirNovaAula
                            }
                            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-700"
                        >
                            <Plus size={18} />
                            Adicionar aula
                        </button>

                    )}

                </div>

            </section>


            {/* AULA EM FOCO */}

            {aulaEmFoco && estadoAulaEmFoco && (

                <button
                    type="button"
                    onClick={() =>
                        setAulaSelecionada(
                            aulaEmFoco
                        )
                    }
                    className="w-full rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-600 to-blue-700 p-4 text-left text-white shadow-lg shadow-blue-100 transition active:scale-[0.99] sm:p-5"
                >

                    {aulaEmFoco.imagem_path && (

                        <LessonImage
                            aula={
                                aulaEmFoco
                            }
                            className="mb-4 aspect-video rounded-xl border border-white/15"
                        />

                    )}


                    <div className="flex items-center justify-between gap-3">

                        <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold uppercase tracking-wide">
                            {estadoAulaEmFoco.rotulo}
                        </span>

                        <span className="text-xs font-semibold text-blue-100">
                            Toque para abrir
                        </span>

                    </div>


                    <div className="mt-4 flex items-start gap-3">

                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 text-lg font-extrabold">
                            {aulaEmFoco.numero}
                        </div>


                        <div className="min-w-0">

                            <p className="text-xs font-semibold uppercase tracking-wide text-blue-100">
                                Aula {aulaEmFoco.numero}
                            </p>

                            <h2 className="mt-1 text-lg font-bold leading-snug">
                                {aulaEmFoco.titulo}
                            </h2>

                            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-sm text-blue-50">

                                <span className="inline-flex items-center gap-1.5">
                                    <CalendarDays size={15} />
                                    {formatarData(
                                        aulaEmFoco.data
                                    )}
                                </span>

                                <span className="inline-flex items-center gap-1.5">
                                    <Clock3 size={15} />
                                    {formatarHora(
                                        aulaEmFoco.hora_inicio
                                    )}
                                    {" às "}
                                    {formatarHora(
                                        aulaEmFoco.hora_fim
                                    )}
                                </span>

                            </div>

                        </div>

                    </div>

                </button>

            )}


            {/* LISTA */}

            <section>

                <div className="mb-4 flex items-center justify-between">

                    <div>

                        <h2 className="text-lg font-semibold text-slate-900">
                            Aulas
                        </h2>

                        <p className="text-sm text-slate-500">

                            {aulasRestantes.length}{" "}
                            {aulasRestantes.length === 1
                                ? "outra aula"
                                : "outras aulas"}

                        </p>

                    </div>

                </div>


                {aulas.length === 0 ? (

                    <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">

                        <BookOpen className="mx-auto h-10 w-10 text-slate-300" />

                        <h3 className="mt-4 font-semibold text-slate-700">
                            Nenhuma aula cadastrada
                        </h3>

                        <p className="mt-1 text-sm text-slate-500">
                            Adicione a primeira aula desta classe.
                        </p>

                    </div>

                ) : aulasRestantes.length === 0 ? (

                    <div className="rounded-2xl border border-blue-100 bg-blue-50/60 px-4 py-5 text-center text-sm text-blue-700">
                        A aula em destaque acima é a única aula disponível nesta classe.
                    </div>

                ) : (

                    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">

                        {aulasRestantes.map(
                            (
                                aula
                            ) => (

                                <button
                                    key={aula.id}
                                    type="button"
                                    onClick={() =>
                                        setAulaSelecionada(
                                            aula
                                        )
                                    }
                                    className="group rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition active:scale-[0.99] hover:-translate-y-0.5 hover:border-blue-200 hover:shadow-md sm:p-5"
                                >

                                    {aula.imagem_path && (

                                        <LessonImage
                                            aula={
                                                aula
                                            }
                                            className="mb-4 aspect-video rounded-xl"
                                        />

                                    )}


                                    <div className="flex items-start justify-between gap-4">

                                        <div className="flex items-center gap-3">

                                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-lg font-bold text-blue-700">
                                                {aula.numero}
                                            </div>


                                            <div>

                                                <div className="flex flex-wrap items-center gap-2">

                                                    <p className="text-xs font-semibold uppercase tracking-wide text-blue-600">
                                                        Aula {aula.numero}
                                                    </p>


                                                    {aula.cancelada && (

                                                        <span className="rounded-full bg-red-100 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-red-700">
                                                            Cancelada
                                                        </span>

                                                    )}

                                                </div>

                                                <h3 className="mt-1 font-semibold text-slate-900">
                                                    {aula.titulo}
                                                </h3>

                                            </div>

                                        </div>


                                        <span className="text-slate-300 transition group-hover:text-blue-500">
                                            →
                                        </span>

                                    </div>


                                    <div className="mt-5 space-y-2 text-sm text-slate-500">

                                        <div className="flex items-center gap-2">
                                            <CalendarDays size={16} />
                                            {formatarData(
                                                aula.data
                                            )}
                                        </div>


                                        <div className="flex items-center gap-2">
                                            <Clock3 size={16} />

                                            {formatarHora(
                                                aula.hora_inicio
                                            )}

                                            {" às "}

                                            {formatarHora(
                                                aula.hora_fim
                                            )}

                                        </div>


                                        <div
                                            className={
                                                aula.professor_id
                                                    ? "flex items-center gap-2 text-green-700"
                                                    : "flex items-center gap-2 text-amber-600"
                                            }
                                        >

                                            <GraduationCap size={16} />

                                            {aula.professor_id
                                                ? aula.professor?.nome ??
                                                "Professor escalado"
                                                : "Professor pendente"}

                                        </div>

                                    </div>

                                </button>
                            )
                        )}

                    </div>

                )}

            </section>


            {/* MODAL NOVA AULA */}

            {modalNovaAula && (

                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">

                    <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl">

                        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-4 sm:px-6 sm:py-5">

                            <div>

                                <h2 className="text-lg font-bold text-slate-900">
                                    {aulaParaEditar
                                        ? "Editar aula"
                                        : "Adicionar aula"}
                                </h2>

                                <p className="mt-1 text-sm text-slate-500">
                                    {contexto.classe.classe_nome}
                                    {" • "}
                                    {contexto.classe.tema ??
                                        "Tema não definido"}
                                </p>

                            </div>


                            <button
                                type="button"
                                onClick={
                                    fecharModalAula
                                }
                                className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                            >
                                <X size={20} />
                            </button>

                        </div>


                        <form
                            onSubmit={
                                salvarAula
                            }
                            className="space-y-5 p-6"
                        >

                            {!aulaParaEditar &&
                                rascunhoRecuperado && (

                                    <div className="rounded-xl border border-blue-100 bg-blue-50 px-4 py-3 text-sm text-blue-700">
                                        Rascunho recuperado. Continuamos de onde você parou.
                                    </div>

                                )}


                            <div>

                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Número da aula
                                </label>

                                <input
                                    type="number"
                                    min="1"
                                    required
                                    value={
                                        formularioAtivo.numero
                                    }
                                    onChange={(
                                        event
                                    ) =>
                                        atualizarCampo(
                                            "numero",
                                            event.target.value
                                        )
                                    }
                                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                />

                                {aulaMesmoNumero && (
                                    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                                        <p>
                                            A aula {aulaMesmoNumero.numero} já existe neste trimestre:
                                            {" "}<strong>{aulaMesmoNumero.titulo}</strong>.
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setModalNovaAula(false);
                                                setAulaSelecionada(aulaMesmoNumero);
                                            }}
                                            className="mt-2 font-semibold text-amber-900 underline underline-offset-2"
                                        >
                                            Ver aula existente
                                        </button>
                                    </div>
                                )}

                            </div>


                            <div>

                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Título
                                </label>

                                <input
                                    type="text"
                                    required
                                    value={
                                        formularioAtivo.titulo
                                    }
                                    onChange={(
                                        event
                                    ) =>
                                        atualizarCampo(
                                            "titulo",
                                            event.target.value
                                        )
                                    }
                                    placeholder="Ex.: A justificação pela fé"
                                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                />

                            </div>


                            <LessonImageEditor
                                existingPath={
                                    aulaParaEditar
                                        ?.imagem_path ??
                                    null
                                }
                                arquivo={
                                    imagemArquivo
                                }
                                onArquivoChange={
                                    setImagemArquivo
                                }
                                removida={
                                    imagemRemovida
                                }
                                onRemovidaChange={
                                    setImagemRemovida
                                }
                                posicaoX={
                                    imagemPosicaoX
                                }
                                posicaoY={
                                    imagemPosicaoY
                                }
                                zoom={
                                    imagemZoom
                                }
                                onPosicaoXChange={
                                    setImagemPosicaoX
                                }
                                onPosicaoYChange={
                                    setImagemPosicaoY
                                }
                                onZoomChange={
                                    setImagemZoom
                                }
                                disabled={
                                    saving
                                }
                            />


                            <div>

                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Data
                                </label>

                                <input
                                    type="date"
                                    required
                                    value={
                                        formularioAtivo.data
                                    }
                                    onChange={(
                                        event
                                    ) =>
                                        atualizarCampo(
                                            "data",
                                            event.target.value
                                        )
                                    }
                                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                />

                            </div>


                            <div className="grid gap-4 sm:grid-cols-2">

                                <div>

                                    <label className="mb-1 block text-sm font-medium text-slate-700">
                                        Hora de início
                                    </label>

                                    <input
                                        type="time"
                                        required
                                        value={
                                            formularioAtivo.horaInicio
                                        }
                                        onChange={(
                                            event
                                        ) =>
                                            atualizarCampo(
                                                "horaInicio",
                                                event.target.value
                                            )
                                        }
                                        className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                    />

                                </div>


                                <div>

                                    <label className="mb-1 block text-sm font-medium text-slate-700">
                                        Hora de término
                                    </label>

                                    <input
                                        type="time"
                                        required
                                        value={
                                            formularioAtivo.horaFim
                                        }
                                        onChange={(
                                            event
                                        ) =>
                                            atualizarCampo(
                                                "horaFim",
                                                event.target.value
                                            )
                                        }
                                        className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                    />

                                </div>

                            </div>


                            <div>

                                <label className="mb-1 block text-sm font-medium text-slate-700">
                                    Link do material
                                </label>

                                <input
                                    type="url"
                                    value={
                                        formularioAtivo.linkDrive
                                    }
                                    onChange={(
                                        event
                                    ) =>
                                        atualizarCampo(
                                            "linkDrive",
                                            event.target.value
                                        )
                                    }
                                    placeholder="https://..."
                                    className="w-full rounded-xl border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-500"
                                />

                            </div>


                            {!aulaParaEditar && (

                                <p className="text-xs text-slate-400">
                                    Rascunho salvo automaticamente.
                                </p>

                            )}


                            <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">

                                <button
                                    type="button"
                                    disabled={
                                        saving
                                    }
                                    onClick={
                                        fecharModalAula
                                    }
                                    className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                                >
                                    Fechar
                                </button>


                                <button
                                    type="submit"
                                    disabled={
                                        saving || Boolean(aulaMesmoNumero)
                                    }
                                    className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                                >

                                    {saving && (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                    )}

                                    {aulaParaEditar
                                        ? "Salvar alterações"
                                        : "Salvar aula"}

                                </button>

                            </div>

                        </form>

                    </div>

                </div>

            )}


            {/* DETALHES DA AULA */}

            {aulaSelecionada && (

                <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">

                    <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">

                        <div className="flex items-start justify-between border-b border-slate-100 p-6">

                            <div>

                                <p className="text-xs font-bold uppercase tracking-wide text-blue-600">
                                    Aula {aulaSelecionada.numero}
                                </p>

                                <h2 className="mt-1 text-xl font-bold text-slate-900">
                                    {aulaSelecionada.titulo}
                                </h2>

                            </div>


                            <button
                                type="button"
                                onClick={() =>
                                    setAulaSelecionada(
                                        null
                                    )
                                }
                                className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"
                            >
                                <X size={20} />
                            </button>

                        </div>


                        <div className="space-y-4 p-4 sm:p-6">

                            {aulaSelecionada.imagem_path && (

                                <LessonImage
                                    aula={
                                        aulaSelecionada
                                    }
                                    downloadable
                                    className="aspect-video rounded-2xl"
                                />

                            )}


                            <div className="flex items-center gap-3 text-sm text-slate-600">
                                <CalendarDays size={18} />
                                {formatarData(
                                    aulaSelecionada.data
                                )}
                            </div>


                            <div className="flex items-center gap-3 text-sm text-slate-600">
                                <Clock3 size={18} />

                                {formatarHora(
                                    aulaSelecionada.hora_inicio
                                )}

                                {" às "}

                                {formatarHora(
                                    aulaSelecionada.hora_fim
                                )}

                            </div>


                            <div className="flex items-center gap-3 text-sm text-slate-600">

                                <UserRound size={18} />

                                {aulaSelecionada.professor_id
                                    ? aulaSelecionada.professor?.nome ??
                                    "Professor escalado"
                                    : "Professor ainda não escalado"}

                            </div>

                            {aulaSelecionada.cancelada && (

                                <div className="rounded-xl border border-red-200 bg-red-50 p-4">

                                    <div className="flex items-center gap-2 font-semibold text-red-700">
                                        <Ban size={18} />
                                        Aula cancelada
                                    </div>


                                    {aulaSelecionada.motivo_cancelamento && (

                                        <p className="mt-2 text-sm text-red-600">
                                            Motivo:{" "}
                                            {aulaSelecionada.motivo_cancelamento}
                                        </p>

                                    )}

                                </div>

                            )}

                            {podeGerenciarAulas &&
                                !aulaSelecionada.cancelada && (

                                    <div className="grid gap-3 sm:grid-cols-2">

                                        <button
                                            type="button"

                                            onClick={
                                                abrirEdicaoAula
                                            }

                                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
                                        >

                                            <Pencil
                                                size={18}
                                            />

                                            Editar aula

                                        </button>


                                        <button
                                            type="button"

                                            onClick={
                                                abrirSelecaoProfessor
                                            }

                                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
                                        >

                                            <GraduationCap
                                                size={18}
                                            />

                                            {aulaSelecionada.professor_id
                                                ? "Trocar professor"
                                                : "Escalar professor"}

                                        </button>

                                        <button
                                            type="button"

                                            onClick={() => {
                                                setMotivoCancelamento(
                                                    ""
                                                );

                                                setModalCancelarAula(
                                                    true
                                                );
                                            }}

                                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-100 sm:col-span-2"
                                        >

                                            <Ban size={18} />

                                            Cancelar aula

                                        </button>

                                    </div>

                                )}


                            {aulaSelecionada.link_drive && (

                                <a
                                    href={
                                        aulaSelecionada.link_drive
                                    }
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-2 text-sm font-medium text-blue-600 hover:text-blue-700"
                                >
                                    <ExternalLink size={16} />
                                    Abrir material
                                </a>

                            )}

                            {podeEditarApresentacao && (

                                <div className="border-t border-slate-100 pt-4">

                                    <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-400">
                                        Apresentação da aula
                                    </p>


                                    {apresentacoes[
                                        aulaSelecionada.id
                                    ] ? (

                                        <div className="grid gap-3 sm:grid-cols-2">

                                            <button
                                                type="button"
                                                onClick={() =>
                                                    navigate(
                                                        `/minhas-aulas/${aulaSelecionada.id}/apresentacao?modo=aula`
                                                    )
                                                }
                                                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-700 transition hover:bg-blue-100"
                                            >

                                                <BookOpen size={18} />

                                                Ver aula

                                            </button>


                                            <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50">

                                                {aulaEnviandoPdf ===
                                                    aulaSelecionada.id ? (

                                                    <Loader2 className="h-5 w-5 animate-spin" />

                                                ) : (

                                                    <Upload size={18} />

                                                )}


                                                {aulaEnviandoPdf ===
                                                    aulaSelecionada.id
                                                    ? "Enviando..."
                                                    : "Substituir PDF"}


                                                <input
                                                    type="file"
                                                    accept="application/pdf,.pdf"
                                                    className="hidden"
                                                    disabled={
                                                        aulaEnviandoPdf ===
                                                        aulaSelecionada.id
                                                    }
                                                    onChange={async (
                                                        event
                                                    ) => {

                                                        const arquivo =
                                                            event.target
                                                                .files?.[0];


                                                        event.target.value =
                                                            "";


                                                        if (!arquivo) {
                                                            return;
                                                        }


                                                        await importarPdf(
                                                            aulaSelecionada,
                                                            arquivo
                                                        );
                                                    }}
                                                />

                                            </label>

                                        </div>

                                    ) : (

                                        <label className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800">

                                            {aulaEnviandoPdf ===
                                                aulaSelecionada.id ? (

                                                <Loader2 className="h-5 w-5 animate-spin" />

                                            ) : (

                                                <Upload size={18} />

                                            )}


                                            {aulaEnviandoPdf ===
                                                aulaSelecionada.id
                                                ? "Enviando PDF..."
                                                : "Importar PDF"}


                                            <input
                                                type="file"
                                                accept="application/pdf,.pdf"
                                                className="hidden"
                                                disabled={
                                                    aulaEnviandoPdf ===
                                                    aulaSelecionada.id
                                                }
                                                onChange={async (
                                                    event
                                                ) => {

                                                    const arquivo =
                                                        event.target
                                                            .files?.[0];


                                                    event.target.value =
                                                        "";


                                                    if (!arquivo) {
                                                        return;
                                                    }


                                                    await importarPdf(
                                                        aulaSelecionada,
                                                        arquivo
                                                    );
                                                }}
                                            />

                                        </label>

                                    )}

                                </div>

                            )}

                        </div>

                    </div>

                </div>

            )}

            {/* CANCELAR AULA */}
            {modalCancelarAula &&
                aulaSelecionada && (

                    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 p-4">

                        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">


                            <div className="flex items-start justify-between border-b border-slate-100 p-5">

                                <div>

                                    <h2 className="text-lg font-bold text-slate-900">
                                        Cancelar aula
                                    </h2>

                                    <p className="mt-1 text-sm text-slate-500">
                                        Aula {aulaSelecionada.numero}
                                        {" • "}
                                        {aulaSelecionada.titulo}
                                    </p>

                                </div>


                                <button
                                    type="button"

                                    disabled={
                                        cancelandoAula
                                    }

                                    onClick={() =>
                                        setModalCancelarAula(
                                            false
                                        )
                                    }

                                    className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                >
                                    <X size={20} />
                                </button>

                            </div>


                            <div className="space-y-5 p-6">

                                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                                    A aula permanecerá registrada no sistema, mas será marcada como cancelada.
                                    Alunos e professor serão notificados.
                                </div>


                                <div>

                                    <label className="mb-2 block text-sm font-medium text-slate-700">
                                        Motivo do cancelamento
                                        <span className="ml-1 font-normal text-slate-400">
                                            (opcional)
                                        </span>
                                    </label>


                                    <textarea
                                        rows={3}

                                        value={
                                            motivoCancelamento
                                        }

                                        onChange={(
                                            event
                                        ) =>
                                            setMotivoCancelamento(
                                                event.target.value
                                            )
                                        }

                                        disabled={
                                            cancelandoAula
                                        }

                                        placeholder="Ex.: atividade especial da igreja"

                                        className="w-full resize-none rounded-xl border border-slate-300 px-3 py-3 outline-none transition focus:border-blue-500 disabled:bg-slate-50"
                                    />

                                </div>


                                <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">

                                    <button
                                        type="button"

                                        disabled={
                                            cancelandoAula
                                        }

                                        onClick={() =>
                                            setModalCancelarAula(
                                                false
                                            )
                                        }

                                        className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                                    >
                                        Voltar
                                    </button>


                                    <button
                                        type="button"

                                        disabled={
                                            cancelandoAula
                                        }

                                        onClick={
                                            confirmarCancelamentoAula
                                        }

                                        className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
                                    >

                                        {cancelandoAula
                                            ? (
                                                <Loader2 className="h-4 w-4 animate-spin" />
                                            )
                                            : (
                                                <Ban size={17} />
                                            )
                                        }

                                        {cancelandoAula
                                            ? "Cancelando..."
                                            : "Confirmar cancelamento"}

                                    </button>

                                </div>

                            </div>

                        </div>

                    </div>

                )}

            {/* ESCALAR PROFESSOR */}

            {modalProfessor &&
                aulaSelecionada && (

                    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/55 p-4">

                        <div className="w-full max-w-md rounded-2xl bg-white shadow-2xl">


                            {/* CABEÇALHO */}

                            <div className="flex items-start justify-between border-b border-slate-100 p-5">

                                <div>

                                    <h2 className="text-lg font-bold text-slate-900">

                                        {aulaSelecionada.professor_id
                                            ? "Trocar professor"
                                            : "Escalar professor"}

                                    </h2>


                                    <p className="mt-1 text-sm text-slate-500">

                                        Aula {aulaSelecionada.numero}
                                        {" • "}
                                        {aulaSelecionada.titulo}

                                    </p>

                                </div>


                                <button
                                    type="button"

                                    disabled={
                                        salvandoProfessor
                                    }

                                    onClick={() =>
                                        setModalProfessor(
                                            false
                                        )
                                    }

                                    className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                                >

                                    <X size={20} />

                                </button>

                            </div>


                            {/* CONTEÚDO */}

                            <div className="space-y-5 p-6">

                                {carregandoProfessores ? (

                                    <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">

                                        <Loader2 className="h-5 w-5 animate-spin" />

                                        Carregando professores...

                                    </div>

                                ) : (

                                    <>

                                        <div>

                                            <label className="mb-2 block text-sm font-medium text-slate-700">
                                                Professor
                                            </label>


                                            <select
                                                value={
                                                    professorSelecionadoId
                                                }

                                                onChange={(
                                                    event
                                                ) =>
                                                    setProfessorSelecionadoId(
                                                        event.target.value
                                                    )
                                                }

                                                disabled={
                                                    salvandoProfessor
                                                }

                                                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-3 outline-none transition focus:border-blue-500"
                                            >

                                                <option value="">
                                                    Sem professor escalado
                                                </option>


                                                {professores.map(
                                                    (professor) => (

                                                        <option
                                                            key={
                                                                professor.id
                                                            }

                                                            value={
                                                                professor.id
                                                            }
                                                        >
                                                            {professor.nome}
                                                        </option>

                                                    )
                                                )}

                                            </select>

                                        </div>


                                        {professores.length === 0 && (

                                            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
                                                Nenhum professor ativo foi encontrado.
                                            </div>

                                        )}

                                    </>

                                )}


                                {/* BOTÕES */}

                                <div className="flex justify-end gap-3 border-t border-slate-100 pt-5">

                                    <button
                                        type="button"

                                        disabled={
                                            salvandoProfessor
                                        }

                                        onClick={() =>
                                            setModalProfessor(
                                                false
                                            )
                                        }

                                        className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
                                    >
                                        Cancelar
                                    </button>


                                    <button
                                        type="button"

                                        disabled={
                                            salvandoProfessor ||
                                            carregandoProfessores
                                        }

                                        onClick={
                                            salvarProfessor
                                        }

                                        className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:opacity-60"
                                    >

                                        {salvandoProfessor && (

                                            <Loader2 className="h-4 w-4 animate-spin" />

                                        )}


                                        Salvar professor

                                    </button>

                                </div>

                            </div>

                        </div>

                    </div>

                )}

        </div>
    );
}