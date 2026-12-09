import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import Patients from "./pages/Patients";
import Assessments from "./pages/Assessments";
import Reports from "./pages/Reports";
import SixMinuteWalkTest from "./pages/SixMinuteWalkTest";
import TremorAssessment from "./pages/TremorAssessment";
import Comparison from "./pages/Comparison";
import ClinicalReport from "./pages/ClinicalReport";
import FreeLivingDashboard from "./pages/FreeLivingDashboard";
import OpenCapAnalysis from "./pages/OpenCapAnalysis";
import GaitRecording from "./pages/GaitRecording";
import BalanceTest from "./pages/BalanceTest";
import BalanceExam from "./pages/BalanceExam";
import RecordGait from "./pages/RecordGait";
import MetricsViewer from "./pages/MetricsViewer";
import SensorLive from "./pages/SensorLive";
import NotFound from "./pages/NotFound";

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/patients" element={<Patients />} />
          <Route path="/assessments" element={<Assessments />} />
          <Route path="/assessments/6mwt" element={<SixMinuteWalkTest />} />
          <Route path="/assessments/tremor" element={<TremorAssessment />} />
          <Route path="/assessments/compare" element={<Comparison />} />
          <Route path="/clinical-report" element={<ClinicalReport />} />
          <Route path="/free-living" element={<FreeLivingDashboard />} />
          <Route path="/opencap" element={<OpenCapAnalysis />} />
          <Route path="/gait-recording" element={<GaitRecording />} />
          <Route path="/balance-test" element={<BalanceTest />} />
          <Route path="/balance-exam" element={<BalanceExam />} />
          <Route path="/record-gait" element={<RecordGait />} />
          <Route path="/viewer" element={<MetricsViewer />} />
          <Route path="/sensor-live" element={<SensorLive />} />
          <Route path="/reports" element={<Reports />} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
