import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileList } from '../src/features/patient/pages/ProfileList';
import { ProfileDetail } from '../src/features/patient/pages/ProfileDetail';
import { createPatientApi } from '../src/features/patient/api';
import { AvailableSlots } from '../src/features/appointment/pages/AvailableSlots';
import { withAuthRedirect } from '../src/app/runtime';
import type { PatientApi } from '../src/features/patient/types';
import type { CatalogApi } from '../src/features/catalog/types';

const profile = {
  id: '8cfd2182-b236-4f51-a44c-92c576a72a7f',
  fullName: 'Nguyễn An',
  birthDate: '1998-06-12',
  relation: 'SELF' as const,
};
function patientApi(overrides: Partial<PatientApi> = {}): PatientApi {
  return {
    list: vi.fn().mockResolvedValue({ items: [profile], total: 1 }),
    getById: vi.fn().mockResolvedValue(profile),
    ...overrides,
  };
}

describe('patient profile screens', () => {
  afterEach(() => {
    cleanup();
  });
  it('shows loading and then the empty state for an account without profiles', async () => {
    const api = patientApi({
      list: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    });
    render(
      <MemoryRouter>
        <ProfileList api={api} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('status').textContent).toContain('Đang tải hồ sơ');
    expect(await screen.findByText('Bạn chưa có hồ sơ nào')).toBeTruthy();
  });

  it('renders a permission message for a 403 profile detail response', async () => {
    const api = patientApi({
      getById: vi.fn().mockRejectedValue({ status: 403 }),
    });
    render(
      <MemoryRouter>
        <ProfileDetail api={api} patientId={profile.id} />
      </MemoryRouter>,
    );
    expect(
      await screen.findByText(
        'Tài khoản hiện tại không có quyền xem nội dung này.',
      ),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử tải lại' })).toBeNull();
  });

  it('offers a safe retry after a 503 list response', async () => {
    const list = vi
      .fn()
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce({ items: [profile], total: 1 });
    render(
      <MemoryRouter>
        <ProfileList api={patientApi({ list })} />
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Thử tải lại' }));
    expect(
      await screen.findByRole('button', { name: 'Sửa hồ sơ' }),
    ).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('updates an existing profile from the master-detail panel', async () => {
    const update = vi.fn().mockResolvedValue({
      ...profile,
      fullName: 'Nguyễn Văn An Cập Nhật',
      version: 2,
    });
    const api = patientApi({ update });

    render(
      <MemoryRouter>
        <ProfileList api={api} />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole('button', { name: 'Sửa hồ sơ' }));
    expect(screen.getByDisplayValue('Nguyễn An')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Họ và tên/), {
      target: { value: 'Nguyễn Văn An Cập Nhật' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith(
        profile.id,
        expect.objectContaining({
          fullName: 'Nguyễn Văn An Cập Nhật',
          expectedVersion: 1,
        }),
      );
    });
    expect(
      await screen.findByText(/Cập nhật thông tin hồ sơ thành công/),
    ).toBeTruthy();
  });

  it('switches to create mode and creates a new relative profile', async () => {
    const newProfile = {
      id: 'profile-child-1',
      fullName: 'Nguyễn Bé Con',
      birthDate: '2020-01-01',
      relation: 'OTHER' as const,
      version: 1,
    };
    const create = vi.fn().mockResolvedValue(newProfile);
    const api = patientApi({ create });

    render(
      <MemoryRouter>
        <ProfileList api={api} />
      </MemoryRouter>,
    );

    await screen.findByRole('button', { name: 'Sửa hồ sơ' });
    fireEvent.click(
      screen.getByRole('button', { name: '+ Thêm hồ sơ người thân' }),
    );

    fireEvent.change(screen.getByLabelText(/Họ và tên/), {
      target: { value: 'Nguyễn Bé Con' },
    });
    fireEvent.change(screen.getByLabelText(/Ngày sinh/), {
      target: { value: '2020-01-01' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Tạo hồ sơ người thân' }),
    );

    await waitFor(() => {
      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          fullName: 'Nguyễn Bé Con',
          birthDate: '2020-01-01',
          relation: 'OTHER',
        }),
      );
    });
    expect(
      await screen.findByText(/Tạo hồ sơ người thân thành công/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sửa hồ sơ' }));
    expect((screen.getByLabelText(/Họ và tên/) as HTMLInputElement).value).toBe(
      'Nguyễn Bé Con',
    );
  });
});

describe('createPatientApi contract compliance', () => {
  it('attaches Idempotency-Key and X-Authorization-Lease header on mutation', async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: { patient: { ...profile, id: 'new-id' } },
          meta: { correlationId: 'c-1' },
        }),
        { status: 201 },
      ),
    );
    const leaseMock = vi.fn().mockResolvedValue('mock-lease-token');
    const api = createPatientApi(transport, {
      authorizationLease: leaseMock,
    });

    await api.create!({
      fullName: 'Trần Thị Em',
      birthDate: '2005-05-05',
      relation: 'OTHER',
    });

    expect(leaseMock).toHaveBeenCalledWith('PT-003');
    expect(transport).toHaveBeenCalledWith(
      '/api/v1/patients',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          'X-Authorization-Lease': 'mock-lease-token',
          'Idempotency-Key': expect.any(String),
        }),
      }),
    );
  });
});

