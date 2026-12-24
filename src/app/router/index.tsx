import { PlatformFinancePage } from "@/modules/apoio/pages/PlatformFinancePage";
import { NotificationCenterPage } from "@/modules/administration/pages/NotificationCenterPage";
import { PushSetupPage } from "@/modules/administration/pages/PushSetupPage";
import { BibleMetricsPage } from "@/modules/administration/pages/BibleMetricsPage";
import { ApoiarProjetoPage } from "@/modules/apoio/pages/ApoiarProjetoPage";
import {
    useEffect,
    useState,
} from "react";

import {
    createBrowserRouter,
    Navigate,
} from "react-router-dom";


import { MainLayout } from "../layouts/MainLayout";
import { DashboardPage } from "../../modules/dashboard/pages/DashboardPage";
import { LoginPage } from "../../modules/auth/pages/LoginPage";
import { ProtectedRoute } from "@/modules/auth/components/ProtectedRoute";
import { SubscriptionGuard } from "@/modules/auth/components/SubscriptionGuard";
import { PeoplePage } from "@/modules/people/pages/PeoplePage";
import { ResetPasswordPage } from "../../modules/auth/pages/ResetPasswordPage";
import { ChangeTemporaryPasswordPage } from "../../modules/auth/pages/ChangeTemporaryPasswordPage";
import { AttendancePage } from "../../modules/attendance/pages/AttendancePage";
import { AttendanceHistoryPage } from "../../modules/attendance/pages/AttendanceHistoryPage";
import { StudentCheckinPage } from "../../modules/student/pages/StudentCheckinPage";
import { AttendanceRecordsPage } from "@/modules/reports/pages/AttendanceRecordsPage";
import { RegisterPage } from "../../modules/auth/pages/RegisterPage";
import { PendingApprovalPage } from "../../modules/auth/pages/PendingApprovalPage";
import { UserApprovalPage } from "@/modules/administration/pages/UserApprovalPage";
import { ChurchCustomizationPage } from "@/modules/administration/pages/ChurchCustomizationPage";
import { CheckinConfigurationPage } from "@/modules/administration/pages/CheckinConfigurationPage";
import { TrimestersPage } from "@/modules/lessons/pages/TrimestersPage";
import { LessonsPage } from "@/modules/lessons/pages/LessonsPage";
import { ClassLessonsPage } from "@/modules/lessons/pages/ClassLessonsPage";
import { ClassesPage } from "@/modules/classes/pages/ClassesPage";
import { ClassroomPage } from "@/modules/classroom/pages/ClassroomPage";
import { PermissionRoute } from "@/modules/auth/components/PermissionRoute";
import { PlanGuard } from "@/modules/auth/components/PlanGuard";
import { PasswordRecoveryRequestsPage } from "@/modules/password-recovery/pages/PasswordRecoveryRequestsPage";
import { FinancePage } from "@/modules/finance/pages/FinancePage";
import { HomePage } from "@/modules/home/pages/HomePage";
import { StudentAttendancePage } from "@/modules/student/pages/StudentAttendancePage";
import { MeusDadosPage } from "@/modules/student/pages/MeusDadosPage";
import { MinhasAulasPage } from "../../modules/lessons/pages/MinhasAulasPage";
import { PresentationPage } from "@/modules/lessons/pages/PresentationPage";
import { useAuth } from "@/modules/auth/hooks/useAuth";
import { PlatformAdminPage } from "@/modules/platform-admin/pages/PlatformAdminPage";
import { IgrejasPage } from "@/modules/platform-admin/pages/IgrejasPage";
import { RecursosPage } from "@/modules/platform-admin/pages/RecursosPage";
import { StudentCheckinService } from "@/modules/student/services/StudentCheckinService";
import { DemoRegistrationPage } from "@/modules/demo/pages/DemoRegistrationPage";
import { DemoHomePage } from "@/modules/demo/pages/DemoHomePage";
import { AdhesionPage } from "@/modules/demo/pages/AdhesionPage";
import { TermsOfUsePage } from "@/modules/legal/pages/TermsOfUsePage";
import { PrivacyPolicyPage } from "@/modules/legal/pages/PrivacyPolicyPage";
import { LgpdPage } from "@/modules/legal/pages/LgpdPage";
import { JoinClassPage } from "@/modules/class-access/pages/JoinClassPage";
import { AssessmentsHomePage } from "@/modules/assessments/pages/AssessmentsHomePage";
import { AssessmentListPage } from "@/modules/assessments/pages/AssessmentListPage";
import { AssessmentFormPage } from "@/modules/assessments/pages/AssessmentFormPage";
import { AssessmentPublishPage } from "@/modules/assessments/pages/AssessmentPublishPage";
import { GradingDashboardPage } from "@/modules/assessments/pages/GradingDashboardPage";
import { GradingAttemptPage } from "@/modules/assessments/pages/GradingAttemptPage";
import { AnalyticsClassesPage, AnalyticsDashboardPage, AnalyticsQuestionsPage, AnalyticsStudentsPage, StudentProfilePage } from "@/modules/assessments/pages/AnalyticsPages";
import { RankingPage } from "@/modules/assessments/pages/RankingPage";
import { AutomationsPage } from "@/modules/assessments/pages/AutomationsPage";
import { MyNotificationsPage, NotificationPreferencesPage } from "@/modules/notifications/pages/NotificationPages";
import { AssessmentResultsPage } from "@/modules/assessments/pages/AssessmentResultsPage";
import { StudentResultPage, StudentResultsListPage } from "@/modules/assessments/pages/StudentResultsPages";
import { AssessmentDetailPage } from "@/modules/assessments/pages/AssessmentDetailPage";
import { QuestionBankPage } from "@/modules/assessments/pages/QuestionBankPage";
import { QuestionEditorPage } from "@/modules/assessments/pages/QuestionEditorPage";
import { AssessmentPreviewPage } from "@/modules/assessments/pages/AssessmentPreviewPage";
import { ImportWizardPage } from "@/modules/assessments/pages/ImportWizardPage";
import { ImportHistoryPage } from "@/modules/assessments/pages/ImportHistoryPage";


