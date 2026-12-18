import { FinanceNavLink } from "@/modules/apoio/components/FinanceNavLink";
import { NavLink } from "react-router-dom";


import {
    Home,
    LayoutDashboard,
    Users,
    GraduationCap,
    BookOpen,
    ClipboardCheck,
    History,
    UserCog,
    UserRound,
    MapPin,
    KeyRound,
    Wallet,
    Settings,
    Building2,
    HeartHandshake,
    Activity,
    Bell,
    Award,
} from "lucide-react";

import { useAuth } from "@/modules/auth/hooks/useAuth";

import { PlanGuard } from "@/modules/auth/components/PlanGuard";

import {
    temPermissao,
    type Permissao,
} from "@/shared/auth/permissions";

type MenuItemProps = {
    to: string;
    icon: React.ElementType;
    label: string;
    permission: Permissao;
    end?: boolean;
    onNavigate?: () => void;
};

type SidebarProps = {
    onNavigate?: () => void;
};

export function Sidebar({
    onNavigate,
}: SidebarProps) {

    const {
        pessoa,
        isSuperAdmin,
        igrejaNome,
        igrejaLogoUrl,
        plano,
    } = useAuth();

    function temAcesso(
        permissao: Permissao
    ) {
        if (
            !pessoa ||
            pessoa.perfil === "PENDENTE"
        ) {
            return false;
        }

        return temPermissao(
            pessoa.perfil,
            permissao
        );
    }

    function MenuItem({
        to,
        icon: Icon,
        label,
        permission,
        end = false,
        onNavigate,
    }: MenuItemProps) {

        if (!temAcesso(permission)) {
            return null;
        }

        return (
            <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                    `block rounded-md px-3 py-2 transition ${isActive
                        ? "bg-blue-50 font-semibold text-blue-800"
                        : "text-slate-700 hover:bg-slate-50 hover:text-blue-700"
                    }`
                }
            >
                <div className="flex items-center gap-3">
                    <Icon size={18} />
                    <span>{label}</span>
                </div>
            </NavLink>
        );
    }

    const temMenuAdministrativo =
        temAcesso("VER_DASHBOARD") ||
        temAcesso("VER_PESSOAS") ||
        temAcesso("GERENCIAR_CLASSES") ||
        temAcesso("VER_CLASSES") ||
        temAcesso("VER_SALA_AULA") ||
        temAcesso("GERENCIAR_AULAS") ||
        temAcesso("VER_AULAS");

    const temMenuPresencas =
        temAcesso("REGISTRAR_PRESENCA") ||
        temAcesso("VER_PRESENCAS");

    const temMenuAluno =
        temAcesso("VER_MINHAS_AULAS") ||
        temAcesso("FAZER_CHECKIN") ||
        temAcesso("VER_MINHAS_PRESENCAS");

    return (
        <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-white">

            <div className="shrink-0 flex justify-center px-3 py-2">

                {plano?.plano?.nome === "Igreja" && igrejaLogoUrl ? (
                    <img
                        src={igrejaLogoUrl}
                        alt={igrejaNome ?? "Igreja"}
                        className="h-auto w-full max-w-[140px] max-h-[76px] object-contain"
                    />
                ) : (
                    <img
                        src="/logo-ebd-manager.png"
                        alt="EBD Manager"
                        className="h-auto max-h-[76px] w-full max-w-[140px] object-contain"
                    />
                )}

            </div>

            <nav className="min-h-0 flex-1 overflow-y-auto overscroll-contain space-y-1 px-1 pb-3">

                {pessoa?.perfil === "ALUNO" || pessoa?.perfil === "PROFESSOR" ? (
                    <MenuItem to="/inicio" end icon={Home} label="Início" permission="VER_MINHAS_AULAS" onNavigate={onNavigate} />
                ) : null}
                {/* MENU ADMINISTRATIVO */}

                {temMenuAdministrativo && (
                    <>
                        {pessoa?.perfil !== "PROFESSOR" && <MenuItem
                            to="/"
                            end
                            icon={LayoutDashboard}
                            label="Dashboard"
                            permission="VER_DASHBOARD"
                            onNavigate={onNavigate}
                        />}

                        <MenuItem
                            to="/pessoas"
                            icon={Users}
                            label="Pessoas"
                            permission="VER_PESSOAS"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/classes"
                            icon={GraduationCap}
                            label="Classes"
                            permission="VER_CLASSES"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/sala-de-aula"
                            icon={GraduationCap}
                            label="Sala de aula"
                            permission="VER_SALA_AULA"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/aulas"
                            icon={BookOpen}
                            label="Aulas"
                            permission="VER_AULAS"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/avaliacoes"
                            icon={Award}
                            label="Avaliações"
                            permission="GERENCIAR_AVALIACOES"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/financeiro"
                            icon={Wallet}
                            label="Financeiro"
                            permission="VER_FINANCEIRO"
                            onNavigate={onNavigate}
                        />
                    </>
                )}

                {/* PRESENÇAS */}

                {temMenuPresencas && (
                    <>
                        {temMenuAdministrativo && (
                            <div className="my-4 border-t border-[#E8DFD1]" />
                        )}

                        <MenuItem
                            to="/checkin"
                            icon={ClipboardCheck}
                            label="Registrar presença"
                            permission="REGISTRAR_PRESENCA"
                            onNavigate={onNavigate}
                        />

                        <MenuItem
                            to="/presencas"
                            icon={History}
                            label="Histórico de presenças"
                            permission="VER_PRESENCAS"
                            onNavigate={onNavigate}
                        />
                    </>
                )}

                {/* ADMINISTRAÇÃO */}

                {temAcesso("APROVAR_USUARIOS") && (
                    <>
                        <div className="my-4 border-t border-[#E8DFD1]" />

                        {pessoa?.perfil === "ADMIN" && <MenuItem
                            to="/administracao/aprovacoes"
                            icon={UserCog}
                            label="Autorização"
                            permission="APROVAR_USUARIOS"
                            onNavigate={onNavigate}
                        />}

                        {pessoa?.perfil === "ADMIN" && <MenuItem to="/administracao/notificacoes" icon={Bell} label="Central de Notificações" permission="APROVAR_USUARIOS" onNavigate={onNavigate} />}
                        {pessoa?.perfil === "ADMIN" && <MenuItem
                            to="/administracao/consumo-biblico"
                            icon={Activity}
                            label="Consumo bíblico"
                            permission="APROVAR_USUARIOS"
                            onNavigate={onNavigate}
                        />}

                        <PlanGuard recurso="SOLICITACOES_SENHA">
                            <MenuItem
                                to="/administracao/solicitacoes-senha"
                                icon={KeyRound}
                                label="Solicitações de senha"
                                permission="APROVAR_USUARIOS"
                                onNavigate={onNavigate}
                            />
                        </PlanGuard>
                    </>
                )}

                {/* PERSONALIZAÇÃO DA IGREJA */}

                {plano?.plano?.nome === "Igreja" && (
                    <>
                        <div className="my-4 border-t border-[#E8DFD1]" />

                        <MenuItem
                            to="/administracao/personalizacao"
                            icon={Building2}
                            label="Personalização"
                            permission="GERENCIAR_PERSONALIZACAO_IGREJA"
                            onNavigate={onNavigate}
                        />
                    </>
                )}

                {/* CONFIGURAÇÃO DO CHECK-IN */}

                {temAcesso("GERENCIAR_CONFIGURACAO_CHECKIN") && (
                    <>
                        <div className="my-4 border-t border-[#E8DFD1]" />

                        <PlanGuard recurso="CHECKIN_LOCALIZACAO">

                            <MenuItem
                                to="/administracao/configuracao-checkin"
                                icon={MapPin}
                                label="Configuração do check-in"
                                permission="GERENCIAR_CONFIGURACAO_CHECKIN"
                                onNavigate={onNavigate}
                            />

                        </PlanGuard>
                    </>
                )}

                {/* ÁREA DO ALUNO */}

                {temMenuAluno && (
                    <>
                        <MenuItem
                            to="/minhas-aulas"
                            icon={BookOpen}
                            label="Minhas aulas"
                            permission="VER_MINHAS_AULAS"
                            onNavigate={onNavigate}
                        />

                        {pessoa?.perfil === "ALUNO" && <MenuItem
                            to="/aluno/checkin"
                            icon={MapPin}
                            label="Check-in"
                            permission="FAZER_CHECKIN"
                            onNavigate={onNavigate}
                        />}

                        {pessoa?.perfil === "ALUNO" && <MenuItem
                            to="/avaliacoes"
                            icon={Award}
                            label="Avaliações"
                            permission="VER_AVALIACOES"
                            onNavigate={onNavigate}
                        />}

                        <MenuItem
                            to="/minhas-presencas"
                            icon={History}
                            label="Minhas presenças"
                            permission="VER_MINHAS_PRESENCAS"
                            onNavigate={onNavigate}
                        />

                        <div className="my-4 border-t border-[#E8DFD1]" />

                        <NavLink
                            to="/meus-dados"
                            onClick={() => onNavigate?.()}
                            className={({ isActive }) =>
                                `block rounded-md px-3 py-2 transition ${isActive
                                    ? "bg-blue-50 font-semibold text-blue-800"
                                    : "text-slate-700 hover:bg-[#F0E9DE] hover:text-blue-700"
                                }`
                            }
                        >

                            <div className="flex items-center gap-3">
                                <UserRound size={18} />
                                <span>Meus dados</span>
                            </div>
                        </NavLink>
                    </>
                )}

                {/* ADMINISTRAÇÃO DA PLATAFORMA */}

                {isSuperAdmin && (
                    <>
                        <div className="my-4 border-t border-[#E8DFD1]" />

                        <NavLink
                            to="/administracao/plataforma"
                            onClick={() => onNavigate?.()}
                            className={({ isActive }) =>
                                `block rounded-md px-3 py-2 transition ${isActive
                                    ? "bg-slate-100 font-semibold text-slate-900"
                                    : "text-slate-700 hover:bg-slate-50 hover:text-slate-900"
                                }`
                            }
                        >
                            <div className="flex items-center gap-3">
                                <Settings size={18} />
                                <span>Administração da plataforma</span>
                            </div>
                        </NavLink>
                    </>
                )}

            <FinanceNavLink onNavigate={onNavigate} />
            </nav>
            <div className="shrink-0 border-t border-slate-200 p-2">
                {pessoa && pessoa.perfil !== "PENDENTE" && (
                    <NavLink to="/apoiar" onClick={onNavigate}
                        className={({isActive}) => "flex min-h-11 items-center gap-3 rounded-xl border border-amber-200 px-3 py-2.5 text-sm font-bold text-amber-900 " + (isActive ? "bg-amber-100" : "bg-amber-50 hover:bg-amber-100")}>
                        <HeartHandshake size={20} className="shrink-0 text-amber-700" />
                        <span>Apoie este projeto<span className="block text-[11px] font-normal text-amber-800">Contribuição voluntária</span></span>
                    </NavLink>
                )}
            </div>

        </div>
    );
}