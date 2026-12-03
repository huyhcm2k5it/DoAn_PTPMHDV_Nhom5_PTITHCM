type OtpFieldProps = {
  id: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
};

export function OtpField({ id, value, onChange, error }: OtpFieldProps) {
  const hintId = `${id}-hint`;

  return (
    <div className="login-field">
      <label htmlFor={id}>
        Mã xác thực{' '}
        <span className="required-mark" aria-hidden="true">
          *
        </span>
      </label>

      <input
        id={id}
        className="otp-input"
        name="otpCode"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        aria-invalid={Boolean(error)}
        aria-describedby={`${hintId}${error ? ` ${id}-error` : ''}`}
        value={value}
        onChange={(event) =>
          onChange(event.target.value.replace(/\D/g, '').slice(0, 6))
        }
      />

      <small id={hintId} className="otp-hint">
        Nhập hoặc dán mã gồm 6 chữ số.
      </small>
      {error && (
        <p id={`${id}-error`} className="login-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
