import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { openAdminSession, type LoginTarget } from '../../api/adminWeb';

const feedback = {
  refused: '管理会话未建立，请核对密钥或稍后重试。',
  notKept:
    '浏览器未保持管理会话。请使用已配置的 HTTPS 入口，并允许本站使用 Cookie。',
  unconfirmed: '暂时无法确认本次登录，请刷新页面重新核对。',
  denied: '当前会话没有此页所需权限。请核对已获准的能力。',
  cancelled: '',
  confirmed: '',
};

export function useAdminLogin(target: LoginTarget, blocked = false) {
  const { key } = useLocation();
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    function cancel() {
      active.current?.abort();
      active.current = null;
      setPending(false);
      setError('');
    }
    cancel();
    window.addEventListener('pagehide', cancel);
    return () => {
      window.removeEventListener('pagehide', cancel);
      active.current?.abort();
    };
  }, [key, target, blocked]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (active.current || blocked) return;
    const field = event.currentTarget.elements.namedItem(
      'token',
    ) as HTMLInputElement;
    const token = field.value.trim();
    field.value = '';
    if (!token) {
      setError('请输入管理令牌。');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setError('');
    setPending(true);
    const result = await openAdminSession(token, target, controller.signal);
    if (controller.signal.aborted) return;
    if (result === 'confirmed' && target === 'entry') {
      window.location.replace('/dashboard');
      return;
    }
    active.current = null;
    setPending(false);
    setError(feedback[result]);
  }

  return { login, pending, error };
}
