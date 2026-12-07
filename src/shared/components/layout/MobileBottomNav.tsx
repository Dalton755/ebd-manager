import {
    BookOpen,
    ClipboardCheck,
    Home,
    History,
    Menu,
    Users,
} from "lucide-react";

import {
    useLocation,
    useNavigate,
} from "react-router-dom";

import {
    useAuth,
} from "@/modules/auth/hooks/useAuth";

import {
    temPermissao,
} from "@/shared/auth/permissions";

type Props = {
    onOpenMenu: () => void;
};

type Item = {
    label: string;
    to: string;
    icon: React.ElementType;
    ativo: (
        pathname: string
    ) => boolean;
};

export function MobileBottomNav({
    onOpenMenu,
}: Props) {

    const {
        pessoa,
    } =
        useAuth();

    const location =
        useLocation();

    const navigate =
        useNavigate();

    const perfil =
        pessoa?.perfil ===
        "PENDENTE"
            ? undefined
            : pessoa?.perfil;

    const itens: Item[] = [];

    const rotaInicio =
        perfil !== "PROFESSOR" && temPermissao(
            perfil,
            "VER_DASHBOARD"
        )
            ? "/"
            : "/inicio";

    itens.push({
        label:
            "Início",
        to:
            rotaInicio,
        icon:
            Home,
        ativo: (
            pathname
        ) =>
            rotaInicio === "/"
                ? pathname === "/"
                : pathname ===
                    "/inicio",
    });

    if (
        temPermissao(
            perfil,
            "VER_AULAS"
        ) ||
        temPermissao(
            perfil,
            "VER_MINHAS_AULAS"
        )
    ) {

        const minhasAulas =
            pessoa?.perfil ===
                "PROFESSOR" ||
            pessoa?.perfil ===
                "ALUNO";

        const rotaAulas =
            minhasAulas
                ? "/minhas-aulas"
                : "/aulas";

        itens.push({
            label:
                "Aulas",
            to:
                rotaAulas,
            icon:
                BookOpen,
            ativo: (
                pathname
            ) =>
                pathname.startsWith(
                    rotaAulas
                ) ||
                (
                    !minhasAulas &&
                    pathname.startsWith(
                        "/aulas/"
                    )
                ),
        });
    }

    if (
        temPermissao(
            perfil,
            "REGISTRAR_PRESENCA"
        )
    ) {

        itens.push({
            label:
                "Chamada",
            to:
                "/checkin",
            icon:
                ClipboardCheck,
            ativo: (
                pathname
            ) =>
                pathname ===
                "/checkin",
        });

    } else if (
        perfil === "ALUNO" && temPermissao(
            perfil,
            "FAZER_CHECKIN"
        )
    ) {

        itens.push({
            label:
                "Check-in",
            to:
                "/aluno/checkin",
            icon:
                ClipboardCheck,
            ativo: (
                pathname
            ) =>
                pathname ===
                "/aluno/checkin",
        });
    }

    if (
        temPermissao(
            perfil,
            "VER_PESSOAS"
        )
    ) {

        itens.push({
            label:
                "Pessoas",
            to:
                "/pessoas",
            icon:
                Users,
            ativo: (
                pathname
            ) =>
                pathname.startsWith(
                    "/pessoas"
                ),
        });
    }

    if (perfil === "ALUNO" && temPermissao(perfil, "VER_MINHAS_PRESENCAS")) {
        itens.push({label:"Presenças",to:"/minhas-presencas",icon:History,ativo:pathname=>pathname==="/minhas-presencas"});
    }

    return (
        <nav
            aria-label="Navegação principal"
            className="relative z-30 w-full shrink-0 border-t border-slate-200 bg-white px-1 pb-[max(0.35rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-4px_18px_rgba(15,23,42,0.06)] md:hidden"
        >
            <div className="mx-auto flex max-w-lg items-stretch justify-around">

                {itens
                    .slice(
                        0,
                        4
                    )
                    .map(
                        (
                            item
                        ) => {

                            const Icon =
                                item.icon;

                            const ativo =
                                item.ativo(
                                    location.pathname
                                );

                            return (
                                <button
                                    key={item.to}
                                    aria-current={ativo ? "page" : undefined}
                                    type="button"
                                    onClick={() =>
                                        navigate(
                                            item.to
                                        )
                                    }
                                    className={
                                        ativo
                                            ? "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl bg-blue-50 px-1 py-2 text-blue-700"
                                            : "flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-slate-500 transition active:bg-slate-100"
                                    }
                                >
                                    <Icon
                                        size={
                                            20
                                        }
                                        strokeWidth={
                                            ativo
                                                ? 2.4
                                                : 2
                                        }
                                    />

                                    <span className="max-w-full truncate text-[11px] font-semibold">
                                        {item.label}
                                    </span>
                                </button>
                            );
                        }
                    )}


                <button
                    type="button"
                    onClick={onOpenMenu}
                    aria-label="Abrir menu principal"
                    aria-haspopup="dialog"
                    className="flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl px-1 py-2 text-slate-500"
                >
                    <Menu
                        size={
                            20
                        }
                    />

                    <span className="text-[11px] font-semibold">
                        Menu
                    </span>
                </button>

            </div>
        </nav>
    );
}
