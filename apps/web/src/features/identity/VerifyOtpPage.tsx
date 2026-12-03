import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AuthIntro, AuthLanguage, AuthSecurity } from './AuthIntro';
import './login.css';
import { OtpField } from './OtpField';
import { OtpResendButton } from './OtpResendButton';
import { useAuthCommand } from './useAuthCommand';

export function VerifyOtpPage() {
  const { state } = useLocation();
  const phone = state?.phone;
  if (typeof phone !== 'string' || !/^\d{9,11}$/.test(phone)) {
    return <Navigate to="/register" replace />;
  }
  const resendAt = typeof state?.resendAt === 'number' ? state.resendAt : 0;
  return <VerifyOtpForm key={phone} phone={phone} initialResendAt={resendAt} />;
}

function VerifyOtpForm({
  phone,
  initialResendAt,
}: Readonly<{ phone: string; initialResendAt: number }>) {
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [invalidOtp, setInvalidOtp] = useState(false);
  const command = useAuthCommand();
  const [resending, setResending] = useState(false);
  const [verified, setVerified] = useState(false);

  async function submit() {
    if (command.pending || resending || verified) return;

    setError('');
    setInvalidOtp(false);
    if (!/^\d{6}$/.test(otp)) {
      setInvalidOtp(true);
      setError('Vui lòng nhập mã xác thực gồm 6 chữ số.');
      return;
    }

    try {
      const outcome = await command.send('/api/v1/auth/otp/verify', {
        phone,
        purpose: 'REGISTER',
        otpCode: otp,
      });
      if (!outcome) return;
      const { response, result } = outcome;
      if (response.status === 429) {
        setError('Đã vượt quá số lần thử. Vui lòng chờ hoặc yêu cầu mã mới.');
        return;
      }
      if (response.ok && result?.data?.verified === true) {
        setOtp('');
        setVerified(true);
      } else if (
        result?.error?.code === 'OTP_EXPIRED' ||
        result?.error?.code === 'OTP_ALREADY_USED'
      ) {
        setInvalidOtp(true);
        setError('Mã đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu mã mới.');
      } else if (result?.error?.code === 'ACCOUNT_NOT_ACTIVATABLE') {
        setError(
          'Không thể xác thực tài khoản này. Hãy thử đăng nhập hoặc quay lại đăng ký.',
        );
      } else if (response.status === 400) {
        setInvalidOtp(true);
        setError('Không xác thực được mã. Vui lòng kiểm tra mã trong email.');
      } else {
        throw new Error('Unexpected OTP response');
      }
    } catch {
      setError('Chưa thể xử lý yêu cầu. Vui lòng thử lại sau.');
    }
  }

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit();
  }

  return (
    <main className="login-page">
      <AuthIntro />

      <section className="login-form-panel">
        <AuthLanguage />
        <div className="login-form-wrapper">
          <h2>{verified ? 'Đăng ký thành công' : 'Xác thực tài khoản'}</h2>

          {verified ? (
            <>
              <output className="login-notice">
                Tài khoản đã được xác thực.
              </output>
              <div className="login-register">
                <Link
                  className="login-submit login-success-link"
                  to="/login"
                  replace
                >
                  Quay lại đăng nhập
                </Link>
              </div>
            </>
          ) : (
            <>
              <p className="login-subtitle">
                Nhập mã xác thực gồm 6 chữ số nhận qua email.
              </p>

              <form onSubmit={handleSubmit} noValidate>
                <fieldset
                  className="reset-password-fields"
                  disabled={command.pending || resending}
                >
                  <OtpField
                    id="register-otp"
                    value={otp}
                    error={invalidOtp ? error : undefined}
                    onChange={(value) => {
                      setOtp(value);
                      setInvalidOtp(false);
                      setError('');
                    }}
                  />
                  <OtpResendButton
                    phone={phone}
                    purpose="REGISTER"
                    initialResendAt={initialResendAt}
                    disabled={command.pending}
                    onBusyChange={setResending}
                    onSent={() => {
                      setOtp('');
                      setError('');
                      setInvalidOtp(false);
                    }}
                  />
                  {error && !invalidOtp && (
                    <p className="login-error" role="alert">
                      {error}
                    </p>
                  )}
                  <button className="login-submit" type="submit">
                    {command.pending ? 'Đang xác thực…' : 'Xác thực tài khoản'}
                  </button>
                </fieldset>
              </form>

              <div className="login-register">
                <Link className="login-text-button" to="/register">
                  Quay lại đăng ký
                </Link>
                <Link className="login-text-button" to="/login">
                  Đã xác thực? Đăng nhập
                </Link>
              </div>
            </>
          )}

          <AuthSecurity />
        </div>
      </section>
    </main>
  );
}
