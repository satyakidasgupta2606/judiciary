import { createBrowserRouter, RouterProvider } from "react-router";
import { Notice } from "@/shared/components/Notice";
import { SnackbarProvider } from "@/shared/components/SnackbarProvider";
import { AuthProvider } from "@/features/auth/components/AuthProvider";
import { LoginPage } from "@/features/auth/components/LoginPage";
import { RequireAuth } from "@/features/auth/components/RequireAuth";
import { CaseDetailsPage } from "@/features/cases/components/CaseDetailsPage";
import { CaseLayout } from "@/features/cases/components/CaseLayout";
import { CasesPage } from "@/features/cases/components/CasesPage";
import { NewCasePage } from "@/features/cases/components/NewCasePage";
import { AppShell } from "@/features/layout/components/AppShell";
import { PreferencesProvider } from "@/features/preferences/components/PreferencesProvider";

// Case sections load on demand (keeps the first load small).
const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    // The hearing page: sign-in needed (any account); the server lets in the hearing's bench and
    // advocates by email. Outside the app shell, which is for the court's own staff.
    path: "/join/:token",
    lazy: async () => {
      const { JoinPage } = await import("@/features/join/components/JoinPage");
      return {
        Component: () => (
          <RequireAuth>
            <PreferencesProvider>
              <JoinPage />
            </PreferencesProvider>
          </RequireAuth>
        ),
      };
    },
  },
  {
    // A witness's page in a cross-examination: opened from the link the Lead Judge sent, with
    // no sign-in (the link is the key; it works only while that cross-examination runs).
    path: "/witness/:token",
    lazy: async () => ({
      Component: (await import("@/features/witness-link/components/WitnessPage")).WitnessPage,
    }),
  },
  {
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <CasesPage /> },
      { path: "cases/new", element: <NewCasePage /> },
      {
        // Case -> New Writ Petition: by default for a new case (Create Petition saves it).
        path: "writ-petition",
        lazy: async () => ({
          Component: (await import("@/features/writ-petitions/components/WritPetitionPage"))
            .NewWritPetitionPage,
        }),
      },
      {
        path: "cases/:caseId",
        element: <CaseLayout />,
        children: [
          { index: true, element: <CaseDetailsPage /> },
          {
            path: "proceedings",
            lazy: async () => ({
              Component: (await import("@/features/proceedings/components/ProceedingsPage")).ProceedingsPage,
            }),
          },
          {
            path: "documents",
            lazy: async () => ({
              Component: (await import("@/features/documents/components/DocumentsPage")).DocumentsPage,
            }),
          },
          {
            path: "assistant",
            lazy: async () => ({
              Component: (await import("@/features/assistant/components/AssistantPage")).AssistantPage,
            }),
          },
          {
            path: "embeddings",
            lazy: async () => ({
              Component: (await import("@/features/embeddings/components/EmbeddingsPage")).EmbeddingsPage,
            }),
          },
          {
            path: "analyses",
            lazy: async () => ({
              Component: (await import("@/features/analyses/components/AnalysesPage")).AnalysesPage,
            }),
          },
          {
            path: "witnesses",
            lazy: async () => ({
              Component: (await import("@/features/witnesses/components/WitnessesPage")).WitnessesPage,
            }),
          },
          {
            path: "writ-petitions",
            lazy: async () => ({
              Component: (await import("@/features/writ-petitions/components/WritPetitionPage"))
                .CaseWritPetitionPage,
            }),
          },
        ],
      },
      {
        path: "payment",
        lazy: async () => ({
          Component: (await import("@/features/payment/components/PaymentPage")).PaymentPage,
        }),
      },
      {
        path: "master/models",
        lazy: async () => ({
          Component: (await import("@/features/models/components/ModelsPage")).ModelsPage,
        }),
      },
      {
        path: "master/models/new",
        lazy: async () => ({
          Component: (await import("@/features/models/components/AddModelPage")).AddModelPage,
        }),
      },
      {
        path: "master/thinking-levels",
        lazy: async () => ({
          Component: (await import("@/features/models/components/ThinkingLevelsPage")).ThinkingLevelsPage,
        }),
      },
      {
        path: "master/charges",
        lazy: async () => ({
          Component: (await import("@/features/charges/components/ChargesPage")).ChargesPage,
        }),
      },
      {
        path: "master/advocates",
        lazy: async () => ({
          Component: (await import("@/features/lawyers/components/AdvocatesPage")).AdvocatesPage,
        }),
      },
      {
        path: "court-room",
        lazy: async () => ({
          Component: (await import("@/features/court-room/components/CourtRoomPage")).CourtRoomPage,
        }),
      },
      {
        path: "court-room/previous",
        lazy: async () => ({
          Component: (await import("@/features/court-room/components/PreviousHearingsPage"))
            .PreviousHearingsPage,
        }),
      },
      {
        path: "roster",
        lazy: async () => ({
          Component: (await import("@/features/roster/components/RosterPage")).RosterPage,
        }),
      },
      {
        path: "roster/:date",
        lazy: async () => ({
          Component: (await import("@/features/roster/components/RosterPage")).RosterPage,
        }),
      },
      {
        path: "master/judges",
        lazy: async () => ({
          Component: (await import("@/features/judges/components/JudgesPage")).JudgesPage,
        }),
      },
      {
        path: "master/states",
        lazy: async () => ({
          Component: (await import("@/features/states/components/StatesPage")).StatesPage,
        }),
      },
      {
        path: "master/profile",
        lazy: async () => ({
          Component: (await import("@/features/users/components/ProfilePage")).ProfilePage,
        }),
      },
      { path: "*", element: <Notice tone="warning" title="Page not found." /> },
    ],
  },
]);

export function App() {
  return (
    <SnackbarProvider>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </SnackbarProvider>
  );
}