describe('available slot screen', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-02T00:00:00Z'));
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });
  it('uses selected Catalog IDs and date for a public slot lookup', async () => {
    const catalog = {
      departments: vi
        .fn()
        .mockResolvedValue([
          { id: 'dep-1', code: 'CARD', name: 'Tim mạch', status: 'ACTIVE' },
        ]),
      doctors: vi.fn().mockResolvedValue({
        items: [
          {
            id: 'doc-1',
            departmentId: 'dep-1',
            displayName: 'BS. An',
            status: 'ACTIVE',
          },
        ],
        total: 1,
      }),
      services: vi.fn().mockResolvedValue([
        {
          id: 'svc-1',
          departmentId: 'dep-1',
          code: 'EXAM',
          name: 'Khám tổng quát',
          status: 'ACTIVE',
          price: { amountVnd: 175000 },
        },
      ]),
    } as unknown as CatalogApi;
    const listAvailable = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          slotId: 'slot-real-a',
          scheduleId: 'schedule-1',
          doctorId: 'doc-1',
          serviceId: 'svc-1',
          startAt: '2026-11-03T01:00:00Z',
          endAt: '2026-11-03T01:15:00Z',
          remainingCapacity: 1,
        },
        {
          slotId: 'slot-real-b',
          scheduleId: 'schedule-1',
          doctorId: 'doc-1',
          serviceId: 'svc-1',
          startAt: '2026-11-03T01:30:00Z',
          endAt: '2026-11-03T01:45:00Z',
          remainingCapacity: 1,
        },
      ]);
    const appointmentApi = {
      listAvailable,
      createHold: vi.fn().mockResolvedValue({
        holdId: 'hold-1',
        expiresAt: '2099-01-01T00:00:00Z',
        priceSnapshot: { amountVnd: 175000 },
      }),
      releaseHold: vi.fn(),
      createAppointment: vi.fn(),
      getAppointment: vi.fn(),
      listAppointments: vi.fn(),
    };
    render(
      <MemoryRouter
        initialEntries={['/patient/appointments/new?date=2026-11-02']}
      >
        <AvailableSlots
          api={appointmentApi}
          catalog={catalog}
          assistedPatient={{
            id: 'patient-1',
            ownerUserId: 'user-1',
            fullName: 'Demo',
            relation: 'SELF',
            birthDate: '2000-01-01',
            version: 1,
          }}
        />
      </MemoryRouter>,
    );

    fireEvent.change(await screen.findByLabelText('Chuyên khoa'), {
      target: { value: 'dep-1' },
    });
    fireEvent.click(
      await screen.findByRole('button', { name: 'Chọn dịch vụ' }),
    );
    fireEvent.click(await screen.findByRole('button', { name: /BS. An/ }));
    expect(
      await screen.findByText('Chưa có giờ trống trong ngày'),
    ).toBeTruthy();
    expect(listAvailable).toHaveBeenCalledWith(
      { doctorId: 'doc-1', serviceId: 'svc-1', date: '2026-11-02' },
      expect.any(AbortSignal),
    );
    expect(
      (screen.getByRole('button', { name: /Tiếp tục/ }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: '2026-11-03' }));
    fireEvent.click(await screen.findByRole('button', { name: '08:30' }));
    fireEvent.click(screen.getByRole('button', { name: /Tiếp tục/ }));
    fireEvent.click(await screen.findByRole('button', { name: /Demo/ }));
    fireEvent.click(
      screen.getByRole('button', { name: /Giữ chỗ và tiếp tục/ }),
    );
    await waitFor(() =>
      expect(appointmentApi.createHold).toHaveBeenCalledWith(
        { patientId: 'patient-1', slotId: 'slot-real-b' },
        expect.any(String),
      ),
    );
  });
});

describe('shared auth redirect boundary', () => {
  it('hands a 401 response back to the shared Identity adapter', async () => {
    const onUnauthorized = vi.fn();
    const transport = vi
      .fn()
      .mockResolvedValue(new Response('{}', { status: 401 }));
    const response = await withAuthRedirect(
      transport,
      onUnauthorized,
    )('/api/v1/patients?page=1&limit=20');
    expect(response.status).toBe(401);
    await waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1));
  });
});
