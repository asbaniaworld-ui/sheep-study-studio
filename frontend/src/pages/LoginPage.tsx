import { useState } from 'react';
import { Button, Input, message } from 'antd';
import { useNavigate } from 'react-router-dom';
import { api } from '../api';

const PRESETS = [
  {
    username: 'sheep',
    title: 'Sheep 号',
    desc: '正式使用 · 个人学习记录',
  },
  {
    username: 'lion',
    title: 'Lion 号',
    desc: '测试账号 · 与 Sheep 数据隔离',
  },
] as const;

export default function LoginPage() {
  const navigate = useNavigate();
  const [username, setUsername] = useState('sheep');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  async function login(u = username, p = password) {
    setLoading(true);
    try {
      await api.login(u, p);
      message.success(`已进入 ${u} 号`);
      navigate('/', { replace: true });
    } catch (e: any) {
      message.error(e?.message || '登录失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="brand-kicker">Sheep Study Studio</div>
        <h1 className="login-title">选择账号进入</h1>
        <p className="login-sub">两个号的做题、错题、答疑记录完全分开</p>

        <div className="login-presets">
          {PRESETS.map((item) => (
            <button
              key={item.username}
              type="button"
              className={`login-preset ${username === item.username ? 'active' : ''}`}
              onClick={() => {
                setUsername(item.username);
                setPassword('');
              }}
            >
              <strong>{item.title}</strong>
              <span>{item.desc}</span>
            </button>
          ))}
        </div>

        <label className="login-field">
          <span>账号</span>
          <Input value={username} onChange={(e) => setUsername(e.target.value)} size="large" />
        </label>
        <label className="login-field">
          <span>密码</span>
          <Input.Password
            value={password}
            placeholder="请输入密码"
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
            size="large"
            onPressEnter={() => login()}
          />
        </label>

        <Button type="primary" size="large" block loading={loading} onClick={() => login()}>
          进入学习
        </Button>

        <div className="login-hint">选好账号后输入密码；登录状态会保留 90 天。</div>
      </div>
    </div>
  );
}
