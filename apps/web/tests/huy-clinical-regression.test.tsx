import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { ClinicalFeature } from '../src/features/clinical/ClinicalFeature';
import { ApiError, createClinicalApi } from '../src/features/clinical/api';
import type { ClinicalApi, Visit } from '../src/features/clinical/types';
import type { PatientProfile } from '../src/features/patient/types';
import {
  usePatientSummaries,
  patientDemographics,
  type PatientReader,
} from '../src/features/clinical/usePatientSummaries';

afterEach(cleanup);
const uid = '11111111-0000-0000-0000-000000000001';
const id = '77777777-0000-0000-0000-000000000001';
const visit: Visit = {
  id,
  appointmentId: 'a',
  patientId: 'p',
  doctorUserId: uid,
  departmentId: 'd',
  claimId: 'c',
  state: 'IN_PROGRESS',
  version: 1,
  returnRound: 0,
  startedAt: '2026-10-27T01:00:00Z',
};
const ticket = {
  ticketId: '55555555-0000-0000-0000-000000000001',
  doctorId: '22222222-0000-0000-0000-000000000001',
  expectedTicketVersion: 1,
};
const session = { userId: uid, actorType: 'DOCTOR' as const };
function api(): ClinicalApi {
  return {
    worklist: vi
      .fn()
      .mockResolvedValue({ items: [visit], total: 1, startRequest: null }),
    start: vi.fn(),
    detail: vi.fn().mockResolvedValue({
      visit,
      notes: [],
      prescriptions: [],
      labRequests: [],
    }),
    saveDraft: vi
      .fn()
      .mockResolvedValue({ visitId: id, version: 2, state: 'IN_PROGRESS' }),
  };
}

