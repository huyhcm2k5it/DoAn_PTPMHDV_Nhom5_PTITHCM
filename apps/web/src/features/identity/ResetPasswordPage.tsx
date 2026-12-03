import { useState } from 'react';
import type { SubmitEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AuthIntro, AuthLanguage, AuthSecurity } from './AuthIntro';
import { OtpField } from './OtpField';
import { OtpResendButton } from './OtpResendButton';
import { useAuthCommand } from './useAuthCommand';
import './login.css';

export function ResetPasswordPage() {
  const { state } = useLocation();
  const phone = state?.phone;

  if (typeof phone !== 'string' || !/^\d{9,11}$/.test(phone)) {
    return <Navigate to="/forgot-password" replace />;
  }

  return (
    <ResetPasswordForm
      key={phone}
      phone={phone}
      initialResendAt={typeof state?.resendAt === 'number' ? state.resendAt : 0}
    />
  );
}

function ResetPasswordForm({
  phone,
  initialResendAt,
}: {
  phone: string;
  initialResendAt: number;
}) {
  const command = useAuthCommand();
  const [stage, setStage] = useState<'otp' | 'password'>('otp');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [invalidOtp, setInvalidOtp] = useState(false);
  const isSubmitting = command.pending;
  const [resending, setResending] = useState(false);
  const [changed, setChanged] = useState(false);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || resending || changed) return;

    if (!/^\d{6}$/.test(otp)) {
      setInvalidOtp(true);
      setError('Vui lòng nhập mã xác thực gồm 6 chữ số.');
      return;
    }

    const passwordLength = Array.from(newPassword).length;
    if (stage === 'password' && (passwordLength < 8 || passwordLength > 128)) {
      setError('Mật khẩu phải có từ 8 đến 128 ký tự.');
      return;
    }
    if (stage === 'password' && newPassword !== confirmation) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }

    setError('');
    setInvalidOtp(false);
    try {
      const outcome = await command.send(
        stage === 'otp'
          ? '/api/v1/auth/otp/verify'
          : '/api/v1/auth/password/reset',
        stage === 'otp'
          ? { phone, purpose: 'RESET', otpCode: otp }
          : { phone, otpCode: otp, newPassword },
      );
      if (!outcome) return;
      const { response, result } = outcome;

      if (response.ok && stage === 'otp' && result?.data?.verified === true) {
        setStage('password');
        return;
      }

      if (
        response.ok &&
        stage === 'password' &&
        result?.data?.changed === true
      ) {
        command.reset();
        setOtp('');
        setNewPassword('');
        setConfirmation('');
        setChanged(true);
        return;
      }

      if (result?.error?.code === 'OTP_EXPIRED') {
        setInvalidOtp(true);
        setStage('otp');
        setOtp('');
        setNewPassword('');
        setConfirmation('');
        setError('Mã đã hết hạn. Hãy yêu cầu mã mới.');
      } else if (result?.error?.code === 'OTP_ALREADY_USED') {
        setInvalidOtp(true);
        setStage('otp');
        setOtp('');
        setNewPassword('');
        setConfirmation('');
        setError(
          'Mã đã được sử dụng. Nếu vừa đặt lại mật khẩu, hãy thử đăng nhập bằng mật khẩu mới.',
        );
      } else if (response.status === 429) {
        setError('Đã vượt quá giới hạn thử. Vui lòng thử lại sau.');
      } else if (response.status === 400) {
        setInvalidOtp(stage === 'otp');
        setError('Không xác thực được mã. Kiểm tra mã hoặc yêu cầu mã mới.');
      } else {
        throw new Error('Unexpected password reset response');
      }
    } catch {
      setError('Chưa thể xác nhận kết quả đặt lại mật khẩu. Vui lòng thử lại.');
    }
  }

  return (
    <main className="login-page">
      <AuthIntro />

      <section className="login-form-panel" aria-labelledby="reset-title">
        <AuthLanguage />
        <div className="login-form-wrapper">
          <h2 id="reset-title">
            {changed
              ? 'Đặt lại mật khẩu thành công'
              : stage === 'otp'
                ? 'Xác thực khôi phục'
                : 'Đặt mật khẩu mới'}
          </h2>
          {changed ? (
            <>
              <p className="login-notice" role="status">
                Bạn có thể đăng nhập bằng mật khẩu mới.
              </p>
              <Link
                className="login-submit login-success-link"
                to="/login"
                replace
              >
                Quay lại đăng nhập
              </Link>
            </>
          ) : (
            <>
              <p className="login-subtitle">
                {stage === 'otp'
                  ? 'Nếu thông tin phù hợp, mã xác thực được gửi đến email đã đăng ký.'
                  : 'Mật khẩu từ 8 đến 128 ký tự; nhập lại để xác nhận.'}
              </p>

              <form onSubmit={handleSubmit} noValidate>
                <fieldset
                  className="reset-password-fields"
                  disabled={isSubmitting || resending}
                >
                  {stage === 'otp' && (
                    <OtpField
                      id="reset-otp"
                      value={otp}
                      error={invalidOtp ? error : undefined}
                      onChange={(value) => {
                        setOtp(value);
                        setInvalidOtp(false);
                        setError('');
                      }}
                    />
                  )}
                  <OtpResendButton
                    phone={phone}
                    purpose="RESET"
                    initialResendAt={initialResendAt}
                    disabled={isSubmitting}
                    onBusyChange={setResending}
                    onSent={() => {
                      setStage('otp');
                      setOtp('');
                      setNewPassword('');
                      setConfirmation('');
                      setError('');
                      setInvalidOtp(false);
                    }}
                  />

                  {stage === 'password' && (
                    <>
                      <div className="login-field">
                        <label htmlFor="reset-new-password">
                          Mật khẩu mới{' '}
                          <span className="required-mark" aria-hidden="true">
                            *
                          </span>
                        </label>

                        <div className="login-password-field">
                          <input
                            id="reset-new-password"
                            name="newPassword"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="Từ 8 đến 128 ký tự"
                            required
                            value={newPassword}
                            onChange={(event) =>
                              setNewPassword(event.target.value)
                            }
                          />

                          <button
                            className="login-password-toggle"
                            type="button"
                            aria-label={
                              showPassword
                                ? 'Ẩn mật khẩu mới'
                                : 'Hiện mật khẩu mới'
                            }
                            onClick={() =>
                              setShowPassword((current) => !current)
                            }
                          >
                            {showPassword ? (
                              <Eye size={18} aria-hidden="true" />
                            ) : (
                              <EyeOff size={18} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                      <div className="login-field">
                        <label htmlFor="reset-confirm-password">
                          Nhập lại mật khẩu mới{' '}
                          <span className="required-mark" aria-hidden="true">
                            *
                          </span>
                        </label>
                        <div className="login-password-field">
                          <input
                            id="reset-confirm-password"
                            name="confirmPassword"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            required
                            value={confirmation}
                            onChange={(event) =>
                              setConfirmation(event.target.value)
                            }
                          />
                        </div>
                      </div>
                      <button
                        className="login-text-button"
                        type="button"
                        onClick={() => {
                          setStage('otp');
                          setNewPassword('');
                          setConfirmation('');
                          setError('');
                        }}
                      >
                        Nhập lại mã xác thực
                      </button>
                    </>
                  )}

                  {error && !invalidOtp && (
                    <p className="login-error" role="alert">
                      {error}
                    </p>
                  )}
                  <button className="login-submit" type="submit">
                    {isSubmitting
                      ? 'Đang xử lý…'
                      : stage === 'otp'
                        ? 'Xác thực mã'
                        : 'Lưu mật khẩu mới'}
                  </button>
                </fieldset>
              </form>

              <div className="login-register">
                <Link className="login-text-button" to="/forgot-password">
                  Quay lại bước nhập số điện thoại
                </Link>
                <Link className="login-text-button" to="/login">
                  Quay lại đăng nhập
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
