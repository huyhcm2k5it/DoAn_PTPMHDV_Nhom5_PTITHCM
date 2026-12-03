import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AuditPage } from '../src/features/identity/AuditPage';
import type { IdentityAdminApi } from '../src/features/identity/adminApi';
afterEach(cleanup);
async function openDetails(detail: Record<string, unknown>) {
  const api = {
    listAudit: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'event-1',
          action: 'AUTH_LOGIN_SUCCEEDED',
          actorUserId: null,
          targetId: null,
          detail,
          correlationId: 'lookup-1',
          at: '2026-12-03T03:00:00Z',
        },
      ],
      total: 1,
    }),
  } as unknown as IdentityAdminApi;
  render(
    <MemoryRouter>
      <AuditPage api={api} />
    </MemoryRouter>,
  );
  fireEvent.click(await screen.findByText('Xem chi tiết'));
}
it('presents login details with Vietnamese field labels instead of JSON', async () => {
  await openDetails({ actorType: 'STAFF' });
  expect(screen.getByText('Loại tài khoản')).toBeTruthy();
  expect(screen.getByText('Nhân viên')).toBeTruthy();
  expect(screen.getByText('Mã tra cứu: lookup-1')).toBeTruthy();
  expect(document.querySelector('pre')).toBeNull();
  expect(screen.queryByText('STAFF')).toBeNull();
});
it('renders role assignments, nested values and false/zero without losing information or injecting HTML', async () => {
  await openDetails({
    version: 0,
    locked: false,
    capabilities: [{ capability: 'ADMIN', scopeKey: 'GLOBAL', enabled: true }],
    extra_info: { message: '<img src=x onerror=alert(1)>', note: null },
  });
  for (const text of [
    'Phiên bản',
    '0',
    'Khóa tài khoản',
    'Không',
    'Quản trị hệ thống',
    'Toàn hệ thống',
    'Được cấp',
    'Có',
    'Extra info',
    'Message',
    '<img src=x onerror=alert(1)>',
    'Chưa cung cấp',
  ])
    expect(screen.getByText(text)).toBeTruthy();
  expect(document.querySelector('img')).toBeNull();
  expect(document.querySelector('pre')).toBeNull();
});
it('explains empty details and empty assignment lists', async () => {
  await openDetails({ capabilities: [], after: {} });
  expect(screen.getByText('Không có mục nào')).toBeTruthy();
  expect(screen.getByText('Không có thông tin bổ sung.')).toBeTruthy();
});