describe('clinical doctor workflow', () => {
  it('keeps a known name during background refresh but removes it when access is denied', async () => {
    let now = 1_800_000_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    let finish!: (profile: PatientProfile) => void;
    const patientApi = {
      getById: vi
        .fn()
        .mockResolvedValueOnce({ id: 'a', fullName: 'Tên đã xác minh' })
        .mockImplementationOnce(
          () =>
            new Promise<PatientProfile>((resolve) => {
              finish = resolve;
            }),
        )
        .mockResolvedValueOnce({ id: 'b', fullName: 'Người tiếp theo' })
        .mockRejectedValueOnce(
          Object.assign(new Error('Forbidden'), { status: 403 }),
        ),
    };
    try {
      const { result, rerender } = renderHook(
        ({ ids }) => usePatientSummaries(patientApi, ids),
        { initialProps: { ids: ['a'] } },
      );
      await waitFor(() =>
        expect(result.current.patients.a?.fullName).toBe('Tên đã xác minh'),
      );
      now += 60_001;
      rerender({ ids: ['a', 'b'] });
      await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(3));
      expect(result.current.patients.a?.fullName).toBe('Tên đã xác minh');
      await act(async () =>
        finish({
          id: 'a',
          fullName: 'Tên cập nhật',
          birthDate: '1990-01-01',
          relation: 'SELF',
        }),
      );
      expect(result.current.patients.a?.fullName).toBe('Tên cập nhật');
      now += 60_001;
      rerender({ ids: ['a'] });
      await waitFor(() => expect(result.current.unavailable).toContain('a'));
      expect(result.current.patients.a).toBeUndefined();
    } finally {
      clock.mockRestore();
    }
  });
  it('retries patient identity without reloading the worklist', async () => {
    const client = api();
    const patientApi = {
      getById: vi
        .fn()
        .mockRejectedValueOnce(
          Object.assign(new Error('Denied'), { status: 403 }),
        )
        .mockResolvedValueOnce({
          id: 'p',
          fullName: 'Tên đã xác minh',
          birthDate: '1990-01-01',
          relation: 'SELF',
        }),
    };
    render(
      <ClinicalFeature
        api={client}
        session={session}
        initialVisitId={id}
        patientApi={patientApi}
      />,
    );
    fireEvent.click(
      await screen.findByRole(
        'button',
        {
          name: 'Tải lại thông tin người bệnh',
        },
        { timeout: 5000 },
      ),
    );
    await screen.findByRole(
      'heading',
      { name: 'Tên đã xác minh' },
      { timeout: 5000 },
    );
    expect(patientApi.getById).toHaveBeenCalledTimes(2);
    expect(client.worklist).toHaveBeenCalledTimes(1);
  });
  it('switches exam and treatment without reloading the same visit and worklist', async () => {
    const client = api();
    const props = {
      api: client,
      session,
      initialVisitId: id,
      patients: { p: { id: 'p', fullName: 'Người đang khám' } },
    };
    const view = render(<ClinicalFeature {...props} initialView="exam" />);
    await screen.findByRole('heading', { name: 'Người đang khám' });
    expect(client.detail).toHaveBeenCalledTimes(1);
    view.rerender(<ClinicalFeature {...props} initialView="treatment" />);
    await screen.findByRole('heading', { name: 'Chỉ định & kê đơn thuốc' });
    view.rerender(<ClinicalFeature {...props} initialView="exam" />);
    await screen.findByRole('heading', { name: 'Bàn khám bác sĩ' });
    expect(client.detail).toHaveBeenCalledTimes(1);
    expect(client.worklist).toHaveBeenCalledTimes(1);
  });
  it('waits for an explicit visit selection after switching to the assigned list', async () => {
    const client = api();
    vi.mocked(client.worklist).mockResolvedValue({
      items: [visit],
      total: 1,
      startRequest: null,
      waitingTotal: 0,
    });
    render(<ClinicalFeature api={client} session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: /^Đã nhận$/ }));
    await screen.findByRole('button', { name: /Mở lượt/ });
    expect(client.detail).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Mở lượt/ }));
    await waitFor(() =>
      expect(client.detail).toHaveBeenCalledWith(id, expect.any(AbortSignal)),
    );
  });

  it('defers background names until the selected visit finishes loading', async () => {
    const client = api();
    vi.mocked(client.worklist).mockResolvedValue({
      items: [visit, { ...visit, id: 'other-visit', patientId: 'other' }],
      total: 2,
      startRequest: null,
    });
    let release!: (value: Awaited<ReturnType<ClinicalApi['detail']>>) => void;
    vi.mocked(client.detail).mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );
    const patientApi = {
      getById: vi.fn(async (patientId: string) => ({
        id: patientId,
        fullName: patientId,
        birthDate: '1990-01-01',
        relation: 'SELF' as const,
      })),
    };
    render(
      <ClinicalFeature
        api={client}
        patientApi={patientApi}
        session={session}
        initialVisitId={id}
      />,
    );
    await waitFor(() =>
      expect(patientApi.getById).toHaveBeenCalledWith(
        'p',
        expect.any(AbortSignal),
      ),
    );
    expect(patientApi.getById).toHaveBeenCalledTimes(1);
    await act(async () => {
      release({ visit, notes: [], prescriptions: [], labRequests: [] });
    });
    await waitFor(() =>
      expect(patientApi.getById).toHaveBeenCalledWith(
        'other',
        expect.any(AbortSignal),
      ),
    );
    expect(
      patientApi.getById.mock.calls.filter(([patientId]) => patientId === 'p'),
    ).toHaveLength(1);
  });

  it('loads only the selected patient identity on treatment instead of every worklist patient', async () => {
    const client = api();
    vi.mocked(client.worklist).mockResolvedValue({
      items: [{ ...visit, patientId: 'other' }],
      total: 1,
      startRequest: null,
      waitingTotal: 0,
    });
    const patientApi = {
      getById: vi
        .fn()
        .mockResolvedValue({ id: 'p', fullName: 'Nguyễn Minh An' }),
    };
    render(
      <ClinicalFeature
        api={client}
        session={session}
        patientApi={patientApi}
        initialVisitId={id}
        initialView="treatment"
      />,
    );
    await screen.findByRole('heading', { name: 'Nguyễn Minh An' });
    expect(patientApi.getById).toHaveBeenCalledTimes(1);
    expect(patientApi.getById.mock.calls[0][0]).toBe('p');
  });

  it('separates waiting tickets from assigned visits and submits the exact selected ticket version', async () => {
    const client = api();
    const queued = {
      ticketId: ticket.ticketId,
      appointmentId: 'a',
      patientId: 'p',
      doctorId: ticket.doctorId,
      doctorUserId: uid,
      departmentId: 'd',
      ticketType: 'FIRST' as const,
      state: 'WAITING' as const,
      version: 7,
    };
    vi.mocked(client.worklist).mockResolvedValue({
      items: [visit],
      total: 1,
      startRequest: null,
      waitingTickets: [queued],
      waitingTotal: 21,
    });
    vi.mocked(client.start).mockResolvedValue({
      requestId: id,
      operationId: id,
      state: 'PENDING',
      statusUrl: '/status',
    });
    render(
      <ClinicalFeature
        api={client}
        session={session}
        patients={{
          p: { id: 'p', fullName: 'Nguyễn Minh An', birthDate: '1998-06-15' },
        }}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Chọn vé ' + ticket.ticketId }),
    );
    expect(client.detail).not.toHaveBeenCalled();
    expect(
      (screen.getByRole('button', { name: 'Sau' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    expect(screen.getByText(/Đối chiếu họ tên và ngày sinh/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Nhận lượt khám/ }));
    await waitFor(() => expect(client.start).toHaveBeenCalled());
    expect(vi.mocked(client.start).mock.calls[0][0]).toEqual({
      ticketId: ticket.ticketId,
      doctorId: ticket.doctorId,
      expectedTicketVersion: 7,
    });
  });

  it('blocks receiving a waiting patient when the actual identity API denies the read', async () => {
    const client = api();
    vi.mocked(client.worklist).mockResolvedValue({
      items: [],
      total: 0,
      startRequest: null,
      waitingTickets: [
        {
          ticketId: ticket.ticketId,
          appointmentId: 'a',
          patientId: 'p',
          doctorId: ticket.doctorId,
          doctorUserId: uid,
          departmentId: 'd',
          ticketType: 'FIRST',
          state: 'WAITING',
          version: 1,
        },
      ],
      waitingTotal: 1,
    });
    const patientApi = {
      getById: vi.fn().mockRejectedValue(new Error('Forbidden')),
    };
    render(
      <ClinicalFeature
        api={client}
        session={session}
        patientApi={patientApi}
      />,
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Chọn vé ' + ticket.ticketId }),
    );
    await screen.findByText(/Chưa đọc được thông tin người bệnh/);
    expect(
      (
        screen.getByRole('button', {
          name: /Nhận lượt khám/,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(client.start).not.toHaveBeenCalled();
  });

  it('keeps the visit identifiable before exposing editable medical forms', async () => {
    const client = api();
    render(
      <ClinicalFeature
        api={client}
        session={session}
        initialVisitId={id}
        patientApi={{
          getById: vi.fn().mockRejectedValue(new Error('Unavailable')),
        }}
      />,
    );
    await screen.findByText(/Chỉ mở biểu mẫu khám khi/);
    expect(screen.queryByLabelText('Lý do khám & bệnh sử')).toBeNull();
    expect(client.saveDraft).not.toHaveBeenCalled();
  });

  it('retries demographics on refresh and clears names when access is revoked', async () => {
    const patientApi = {
      getById: vi
        .fn()
        .mockResolvedValue({ id: 'patient-a', fullName: 'Nguyễn Hoàng Nam' }),
    };
    const { result, rerender } = renderHook(
      ({ refresh }) =>
        usePatientSummaries(patientApi, ['patient-a'], undefined, refresh),
      { initialProps: { refresh: 0 } },
    );
    await waitFor(() =>
      expect(result.current.patients['patient-a']?.fullName).toBe(
        'Nguyễn Hoàng Nam',
      ),
    );
    patientApi.getById.mockRejectedValueOnce(
      Object.assign(new Error('Forbidden'), { status: 403 }),
    );
    rerender({ refresh: 1 });
    await waitFor(() =>
      expect(result.current.unavailable).toEqual(['patient-a']),
    );
    expect(result.current.patients['patient-a']).toBeUndefined();
    rerender({ refresh: 2 });
    await waitFor(() =>
      expect(result.current.patients['patient-a']?.fullName).toBe(
        'Nguyễn Hoàng Nam',
      ),
    );
    expect(result.current.unavailable).toEqual([]);
  });

  it('prioritizes the selected patient and reuses successful reads until refresh', async () => {
    const patientApi = {
      getById: vi.fn(async (id: string) => ({
        id,
        fullName: id,
        birthDate: '1990-01-01',
        relation: 'SELF' as const,
      })),
    };
    const { result, rerender } = renderHook(
      ({ ids, refresh }) =>
        usePatientSummaries(patientApi, ids, undefined, refresh),
      { initialProps: { ids: ['selected', 'a', 'b', 'c'], refresh: 0 } },
    );
    await waitFor(() =>
      expect(Object.keys(result.current.patients)).toHaveLength(4),
    );
    expect(patientApi.getById.mock.calls[0][0]).toBe('selected');
    rerender({ ids: ['c', 'selected', 'a', 'b'], refresh: 0 });
    await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(4));
    rerender({ ids: ['c', 'selected', 'a', 'b'], refresh: 1 });
    await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(8));
  });

  it('rejects a response containing another patient ID', async () => {
    const patientApi = {
      getById: vi
        .fn()
        .mockResolvedValue({ id: 'patient-b', fullName: 'Wrong patient' }),
    };
    const { result } = renderHook(() =>
      usePatientSummaries(patientApi, ['patient-a']),
    );
    await waitFor(() =>
      expect(result.current.unavailable).toEqual(['patient-a']),
    );
    expect(result.current.patients).toEqual({});
  });

  it('recovers once from a transient summary failure without retrying denied access', async () => {
    const reader = {
      getById: vi
        .fn()
        .mockRejectedValueOnce(
          Object.assign(new Error('Temporary'), { status: 503 }),
        )
        .mockResolvedValueOnce({
          id: 'a',
          fullName: 'Tên đã xác minh',
          birthDate: '1990-01-01',
          relation: 'SELF',
        }),
    };
    const { result } = renderHook(() => usePatientSummaries(reader, ['a']));
    await waitFor(
      () => expect(result.current.patients.a?.fullName).toBe('Tên đã xác minh'),
      { timeout: 2000 },
    );
    expect(reader.getById).toHaveBeenCalledTimes(2);
    expect(result.current.unavailable).toEqual([]);
  });

  it('keeps a pending patient read when IDs expand or change priority', async () => {
    let resolve!: (value: PatientProfile) => void;
    const patientApi = {
      getById: vi.fn((id: string, _signal?: AbortSignal) =>
        id === 'selected'
          ? new Promise<PatientProfile>((done) => {
              resolve = done;
            })
          : Promise.resolve({
              id,
              fullName: id,
              birthDate: '1990-01-01',
              relation: 'SELF' as const,
            }),
      ),
    };
    const { result, rerender } = renderHook(
      ({ ids }) => usePatientSummaries(patientApi, ids),
      { initialProps: { ids: ['selected'] } },
    );
    await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(1));
    const signal = patientApi.getById.mock.calls[0][1]!;
    rerender({ ids: ['other', 'selected', 'third'] });
    await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(3));
    // The retained request is still the sole read of the selected patient.
    expect(
      patientApi.getById.mock.calls.filter(([id]) => id === 'selected'),
    ).toHaveLength(1);
    expect(signal.aborted).toBe(false);
    await act(async () =>
      resolve({
        id: 'selected',
        fullName: 'Tên đã xác minh',
        birthDate: '1990-01-01',
        relation: 'SELF',
      }),
    );
    expect(result.current.patients.selected?.fullName).toBe('Tên đã xác minh');
  });

  it('clears old actor data immediately and ignores responses after cancellation', async () => {
    let finish!: (value: PatientProfile) => void;
    const first = {
      getById: vi.fn(
        (_id: string, _signal?: AbortSignal) =>
          new Promise<PatientProfile>((resolve) => {
            finish = resolve;
          }),
      ),
    };
    const second = {
      getById: vi.fn(async () => ({
        id: 'b',
        fullName: 'Người mới',
        birthDate: '1990-01-01',
        relation: 'SELF' as const,
      })),
    };
    const { result, rerender } = renderHook(
      ({ api, ids }) => usePatientSummaries(api, ids),
      { initialProps: { api: first as PatientReader, ids: ['a'] } },
    );
    await waitFor(() => expect(first.getById).toHaveBeenCalledTimes(1));
    rerender({ api: second, ids: ['b'] });
    expect(result.current.patients.a).toBeUndefined();
    expect(first.getById.mock.calls[0][1]?.aborted).toBe(true);
    await act(async () =>
      finish({
        id: 'a',
        fullName: 'Phản hồi cũ',
        birthDate: '1990-01-01',
        relation: 'SELF',
      }),
    );
    await waitFor(() =>
      expect(result.current.patients.b?.fullName).toBe('Người mới'),
    );
    expect(result.current.patients.a).toBeUndefined();
  });

  it('loads real demographics only for patients in the authorized worklist', async () => {
    const patientApi = {
      getById: vi.fn().mockResolvedValue({
        id: 'patient-a',
        fullName: 'Nguyễn Hoàng Nam',
        birthDate: '1988-06-14',
        sex: 'MALE',
      }),
    };
    const { result } = renderHook(() =>
      usePatientSummaries(patientApi, ['patient-a', 'patient-a']),
    );
    await waitFor(() =>
      expect(result.current.patients['patient-a']?.fullName).toBe(
        'Nguyễn Hoàng Nam',
      ),
    );
    expect(patientApi.getById).toHaveBeenCalledTimes(1);
    expect(patientApi.getById).toHaveBeenCalledWith(
      'patient-a',
      expect.any(AbortSignal),
    );
    expect(patientDemographics(result.current.patients['patient-a'])).toContain(
      '14/06/1988',
    );
  });

  it('does not substitute another patient or invented demographics after a denied read', async () => {
    const patientApi = {
      getById: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error('Forbidden'), { status: 403 }),
        ),
    };
    const { result } = renderHook(() =>
      usePatientSummaries(patientApi, ['patient-a']),
    );
    await waitFor(() =>
      expect(result.current.unavailable).toEqual(['patient-a']),
    );
    expect(result.current.patients).toEqual({});
    expect(patientDemographics()).toBe('');
    expect(
      patientDemographics({ id: 'patient-a', birthDate: '2026-02-31' }),
    ).toBe('');
  });

  it('uses the corrected ticket selection after a definitive start conflict', async () => {
    const client = api();
    vi.mocked(client.start).mockRejectedValueOnce(
      new ApiError(409, 'TICKET_VERSION_CONFLICT', 'Vé đã thay đổi'),
    );
    const view = render(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={ticket}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
    await screen.findByRole('alert');
    const previous = vi.mocked(client.start).mock.calls[0];
    vi.mocked(client.start).mockResolvedValue({
      requestId: id,
      operationId: id,
      state: 'PENDING',
      statusUrl: '',
    });
    view.rerender(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={{ ...ticket, expectedTicketVersion: 2 }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
    await waitFor(() => expect(client.start).toHaveBeenCalledTimes(2));
    const next = vi.mocked(client.start).mock.calls[1];
    expect(next[0].expectedTicketVersion).toBe(2);
    expect(next[1]).not.toBe(previous[1]);
  });
  it('keeps the same start body and key after an ambiguous network failure', async () => {
    const client = api();
    vi.mocked(client.start).mockRejectedValue(new Error('network interrupted'));
    const view = render(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={ticket}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
    await screen.findByRole('alert');
    const previous = vi.mocked(client.start).mock.calls[0];
    view.rerender(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={{ ...ticket, expectedTicketVersion: 2 }}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Thử lại yêu cầu nhận lượt' }),
    );
    await waitFor(() => expect(client.start).toHaveBeenCalledTimes(2));
    expect(vi.mocked(client.start).mock.calls[1]).toEqual(previous);
  });
  it('shows pending and opens a visit only after ACCEPTED', async () => {
    const client = api();
    let accept: (value: any) => void = () => {};
    vi.mocked(client.start).mockResolvedValue({
      requestId: id,
      operationId: id,
      state: 'PENDING',
      statusUrl: '/api/v1/clinical/worklist?operationId=' + id,
    });
    vi.mocked(client.worklist).mockImplementation((q) =>
      q.operationId
        ? new Promise((resolve) => {
            accept = resolve;
          })
        : Promise.resolve({ items: [], total: 0, startRequest: null }),
    );
    render(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={ticket}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
    await screen.findByText(/Đang tiếp nhận lượt khám/);
    expect(client.detail).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(client.worklist).toHaveBeenCalledWith(
        expect.objectContaining({ operationId: id }),
        expect.any(AbortSignal),
      ),
    );
    accept({
      items: [visit],
      total: 1,
      startRequest: {
        requestId: id,
        operationId: id,
        state: 'ACCEPTED',
        statusUrl: '',
        visitId: id,
      },
    });
    await screen.findByLabelText('Lý do khám & bệnh sử');
    expect(client.detail).toHaveBeenCalledWith(id, expect.any(AbortSignal));
  });
  it('displays rejected claims without opening a visit', async () => {
    const client = api();
    vi.mocked(client.start).mockResolvedValue({
      requestId: id,
      operationId: id,
      state: 'PENDING',
      statusUrl: '',
    });
    vi.mocked(client.worklist).mockImplementation((q) =>
      Promise.resolve({
        items: [],
        total: 0,
        startRequest: q.operationId
          ? {
              requestId: id,
              operationId: id,
              state: 'REJECTED',
              statusUrl: '',
              reasonCode: 'TICKET_ALREADY_CLAIMED',
            }
          : null,
      }),
    );
    render(
      <ClinicalFeature
        api={client}
        session={session}
        selectedTicket={ticket}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
    await screen.findByText(/TICKET_ALREADY_CLAIMED/);
    expect(client.detail).not.toHaveBeenCalled();
  });
  it('retains draft, version and retry key across a transport refresh', async () => {
    const client = api();
    vi.mocked(client.saveDraft).mockRejectedValue(
      new ApiError(503, 'SERVICE_UNAVAILABLE', 'Thử lại'),
    );
    const view = render(<ClinicalFeature api={client} session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: /Mở lượt/ }));
    fireEvent.change(await screen.findByLabelText('Lý do khám & bệnh sử'), {
      target: { value: 'Bản nháp cần giữ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await screen.findByRole('alert');
    const first = vi.mocked(client.saveDraft).mock.calls[0];
    expect(first[1]).toEqual({
      symptoms: 'Bản nháp cần giữ',
      findings: '',
      assessment: '',
      diagnosis: '',
      expectedVersion: 1,
    });
    const refreshed = {
      ...client,
      saveDraft: vi
        .fn()
        .mockResolvedValue({ visitId: id, version: 2, state: 'IN_PROGRESS' }),
    };
    view.rerender(<ClinicalFeature api={refreshed} session={session} />);
    expect(
      (screen.getByLabelText('Lý do khám & bệnh sử') as HTMLTextAreaElement)
        .value,
    ).toBe('Bản nháp cần giữ');
    fireEvent.click(
      screen.getByRole('button', { name: 'Thử lại yêu cầu lưu' }),
    );
    await waitFor(() => expect(refreshed.saveDraft).toHaveBeenCalled());
    expect(refreshed.saveDraft.mock.calls[0][2]).toBe(first[2]);
  });
  it('keeps local text after 409 and offers an explicit reload', async () => {
    const client = api();
    vi.mocked(client.saveDraft).mockRejectedValue(
      new ApiError(409, 'VISIT_VERSION_CONFLICT', 'Lượt đã thay đổi'),
    );
    render(<ClinicalFeature api={client} session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: /Mở lượt/ }));
    fireEvent.change(await screen.findByLabelText('Chẩn đoán'), {
      target: { value: 'Chưa lưu' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
    await screen.findByRole('alert');
    expect(
      (screen.getByLabelText('Chẩn đoán') as HTMLTextAreaElement).value,
    ).toBe('Chưa lưu');
    expect(
      screen.getByRole('button', { name: /Xem lại bản đã lưu/ }),
    ).toBeTruthy();
  });
  it('does not query or show doctor drafts to patients', () => {
    const client = api();
    render(
      <ClinicalFeature
        api={client}
        session={{ userId: uid, actorType: 'PATIENT' }}
      />,
    );
    expect(screen.getByText(/chỉ dành cho bác sĩ/)).toBeTruthy();
    expect(client.worklist).not.toHaveBeenCalled();
  });
});
it('keeps Idempotency-Key and correlation error at the API boundary', async () => {
  const transport = vi.fn().mockResolvedValue(
    new Response(
      JSON.stringify({
        error: { code: 'VISIT_VERSION_CONFLICT', message: 'Changed' },
        meta: { correlationId: 'trace-1' },
      }),
      { status: 409 },
    ),
  );
  const client = createClinicalApi(transport);
  await expect(
    client.saveDraft(
      id,
      {
        symptoms: '',
        findings: '',
        assessment: '',
        diagnosis: '',
        expectedVersion: 1,
      },
      id,
    ),
  ).rejects.toMatchObject({
    status: 409,
    code: 'VISIT_VERSION_CONFLICT',
    correlationId: 'trace-1',
  });
  expect(transport.mock.calls[0][0]).toBe(`/api/v1/visits/${id}/draft`);
  expect(transport.mock.calls[0][1].headers['Idempotency-Key']).toBe(id);
});

it('loads the selected patient name alongside treatment detail, not after it', async () => {
  const client = api();
  client.detail = vi.fn(() => new Promise<never>(() => {}));
  const patientApi = {
    getById: vi
      .fn()
      .mockResolvedValue({ id: 'p', fullName: 'Nguyễn An', relation: 'SELF' }),
  };
  render(
    <ClinicalFeature
      api={client}
      session={session}
      initialView="treatment"
      initialVisitId={id}
      patientApi={patientApi}
    />,
  );
  await waitFor(() =>
    expect(patientApi.getById).toHaveBeenCalledWith(
      'p',
      expect.any(AbortSignal),
    ),
  );
  expect(client.detail).toHaveBeenCalledTimes(1);
});
