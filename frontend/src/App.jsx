import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import CreateGroup from './pages/CreateGroup.jsx';
import Dashboard from './pages/Dashboard.jsx';
import EditProfile from './pages/EditProfile.jsx';
import GroupChat from './pages/GroupChat.jsx';
import GroupDetail from './pages/GroupDetail.jsx';
import Groups from './pages/Groups.jsx';
import GroupQuestionnaires from './pages/GroupQuestionnaires.jsx';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import NotFound from './pages/NotFound.jsx';
import Profile from './pages/Profile.jsx';
import Questionnaire from './pages/Questionnaire.jsx';
import Register from './pages/Register.jsx';
import StudentProfile from './pages/StudentProfile.jsx';
import Students from './pages/Students.jsx';

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="login" element={<Login />} />
        <Route path="register" element={<Register />} />

        <Route element={<ProtectedRoute />}>
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="students" element={<Students />} />
          <Route path="students/:studentId" element={<StudentProfile />} />
          <Route path="groups" element={<Groups />} />
          <Route path="groups/new" element={<CreateGroup />} />
          <Route path="groups/:groupId" element={<GroupDetail />} />
          <Route path="groups/:groupId/chat" element={<GroupChat />} />
          <Route path="groups/:groupId/questionnaires" element={<GroupQuestionnaires />} />
          <Route
            path="groups/:groupId/questionnaires/:questionnaireId"
            element={<Questionnaire />}
          />
          <Route path="profile" element={<Profile />} />
          <Route path="profile/edit" element={<EditProfile />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
