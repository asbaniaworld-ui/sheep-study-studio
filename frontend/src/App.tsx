import { useEffect, useMemo, useState } from 'react';
import { Button, Grid, Spin } from 'antd';
import { HomeOutlined, MessageOutlined, QuestionCircleOutlined } from '@ant-design/icons';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api } from './api';
import HomePage from './pages/HomePage';
import ChaptersPage from './pages/ChaptersPage';
import RandomPage from './pages/RandomPage';
import MemorizePage from './pages/MemorizePage';
import PracticePage from './pages/PracticePage';
import ReportPage from './pages/ReportPage';
import WrongBookPage from './pages/WrongBookPage';
import AiChatPage from './pages/AiChatPage';
import LoginPage from './pages/LoginPage';

const { useBreakpoint } = Grid;

const NAV = [
  { key: '/', label: '首页', short: '首页', icon: <HomeOutlined /> },
  { key: '/wrong-book', label: '错题本', short: '错题', icon: <QuestionCircleOutlined /> },
  { key: '/ai', label: 'AI 答疑', short: '答疑', icon: <MessageOutlined /> },
];

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const screens = useBreakpoint();
  const isMobile = !screens.md;
  const [user, setUser] = useState<any>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const isLogin = location.pathname.startsWith('/login');

  useEffect(() => {
    let cancelled = false;
    api
      .me()
      .then((res) => {
        if (cancelled) return;
        setUser(res.authenticated ? res.user : null);
        setAuthChecked(true);
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setAuthChecked(true);
      });
    return () => {
      cancelled = true;
    };
  }, [location.pathname]);

  const selected =
    NAV.find((i) => (i.key === '/' ? location.pathname === '/' : location.pathname.startsWith(i.key)))?.key || '/';

  const hideBottomNav = useMemo(
    () => isMobile && (location.pathname.startsWith('/practice/') || location.pathname.startsWith('/report/')),
    [isMobile, location.pathname],
  );

  async function logout() {
    try {
      await api.logout();
    } finally {
      setUser(null);
      navigate('/login', { replace: true });
    }
  }

  if (!authChecked) {
    return (
      <div className="auth-boot">
        <Spin size="large" />
      </div>
    );
  }

  if (!user && !isLogin) {
    return <Navigate to="/login" replace />;
  }

  if (user && isLogin) {
    return <Navigate to="/" replace />;
  }

  if (isLogin) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <div className={`app-shell ${isMobile ? 'is-mobile' : 'is-desktop'} ${hideBottomNav ? 'focus-mode' : ''}`}>
      {!isMobile && (
        <aside className="sidebar">
          <div className="brand">
            <div className="brand-kicker">Sheep Study Studio</div>
            <h1 className="brand-title">材料科学研究方法</h1>
            <div className="brand-sub">AI 智能学习系统</div>
          </div>
          <nav className="nav-list" aria-label="主导航">
            {NAV.map((item) => (
              <Link key={item.key} to={item.key} className={`nav-item ${selected === item.key ? 'active' : ''}`}>
                <span className="nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>
          <div className="sidebar-user">
            <div className="sidebar-user-name">{user?.display_name || user?.username}</div>
            <div className="sidebar-user-purpose">{user?.purpose}</div>
            <Button size="small" onClick={logout}>
              切换账号
            </Button>
          </div>
        </aside>
      )}

      {isMobile && (
        <header className="mobile-topbar">
          <div className="mobile-brand">
            <div className="brand-kicker">Sheep Study Studio</div>
            <div className="mobile-brand-title">材料科学研究方法</div>
          </div>
          <button type="button" className="mobile-user-chip" onClick={logout}>
            {user?.display_name || user?.username}
          </button>
        </header>
      )}

      <main className="main">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/chapters" element={<ChaptersPage />} />
          <Route path="/random" element={<RandomPage />} />
          <Route path="/memorize" element={<MemorizePage />} />
          <Route path="/practice/:sessionId" element={<PracticePage />} />
          <Route path="/report/:sessionId" element={<ReportPage />} />
          <Route path="/wrong-book" element={<WrongBookPage />} />
          <Route path="/ai" element={<AiChatPage />} />
          <Route path="/login" element={<Navigate to="/" replace />} />
          <Route path="/analytics" element={<Navigate to="/" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {isMobile && !hideBottomNav && (
        <nav className="mobile-tabbar tabbar-3" aria-label="底部导航">
          {NAV.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`tab-item ${selected === item.key ? 'active' : ''}`}
              onClick={() => navigate(item.key)}
            >
              <span className="tab-icon">{item.icon}</span>
              <span className="tab-label">{item.short}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
