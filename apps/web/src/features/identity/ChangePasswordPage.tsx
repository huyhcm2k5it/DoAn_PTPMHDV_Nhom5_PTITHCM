import { startTransition, useState } from 'react';
import type { SubmitEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { endWebSession } from '../../app/runtime';
import type { GatewayTransport } from '../../app/runtime';
import { useAuthCommand } from './useAuthCommand';
import './account.css';

export function ChangePasswordPage({
  transport,
  homePath,
  onSessionEnded = endWebSession,
}: {
  transport: GatewayTransport;
  homePath: string;
  onSessionEnded?: () => void;
}) {
  const command = useAuthCommand(transport);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (command.pending) return;
    if (
      !currentPassword ||
      Array.from(newPassword).length < 8 ||
      Array.from(newPassword).length > 128
    ) {
      setError('Nhập mật khẩu hiện tại và mật khẩu mới từ 8 đến 128 ký tự.');
      return;
    }
    if (newPassword !== confirmation) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }
    setError('');
    try {
      const outcome = await command.send(
        '/api/v1/auth/password',
        { currentPassword, newPassword },
        'PUT',
      );
      if (!outcome) return;
      const { response, result } = outcome;
      if (!response.ok || result?.data?.changed !== true) {
        setError(
          result?.error?.code === 'CURRENT_PASSWORD_MISMATCH'
            ? 'Mật khẩu hiện tại không đúng.'
            : response.status === 401
              ? 'Phiên đã hết hạn. Vui lòng đăng nhập lại.'
              : 'Chưa đổi được mật khẩu. Vui lòng thử lại.',
        );
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      // Keep the shell update and Router navigation in the same transition.
      startTransition(() => {
        onSessionEnded();
        navigate('/login', { replace: true, state: { passwordChanged: true } });
      });
    } catch {
      setError(
        'Chưa xác nhận được kết quả. Bạn có thể thử lại hoặc đăng nhập bằng mật khẩu mới để kiểm tra.',
      );
    }
  }
  return (
    <section className="page-content hqh-password">
      <Link className="back-link" to={homePath}>
        ← Quay lại
      </Link>
      <div className="password-card">
        <span className="password-emblem">
          <KeyRound size={24} aria-hidden="true" />
        </span>
        <h1>Đổi mật khẩu</h1>
        <p>Sau khi đổi thành công, bạn cần đăng nhập lại trên các thiết bị.</p>
        <form onSubmit={submit} noValidate>
          <fieldset disabled={command.pending}>
            <label>
              Mật khẩu hiện tại
              <input
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </label>
            <label>
              Mật khẩu mới
              <input
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </label>
            <label>
              Nhập lại mật khẩu mới
              <input
                type={visible ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                required
              />
            </label>
            <label className="password-visibility">
              <input
                type="checkbox"
                checked={visible}
                onChange={(e) => setVisible(e.target.checked)}
              />
              Hiện mật khẩu
            </label>
            {error && (
              <p className="password-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit">
              {command.pending ? 'Đang đổi mật khẩu…' : 'Lưu mật khẩu mới'}
            </button>
          </fieldset>
        </form>
      </div>
    </section>
  );
}