function RotaInicial() {

    const {
        pessoa,
        modoDemo,
    } = useAuth();


    const [
        destinoAluno,
        setDestinoAluno,
    ] =
        useState<string | null>(
            null
        );


    const [
        verificandoAluno,
        setVerificandoAluno,
    ] =
        useState(false);


    useEffect(() => {

        let cancelado = false;


        async function verificarAluno() {

            if (
                pessoa?.perfil !==
                "ALUNO"
            ) {
                return;
            }


            if (
                !pessoa.id ||
                !pessoa.igreja_id ||
                !pessoa.classe_id
            ) {

                if (!cancelado) {
                    setDestinoAluno(
                        "/inicio"
                    );
                }

                return;
            }


            try {

                setVerificandoAluno(
                    true
                );


                const situacao =
                    await StudentCheckinService
                        .buscarSituacaoAulaHoje(
                            pessoa.id,
                            pessoa.igreja_id,
                            pessoa.classe_id
                        );


                if (cancelado) {
                    return;
                }


                /*
                 * Se já existe presença nesta aula,
                 * leva diretamente para a aula e
                 * destaca o material.
                 */
                if (
                    situacao.aula &&
                    situacao.presencaRegistrada
                ) {

                    setDestinoAluno(
                        `/minhas-aulas?aula=${situacao.aula.id}&material=1`
                    );

                    return;
                }


                /*
                 * Se ainda não registrou presença
                 * e a janela está aberta,
                 * leva diretamente ao check-in.
                 */
                if (
                    situacao.aula &&
                    situacao.checkinDisponivel
                ) {

                    setDestinoAluno(
                        "/aluno/checkin"
                    );

                    return;
                }


                /*
                 * Fora da janela de check-in,
                 * mantém a página inicial normal.
                 */
                setDestinoAluno(
                    "/inicio"
                );

            } catch (error) {

                console.error(
                    "Erro ao definir rota inicial do aluno:",
                    error
                );


                if (!cancelado) {

                    setDestinoAluno(
                        "/inicio"
                    );

                }

            } finally {

                if (!cancelado) {

                    setVerificandoAluno(
                        false
                    );

                }

            }

        }


        verificarAluno();


        return () => {

            cancelado = true;

        };

    }, [
        pessoa?.id,
        pessoa?.perfil,
        pessoa?.igreja_id,
        pessoa?.classe_id,
    ]);


    if (modoDemo) {

        return (
            <DemoHomePage />
        );
    }


    /*
     * PROFESSOR
     */
    if (
        pessoa?.perfil ===
        "PROFESSOR"
    ) {

        return (
            <Navigate
                to="/inicio"
                replace
            />
        );

    }


    /*
     * ALUNO
     */
    if (
        pessoa?.perfil ===
        "ALUNO"
    ) {

        if (
            verificandoAluno ||
            !destinoAluno
        ) {

            return (
                <div className="flex min-h-[60vh] items-center justify-center">

                    <div className="text-center">

                        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" />

                        <p className="mt-4 text-sm font-medium text-slate-500">
                            Verificando sua aula...
                        </p>

                    </div>

                </div>
            );

        }


        return (
            <Navigate
                to={destinoAluno}
                replace
            />
        );

    }


    /*
     * DEMAIS PERFIS
     */
    return (
        <PermissionRoute
            permission="VER_DASHBOARD"
        >
            <DashboardPage />
        </PermissionRoute>
    );
}

