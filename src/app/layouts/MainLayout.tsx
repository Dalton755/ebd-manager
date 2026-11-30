import {
    useEffect,
    useRef,
    useState,
} from "react";

import {
    Outlet,
    useLocation,
    useNavigate,
} from "react-router-dom";
import { X } from "lucide-react";

import { Sidebar } from "@/shared/components/layout/Sidebar";
import { Header } from "@/shared/components/layout/Header";
import { MobileBottomNav } from "@/shared/components/layout/MobileBottomNav";
import marcaDagua from "@/assets/marca-dagua.png";

import {
    useAuth,
} from "@/modules/auth/hooks/useAuth";

import {
    temPermissao,
} from "@/shared/auth/permissions";

import {
    OnboardingService,
} from "@/modules/onboarding/services/OnboardingService";

import {
    DemoBanner,
} from "@/modules/demo/components/DemoBanner";



export function MainLayout() {

    const [
        menuOpen,
        setMenuOpen,
    ] =
        useState(false);


    const {
        pessoa,
        modoDemo,
    } =
        useAuth();


    const navigate =
        useNavigate();

    const location =
        useLocation();

    const mainRef =
        useRef<HTMLElement | null>(
            null
        );


    /*
     * Impede que a checagem seja
     * executada várias vezes durante
     * a mesma montagem do layout.
     */
    const onboardingVerificado =
        useRef<string | null>(
            null
        );


    /*
     * Guarda a posição de cada tela durante a sessão.
     * Se o Android descarregar e recriar a aba, o usuário
     * volta praticamente ao mesmo ponto em que estava.
     */
    useEffect(() => {

        const elemento =
            mainRef.current;

        if (!elemento) {
            return;
        }

        const chave =
            `ebd_scroll:${location.pathname}${location.search}`;

        const posicaoSalva =
            Number(
                window.sessionStorage
                    .getItem(
                        chave
                    ) ??
                "0"
            );

        const frame =
            window.requestAnimationFrame(
                () => {

                    elemento.scrollTo({
                        top:
                            Number.isFinite(
                                posicaoSalva
                            )
                                ? posicaoSalva
                                : 0,

                        behavior:
                            "auto",
                    });
                }
            );

        const salvar =
            () => {

                window.sessionStorage
                    .setItem(
                        chave,
                        String(
                            elemento.scrollTop
                        )
                    );
            };

        elemento.addEventListener(
            "scroll",
            salvar,
            {
                passive:
                    true,
            }
        );

        return () => {

            window.cancelAnimationFrame(
                frame
            );

            salvar();

            elemento.removeEventListener(
                "scroll",
                salvar
            );
        };

    }, [
        location.pathname,
        location.search,
    ]);


    useEffect(() => {

        async function verificarPrimeiroAcesso() {

            if (
                !pessoa?.id ||
                modoDemo
            ) {
                return;
            }


            /*
             * Já verificamos esse usuário
             * nesta sessão do layout.
             */
            if (
                onboardingVerificado.current ===
                pessoa.id
            ) {
                return;
            }


            onboardingVerificado.current =
                pessoa.id;


            /*
             * Usuários pendentes não entram
             * no fluxo administrativo.
             */
            if (
                pessoa.perfil ===
                "PENDENTE"
            ) {
                return;
            }


            const podeGerenciarPessoas =
                temPermissao(
                    pessoa.perfil,
                    "GERENCIAR_PESSOAS"
                );


            /*
             * Aluno, professor ou outro
             * usuário sem essa permissão
             * não recebe este onboarding.
             */
            if (
                !podeGerenciarPessoas
            ) {
                return;
            }


            try {

                const deveExibir =
                    await OnboardingService
                        .deveExibir(
                            pessoa.id,
                            "PESSOAS",
                            1
                        );


                if (
                    deveExibir
                ) {

                    navigate(
                        "/pessoas",
                        {
                            replace:
                                true,
                        }
                    );

                }


            } catch (error) {

                /*
                 * Uma falha no tutorial jamais
                 * deve impedir o usuário de
                 * utilizar o EBD Manager.
                 */
                console.error(
                    "[ONBOARDING] Erro ao verificar primeiro acesso:",
                    error
                );

            }

        }


        void verificarPrimeiroAcesso();

    }, [
        pessoa?.id,
        pessoa?.perfil,
        modoDemo,
        navigate,
    ]);

    useEffect(() => {
        setMenuOpen(false);
    }, [location.pathname, location.search]);

    useEffect(() => {
        if (!menuOpen) return;
        const close = (event: KeyboardEvent) => {
            if (event.key === "Escape") setMenuOpen(false);
        };
        window.addEventListener("keydown", close);
        return () => window.removeEventListener("keydown", close);
    }, [menuOpen]);

    const previewUx =
        window.location.hostname.includes(
            "git-feat-mobile-ux-premium"
        );

    return (
        <div className="fixed inset-x-0 top-0 flex h-dvh min-h-0 w-full overflow-hidden bg-slate-50">

            {previewUx && (
                <div className="fixed right-3 top-3 z-[200] rounded-full bg-fuchsia-600 px-3 py-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-white shadow-xl">
                    Preview UX
                </div>
            )}
            {/* Sidebar desktop */}
            <aside className="hidden min-h-0 w-64 shrink-0 border-r border-slate-200 bg-white p-3 md:flex">
                <Sidebar />
            </aside>

            {/* Fundo escuro do menu mobile */}
            {menuOpen && (
                <button
                    type="button"
                    aria-label="Fechar menu"
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 z-[65] bg-slate-950/40 md:hidden"
                />
            )}

            {/* Único menu móvel: aberto exclusivamente pela barra inferior. */}
            {menuOpen && (
                <aside role="dialog" aria-modal="true" aria-label="Menu principal"
                    className="fixed inset-y-0 left-0 z-[70] flex h-dvh min-h-0 w-[min(20rem,90vw)] flex-col overflow-hidden border-r border-slate-200 bg-white px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-xl md:hidden">
                    <div className="flex shrink-0 items-center justify-between border-b border-slate-100 px-3 py-2">
                        <span className="text-sm font-bold text-slate-800">Menu</span>
                        <button type="button" onClick={() => setMenuOpen(false)} className="rounded-lg p-2 hover:bg-slate-100" aria-label="Fechar menu" autoFocus>
                            <X size={22} />
                        </button>
                    </div>
                    <Sidebar onNavigate={() => setMenuOpen(false)} />
                </aside>
            )}

            {/* Área principal */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <Header />

                <main
                    ref={
                        mainRef
                    }
                    className="ebd-main-scroll relative min-h-0 min-w-0 flex-1 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-y-contain bg-[#f7f9fc]"
                >

                    {/* MARCA D'ÁGUA */}
                    <div
                        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
                        aria-hidden="true"
                    >
                        <img
                            src={marcaDagua}
                            alt=""
                            className="w-[88%] max-w-[1050px] opacity-[0.16]"
                        />
                    </div>

                    {/* CONTEÚDO */}
                    <div className="ebd-app-content relative z-10 mx-auto w-full max-w-[1540px] p-3 sm:p-4 md:p-5 md:pb-6 lg:p-6">
                        {modoDemo && (
                            <DemoBanner />
                        )}

                        <div className={modoDemo ? "mt-3" : ""}>
                            <Outlet />
                        </div>
                    </div>

                </main>

                <MobileBottomNav
                    onOpenMenu={() =>
                        setMenuOpen(
                            true
                        )
                    }
                />


            </div>
        </div>
    );
}