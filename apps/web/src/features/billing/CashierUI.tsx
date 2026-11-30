export function CashierError({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
}) {
  const failure = error as {
    status?: number;
    message?: string;
    correlationId?: string;
  };
  return (
    <div className="hc-notice is-danger" role="alert">
      <div>
        <strong>
          {failure?.status === 403
            ? 'Không đủ quyền'
            : failure?.status === 409
              ? 'Dữ liệu đã thay đổi'
              : 'Chưa thể hoàn tất yêu cầu'}
        </strong>
        <p>
          {failure?.status === 403
            ? 'Tài khoản chưa được cấp quyền thực hiện thao tác này.'
            : failure?.message ||
              'Không kết nối được tới hệ thống. Vui lòng thử lại.'}
        </p>
        {failure?.correlationId && (
          <small>Mã tra cứu: {failure.correlationId}</small>
        )}
        {onRetry && (
          <button type="button" className="hc-text-button" onClick={onRetry}>
            Tải lại dữ liệu
          </button>
        )}
      </div>
    </div>
  );
}