export const router = createBrowserRouter([
    {
        path: "/configurar-push.html",
        element: <Navigate to="/administracao/configurar-push" replace />,
    },
    {
        path: "/login",
        element: <LoginPage />,
    },

    {
        path: "/entrar-classe",
        element: <JoinClassPage />,
    },

    {
        path: "/cadastro",
        element: <RegisterPage />,
    },

    {
        path: "/cadastro-igreja",
        element: <DemoRegistrationPage />,
    },

    {
        path: "/demo",
        element: <DemoRegistrationPage />,
    },

    {
        path: "/termos-de-uso",
        element: <TermsOfUsePage />,
    },

    {
        path: "/privacidade",
        element: <PrivacyPolicyPage />,
    },

    {
        path: "/lgpd",
        element: <LgpdPage />,
    },

    {
        path: "/adesao",
        element: (
            <ProtectedRoute>
                <AdhesionPage />
            </ProtectedRoute>
        ),
    },

    {
        path: "/register",
        element: <RegisterPage />,
    },

    {
        path: "/aguardando-aprovacao",
        element: <PendingApprovalPage />,
    },

    {
        path: "/reset-password",
        element: <ResetPasswordPage />,
    },

    {
        path: "/alterar-senha",
        element: <ChangeTemporaryPasswordPage />,
    },

    {
        path: "/assinatura-expirada",
        element: <Navigate to="/" replace />,
    },

    {
        path: "/",
        element: (
            <ProtectedRoute>
                <SubscriptionGuard>
                    <MainLayout />
                </SubscriptionGuard>
            </ProtectedRoute>
        ),
        children: [

            {
                path: "administracao/configuracao-checkin",
                element: (
                    <PermissionRoute
                        permission="GERENCIAR_CONFIGURACAO_CHECKIN"
                    >
                        <PlanGuard recurso="CHECKIN_LOCALIZACAO">
                            <CheckinConfigurationPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "administracao/personalizacao",
                element: (
                    <ChurchCustomizationPage />
                ),
            },

            {
                path: "administracao/plataforma",
                element: <PlatformAdminPage />,
            },

            {
                path: "administracao/plataforma/igrejas",
                element: <IgrejasPage />,
            },

            {
                path: "planos",
                element: <Navigate to="/apoiar" replace />,
            },

            {
                path: "administracao/plataforma/assinaturas",
                element: <Navigate to="/administracao/plataforma" replace />,
            },

            {
                path: "administracao/plataforma/planos",
                element: <Navigate to="/administracao/plataforma" replace />,
            },

            {
                path: "administracao/plataforma/recursos",
                element: <RecursosPage />,
            },

            {
                path: "administracao/contribuicoes",
                element: <PlatformFinancePage />,
            },
            {
                path: "apoiar",
                element: <ApoiarProjetoPage />,
            },

            {
                path: "inicio",
                element: <HomePage />,
            },

            {
                path: "minhas-aulas",
                element: (
                    <PermissionRoute
                        permission="VER_MINHAS_AULAS"
                    >
                        <MinhasAulasPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "minhas-aulas/:aulaId/apresentacao",
                element: (
                    <PermissionRoute
                        permission="VER_MINHAS_AULAS"
                    >
                        <PlanGuard recurso="APRESENTACOES_PDF">
                            <PresentationPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "minhas-aulas/:aulaId/editar-apresentacao",
                element: (
                    <PermissionRoute
                        permission="EDITAR_APRESENTACAO"
                    >
                        <PlanGuard recurso="APRESENTACOES_PDF">
                            <PresentationPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },


            {
                index: true,
                element: <RotaInicial />,
            },

            {
                path: "pessoas",
                element: (
                    <PermissionRoute
                        permission="VER_PESSOAS"
                    >
                        <PlanGuard recurso="PESSOAS">
                            <PeoplePage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "classes",
                element: (
                    <PermissionRoute
                        permission="VER_CLASSES"
                    >
                        <PlanGuard recurso="CLASSES">
                            <ClassesPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "sala-de-aula",
                element: (
                    <PermissionRoute
                        permission="VER_SALA_AULA"
                    >
                        <ClassroomPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "financeiro",
                element: (
                    <PermissionRoute
                        permissions={[
                            "VER_FINANCEIRO",
                            "GERENCIAR_FINANCEIRO",
                        ]}
                    >
                        <PlanGuard
                            recurso="FINANCEIRO"
                            
                        >
                            <FinancePage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "checkin",
                element: (
                    <PermissionRoute
                        permission="REGISTRAR_PRESENCA"
                    >
                        <AttendancePage />
                    </PermissionRoute>
                ),
            },

            {
                path: "presencas",
                element: (
                    <PermissionRoute
                        permission="VER_PRESENCAS"
                    >
                        <AttendanceHistoryPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "aluno/checkin",
                element: (
                    <PermissionRoute
                        permission="FAZER_CHECKIN"
                    >
                        <StudentCheckinPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "minhas-presencas",
                element: (
                    <PermissionRoute
                        permission="VER_MINHAS_PRESENCAS"
                    >
                        <StudentAttendancePage />
                    </PermissionRoute>
                ),
            },

            {
                path: "meus-dados",
                element: (
                    <PermissionRoute
                        permission="VER_MINHAS_AULAS"
                    >
                        <MeusDadosPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "/meu-plano",
                element: <Navigate to="/apoiar" replace />,
            },

            {
                path: "relatorios/presencas",
                element: (
                    <PermissionRoute permission="VER_PRESENCAS">
                        <PlanGuard recurso="RELATORIOS">
                            <AttendanceRecordsPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "avaliacoes",
                element: <PermissionRoute permission="VER_AVALIACOES"><AssessmentsHomePage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/nova",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AssessmentFormPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/importar",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><ImportWizardPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/importacoes",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><ImportHistoryPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/lista/:secao",
                element: <PermissionRoute permission="VER_AVALIACOES"><AssessmentListPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/editar",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AssessmentFormPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/publicar",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AssessmentPublishPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/correcoes",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><GradingDashboardPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/correcoes/:tid",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><GradingAttemptPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/analises",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AnalyticsDashboardPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/analises/classes",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AnalyticsClassesPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/analises/alunos",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AnalyticsStudentsPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/analises/alunos/:id",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><StudentProfilePage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/analises/questoes",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AnalyticsQuestionsPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/automacoes",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AutomationsPage /></PermissionRoute>,
            },
            {
                path: "notificacoes",
                element: <MyNotificationsPage />,
            },
            {
                path: "notificacoes/preferencias",
                element: <NotificationPreferencesPage />,
            },
            {
                path: "avaliacoes/ranking",
                element: <PermissionRoute permission="VER_AVALIACOES"><RankingPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/resultados",
                element: <PermissionRoute permission="VER_AVALIACOES"><StudentResultsListPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/resultados",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AssessmentResultsPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/resultado",
                element: <PermissionRoute permission="VER_AVALIACOES"><StudentResultPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id",
                element: <PermissionRoute permission="VER_AVALIACOES"><AssessmentDetailPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/banco",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><QuestionBankPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/banco/nova",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><QuestionEditorPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/banco/:qid",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><QuestionEditorPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/questoes/nova",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><QuestionEditorPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/questoes/:qid",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><QuestionEditorPage /></PermissionRoute>,
            },
            {
                path: "avaliacoes/:id/previa",
                element: <PermissionRoute permission="GERENCIAR_AVALIACOES"><AssessmentPreviewPage /></PermissionRoute>,
            },
            {
                path: "administracao/notificacoes",
                element: <NotificationCenterPage />,
            },
            {
                path: "administracao/configurar-push",
                element: <PushSetupPage />,
            },
            {
                path: "administracao/consumo-biblico",
                element: <BibleMetricsPage />,
            },
            {
                path: "administracao/aprovacoes",
                element: (
                    <PermissionRoute
                        permission="APROVAR_USUARIOS"
                    >
                        <UserApprovalPage />
                    </PermissionRoute>
                ),
            },

            {
                path: "administracao/solicitacoes-senha",
                element: (
                    <PermissionRoute
                        permission="APROVAR_USUARIOS"
                    >
                        <PlanGuard recurso="SOLICITACOES_SENHA">
                            <PasswordRecoveryRequestsPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },



            {
                path: "aulas",
                element: (
                    <PermissionRoute
                        permissions={[
                            "VER_AULAS",
                            "VER_MINHAS_AULAS",
                        ]}
                    >
                        <PlanGuard recurso="TRIMESTRES">
                            <TrimestersPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "aulas/:trimestreId/classe/:classeId",
                element: (
                    <PermissionRoute
                        permissions={[
                            "VER_AULAS",
                            "VER_MINHAS_AULAS",
                        ]}
                    >
                        <PlanGuard recurso="AULAS">
                            <ClassLessonsPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },

            {
                path: "aulas/:trimestreId",
                element: (
                    <PermissionRoute
                        permissions={[
                            "VER_AULAS",
                            "VER_MINHAS_AULAS",
                        ]}
                    >
                        <PlanGuard recurso="AULAS">
                            <LessonsPage />
                        </PlanGuard>
                    </PermissionRoute>
                ),
            },


        ],
    },
]);