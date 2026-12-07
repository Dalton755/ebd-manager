import {
    PresentationRepository,
} from "@/modules/lessons/repositories/PresentationRepository";

import {
    LessonRepository,
} from "@/modules/lessons/repositories/LessonRepository";

import type {
    ApresentacaoAula,
} from "@/modules/lessons/types/ApresentacaoAula";


const TAMANHO_MAXIMO =
    50 * 1024 * 1024;


async function validarPdf(
    arquivo: File
): Promise<void> {

    if (!arquivo) {
        throw new Error(
            "Selecione um arquivo PDF."
        );
    }


    const extensao =
        arquivo.name
            .split(".")
            .pop()
            ?.toLowerCase();


    /*
     * Não confiamos no MIME informado pelo navegador.
     *
     * No Android alguns seletores de arquivos entregam PDFs
     * com MIME vazio ou application/octet-stream. O conteúdo
     * do arquivo é a fonte de verdade.
     */
    if (extensao !== "pdf") {
        throw new Error(
            "A apresentação deve ser um arquivo PDF."
        );
    }


    if (arquivo.size <= 0) {
        throw new Error(
            "O arquivo PDF está vazio."
        );
    }


    if (
        arquivo.size >
        TAMANHO_MAXIMO
    ) {
        throw new Error(
            "O PDF deve ter no máximo 50 MB."
        );
    }


    const bytes =
        new Uint8Array(
            await arquivo
                .slice(0, 1024)
                .arrayBuffer()
        );

    const assinatura = [
        0x25, // %
        0x50, // P
        0x44, // D
        0x46, // F
        0x2d, // -
    ];

    let pdfValido = false;

    for (
        let inicio = 0;
        inicio <=
        bytes.length -
        assinatura.length;
        inicio += 1
    ) {
        const corresponde =
            assinatura.every(
                (byte, indice) =>
                    bytes[
                        inicio + indice
                    ] === byte
            );

        if (corresponde) {
            pdfValido = true;
            break;
        }
    }

    if (!pdfValido) {
        throw new Error(
            "O arquivo selecionado não é um PDF válido."
        );
    }
}


async function validarAulaDaIgreja(
    aulaId: string,
    igrejaId: string
): Promise<void> {

    const igrejaDaAula =
        await LessonRepository
            .buscarIgrejaIdDaAula(
                aulaId
            );


    if (
        !igrejaDaAula ||
        igrejaDaAula !== igrejaId
    ) {
        throw new Error(
            "Aula não encontrada nesta igreja."
        );
    }
}


export class PresentationService {

    static async buscar(
        aulaId: string
    ): Promise<ApresentacaoAula | null> {

        return PresentationRepository
            .buscarPorAula(
                aulaId
            );
    }


    static async importar(arquivo:File,aulaId:string,igrejaId:string,_pessoaId:string|null):Promise<ApresentacaoAula>{
        await validarPdf(arquivo);
        await validarAulaDaIgreja(aulaId,igrejaId);
        return PresentationRepository.importarPdf(arquivo,aulaId);
    }

    static async gerarUrl(
        aulaId: string
    ): Promise<string> {

        const apresentacao =
            await PresentationRepository
                .buscarPorAula(
                    aulaId
                );


        if (!apresentacao) {
            throw new Error(
                "Esta aula não possui apresentação."
            );
        }


        const url =
    await PresentationRepository
        .gerarUrl(
            apresentacao.arquivo_path
        );

const separador =
    url.includes("?")
        ? "&"
        : "?";

return `${url}${separador}_v=${Date.now()}`;
    }
}
