import { Navigate, Route, Routes } from "react-router-dom";
import Landing from "./pages/Landing.jsx";
import Teacher from "./pages/Teacher.jsx";
import Student from "./pages/Student.jsx";

/** Three screens, one per audience. Everything else inside them is local state. */
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/teacher" element={<Teacher />} />
      <Route path="/student" element={<Student />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
