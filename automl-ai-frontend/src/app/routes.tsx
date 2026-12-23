import { Route, Routes } from 'react-router-dom';
import { AppShell, NotFound } from './AppShell';
import { ChatPage } from './Chat';
import { CleanPage } from './CleanPage';
import { ExplorePage } from './ExplorePage';
import { ExportPage } from './ExportPage';
import { ResultsPage } from './ResultsPage';
import { TrainPage } from './TrainPage';
import { TransformPage } from './TransformPage';
import { UploadPage } from './UploadPage';

export default function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route path="upload" element={<UploadPage />} />
        <Route path="eda" element={<ExplorePage />} />
        <Route path="clean" element={<CleanPage />} />
        <Route path="transform" element={<TransformPage />} />
        <Route path="train" element={<TrainPage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="export" element={<ExportPage />} />
        <Route path="assistant" element={<ChatPage />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
