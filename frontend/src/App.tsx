import AuthGuard from './components/layout/AuthGuard';
import ToastStack from './components/notifications/ToastStack';
import BoardMembers from './pages/BoardMembers';

function App() {
  return (
    <>
      <ToastStack />
      <AuthGuard>
        <BoardMembers />
      </AuthGuard>
    </>
  );
}

export default App;
