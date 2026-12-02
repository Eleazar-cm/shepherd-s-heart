import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { ThemeProvider } from "next-themes";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider } from "@/hooks/useAuth";
import AppLayout from "./components/AppLayout";
import Dashboard from "./pages/Dashboard";
import Members from "./pages/Members";
import MemberDetail from "./pages/MemberDetail";
import Groups from "./pages/Groups";
import CalendarPage from "./pages/Calendar";
import Events from "./pages/Events";
import DocumentsMedia from "./pages/DocumentsMedia";
import SMS from "./pages/SMS";
import Finance from "./pages/Finance";
import Liturgy from "./pages/Liturgy";
import Attendance from "./pages/Attendance";
import Auth from "./pages/Auth";
import Admin from "./pages/Admin";
import Birthdays from "./pages/Birthdays";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false}>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/auth" element={<Auth />} />
              <Route element={<AppLayout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/members" element={<Members />} />
                <Route path="/members/:id" element={<MemberDetail />} />
                <Route path="/groups" element={<Groups />} />
                <Route path="/calendar" element={<CalendarPage />} />
                <Route path="/events" element={<Events />} />
                <Route path="/documents" element={<DocumentsMedia />} />
                <Route path="/sms" element={<SMS />} />
                <Route path="/finance" element={<Finance />} />
                <Route path="/liturgy" element={<Liturgy />} />
                <Route path="/attendance" element={<Attendance />} />
                <Route path="/admin" element={<Admin />} />
                <Route path="/birthdays" element={<Birthdays />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
