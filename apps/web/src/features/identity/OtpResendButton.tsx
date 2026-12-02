import { useEffect, useRef, useState } from 'react';
import { otpResendAt, useAuthCommand } from './useAuthCommand';

export function OtpResendButton({
  phone,
  purpose,
  initialResendAt = 0,
  disabled = false,
  onSent,
  onBusyChange,
}: {
  phone: string;
  purpose: 'REGISTER' | 'RESET';
  initialResendAt?: number;
  disabled?: boolean;
  onSent: () => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const command = useAuthCommand();
  const [resendAt, setResendAt] = useState(initialResendAt);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const busy = useRef(false);
  const mounted = useRef(true);
  const secondsLeft = Math.max(0, Math.ceil((resendAt - now) / 1000));
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!secondsLeft) return;
    const timer = window.setTimeout(() => setNow(Date.now()), 1000);
    return () => clearTimeout(timer);
  }, [now, secondsLeft]);

  async function resend() {
    if (disabled || busy.current || Date.now() < resendAt) return;
    busy.current = true;
    onBusyChange(true);
    setError('');
    setNotice('');
    try {
      const outcome = await command.send('/api/v1/auth/otp/resend', {
        phone,
        purpose,
      });
      if (!outcome) return;
      const { response, result } = outcome;
      if (response.ok && result?.data?.accepted === true) {
        command.reset();
        setNow(Date.now());
        setResendAt(otpResendAt(result.data.retryAfterSeconds));
        onSent();
        setNotice(
          purpose === 'RESET'
            ? 'Nếu thông tin phù hợp, mã mới sẽ được gửi đến email đã đăng ký.'
            : 'Đã gửi mã mới. Vui lòng kiểm tra email.',
        );
      } else if (
        response.status === 429 ||
        result?.error?.code === 'OTP_NOT_RESENDABLE_YET'
      ) {
        // IA-003 caches these responses. A later send must be a new intent.
        command.reset();
        setNow(Date.now());
        setResendAt(otpResendAt(Number(response.headers.get('Retry-After'))));
        setError('Chưa thể gửi lại mã. Vui lòng chờ hết thời gian hiển thị.');
      } else if (result?.error?.code === 'EMAIL_UNAVAILABLE') {
        command.reset();
        setError('Chưa gửi được email. Vui lòng thử lại sau.');
      } else {
        setError(
          purpose === 'REGISTER' &&
            result?.error?.code === 'ACCOUNT_NOT_ACTIVATABLE'
            ? 'Không thể xác thực tài khoản này. Hãy thử đăng nhập hoặc quay lại đăng ký.'
            : 'Chưa thể gửi lại mã. Vui lòng thử lại sau.',
        );
      }
    } catch {
      setError(
        'Chưa xác nhận được kết quả gửi mã. Thử lại sẽ giữ nguyên mã yêu cầu.',
      );
    } finally {
      busy.current = false;
      if (mounted.current) onBusyChange(false);
    }
  }
  return (
    <div className="otp-resend">
      <button
        className="login-text-button"
        type="button"
        disabled={disabled || command.pending || secondsLeft > 0}
        onClick={() => void resend()}
      >
        {command.pending
          ? 'Đang gửi mã…'
          : secondsLeft > 0
            ? `Gửi lại sau ${secondsLeft} giây`
            : 'Gửi lại mã'}
      </button>
      {error && (
        <p className="login-error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="login-notice" role="status">
          {notice}
        </p>
      )}
    </div>
  );
}
