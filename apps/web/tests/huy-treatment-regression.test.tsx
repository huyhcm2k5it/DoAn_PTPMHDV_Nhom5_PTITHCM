import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { TreatmentPanel } from '../src/features/clinical/TreatmentPanel';
import { DiagnosticFeature } from '../src/features/diagnostic/DiagnosticFeature';
import { ResultEditor } from '../src/features/diagnostic/ResultEditor';
import { createClinicalApi, ApiError } from '../src/features/clinical/api';
import { ClinicalFeature } from '../src/features/clinical/ClinicalFeature';
import { act } from '@testing-library/react';
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function () {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function () {
      this.removeAttribute('open');
    },
  });
});
afterEach(cleanup);
it('shows the reviewer reason while editing a result returned for rework', () => {
  render(
    <ResultEditor
      api={
        {
          createResult: vi.fn(),
          updateResult: vi.fn(),
          transitionResult: vi.fn(),
        } as any
      }
      order={
        {
          id: 'order',
          state: 'SPECIMEN_COLLECTED',
          tests: [
            { testId: 'test', code: 'GLU', name: 'Đường huyết', revision: 1 },
          ],
        } as any
      }
      result={{
        id: 'result',
        orderId: 'order',
        specimenId: 'specimen',
        revision: 1,
        state: 'REWORK',
        enteredBy: 'tech',
        version: 3,
        items: [],
        reworkReason: 'Đối chiếu lại đơn vị trên máy xét nghiệm.',
      }}
      session={{
        userId: 'tech',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
      onChanged={() => {}}
      onDirty={() => {}}
      unavailable={false}
    />,
  );
  expect(
    screen.getByText(/Đối chiếu lại đơn vị trên máy xét nghiệm/),
  ).toBeTruthy();
});
async function addMedicine() {
  fireEvent.change(
    screen.getByPlaceholderText('Nhập tên hoặc mã thuốc để thêm vào đơn…'),
    {
      target: { value: 'Para' },
    },
  );
  fireEvent.click(await screen.findByRole('button', { name: /Paracetamol/ }));
}
it('explains the missing dose before saving and keeps signing locked until the draft is saved', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  await addMedicine();
  const dose = screen.getByLabelText('Liều dùng Paracetamol');
  const save = screen.getByRole('button', { name: 'Lưu toa nháp' });
  expect(dose.getAttribute('aria-invalid')).toBe('true');
  expect(
    document.getElementById(dose.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toBe('Cần nhập liều dùng.');
  expect(save.hasAttribute('disabled')).toBe(true);
  fireEvent.change(dose, { target: { value: 'Nội dung kiểm thử' } });
  expect(save.hasAttribute('disabled')).toBe(false);
  expect(
    screen
      .getByRole('button', { name: 'Ký kết luận khám' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(api.createPrescription).not.toHaveBeenCalled();
});
function confirmSigning() {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Xác nhận ký',
    }),
  );
}

const detail: any = {
  visit: {
    id: 'visit',
    patientId: 'patient',
    state: 'IN_PROGRESS',
    version: 2,
  },
  notes: [
    {
      id: 'note',
      diagnosis: 'Viêm họng',
      symptoms: '',
      findings: '',
      assessment: '',
    },
  ],
  prescriptions: [],
  labRequests: [],
};
function treatment() {
  return {
    medicines: vi
      .fn()
      .mockResolvedValue([
        { code: 'PAR', name: 'Paracetamol', status: 'ACTIVE' },
      ]),
    labTests: vi
      .fn()
      .mockResolvedValue([
        { id: 'test', name: 'Huyết học', revision: 1, status: 'ACTIVE' },
      ]),
    createPrescription: vi.fn().mockResolvedValue({
      prescription: { id: 'rx', state: 'DRAFT', version: 1, lines: [] },
    }),
    updatePrescription: vi.fn(),
    deletePrescription: vi.fn(),
    finalizePrescription: vi.fn(),
    complete: vi
      .fn()
      .mockResolvedValue({ visitId: 'visit', state: 'SIGNED', version: 3 }),
    requestLab: vi.fn().mockResolvedValue({
      requestId: 'req',
      state: 'PENDING',
      statusUrl: '/api/v1/visits/visit',
    }),
  };
}
it('keeps LAB pending as pending and submits only Catalog IDs/revisions', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  fireEvent.click(await screen.findByRole('checkbox', { name: /Huyết học/ }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Gửi chỉ định xét nghiệm' }),
  );
  await waitFor(() => expect(api.requestLab).toHaveBeenCalledTimes(1));
  expect(api.requestLab.mock.calls[0][1]).toEqual({
    tests: [{ testId: 'test', revision: 1 }],
  });
  expect(await screen.findByText(/Đã tiếp nhận yêu cầu chỉ định/)).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: 'Ký kết luận khám' })
      .hasAttribute('disabled'),
  ).toBe(true);
});
it('preserves mutation body and key during an ambiguous retry', async () => {
  const api = treatment();
  api.createPrescription.mockRejectedValue(new Error('network'));
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  await addMedicine();
  fireEvent.change(screen.getByLabelText('Liều dùng Paracetamol'), {
    target: { value: '1 viên' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu toa nháp' }));
  await screen.findByRole('alert');
  const first = api.createPrescription.mock.calls[0];
  expect(
    screen.getByLabelText('Liều dùng Paracetamol').hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại cùng yêu cầu' }));
  await waitFor(() => expect(api.createPrescription).toHaveBeenCalledTimes(2));
  expect(api.createPrescription.mock.calls[1]).toEqual(first);
});
it('signing visit does not silently finalize a prescription', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ký kết luận khám' }));
  confirmSigning();
  await waitFor(() => expect(api.complete).toHaveBeenCalledTimes(1));
  expect(api.finalizePrescription).not.toHaveBeenCalled();
});
it('lets the doctor prepare and save medicine while the independent LAB catalog is still pending', async () => {
  const api = treatment();
  api.labTests.mockImplementation(() => new Promise(() => {}));
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  await addMedicine();
  fireEvent.change(screen.getByLabelText('Liều dùng Paracetamol'), {
    target: { value: 'Nội dung kiểm thử' },
  });
  expect(
    screen
      .getByRole('button', { name: 'Lưu toa nháp' })
      .hasAttribute('disabled'),
  ).toBe(false);
  expect(screen.getByText('Đang tải xét nghiệm…')).toBeTruthy();
  expect(api.createPrescription).not.toHaveBeenCalled();
});
it('lets the doctor submit LAB without waiting for the independent medicine catalog', async () => {
  const api = treatment();
  api.medicines.mockImplementation(() => new Promise(() => {}));
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  fireEvent.click(await screen.findByRole('checkbox', { name: /Huyết học/ }));
  fireEvent.click(
    screen.getByRole('button', { name: 'Gửi chỉ định xét nghiệm' }),
  );
  await waitFor(() => expect(api.requestLab).toHaveBeenCalledTimes(1));
  expect(api.requestLab.mock.calls[0][1]).toEqual({
    tests: [{ testId: 'test', revision: 1 }],
  });
});
it('does not fetch editing catalogs when the conclusion is signed and only prescription finalization remains', () => {
  const api = treatment();
  render(
    <TreatmentPanel
      api={api}
      detail={{
        ...detail,
        visit: { ...detail.visit, state: 'SIGNED' },
        prescriptions: [
          {
            id: 'rx',
            state: 'DRAFT',
            version: 1,
            revision: 1,
            visitId: 'visit',
            patientId: 'patient',
            lines: [
              {
                medicineCode: 'MED-01',
                nameSnapshot: 'Paracetamol',
                doseText: 'Nội dung kiểm thử',
                quantity: 1,
              },
            ],
          },
        ],
      }}
      onChanged={() => {}}
    />,
  );
  expect(api.medicines).not.toHaveBeenCalled();
  expect(api.labTests).not.toHaveBeenCalled();
  expect(
    screen
      .getByRole('button', { name: 'Ký toa thuốc' })
      .hasAttribute('disabled'),
  ).toBe(false);
});
it('does not reload a created LAB order every two seconds while waiting for results', async () => {
  vi.useFakeTimers();
  try {
    const value = {
      ...detail,
      visit: { ...detail.visit, state: 'WAITING_LAB' },
      labRequests: [
        { requestId: 'request', state: 'CREATED', orderId: 'order' },
      ],
    };
    const client: any = {
      worklist: vi.fn().mockResolvedValue({
        items: [value.visit],
        total: 1,
        startRequest: null,
      }),
      detail: vi.fn().mockResolvedValue(value),
      start: vi.fn(),
      saveDraft: vi.fn(),
    };
    render(
      <ClinicalFeature
        api={client}
        session={{ userId: 'doctor', actorType: 'DOCTOR' }}
        initialVisitId="visit"
      />,
    );
    await act(async () => {});
    expect(client.detail).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100);
    });
    expect(client.detail).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(client.detail).toHaveBeenCalledTimes(2);
  } finally {
    cleanup();
    vi.useRealTimers();
  }
});
it('explains both disabled signatures for a visit waiting for LAB with no prescription', async () => {
  const api = treatment();
  render(
    <TreatmentPanel
      api={api}
      detail={{
        ...detail,
        visit: { ...detail.visit, state: 'WAITING_LAB' },
        labRequests: [{ requestId: 'request', state: 'CREATED', tests: [] }],
      }}
      onChanged={() => {}}
    />,
  );
  const conclusion = screen.getByRole('button', { name: 'Ký kết luận khám' });
  const prescription = screen.getByRole('button', { name: 'Ký toa thuốc' });
  expect(conclusion.hasAttribute('disabled')).toBe(true);
  expect(prescription.hasAttribute('disabled')).toBe(true);
  expect(
    document.getElementById(conclusion.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toMatch(/Chờ tất cả xét nghiệm/);
  expect(
    document.getElementById(prescription.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toMatch(/Thêm thuốc, nhập liều dùng và số lượng/);
  await addMedicine();
  expect(
    document.getElementById(prescription.getAttribute('aria-describedby')!)
      ?.textContent,
  ).toMatch(/Lưu toa nháp trước/);
  expect(api.complete).not.toHaveBeenCalled();
  expect(api.finalizePrescription).not.toHaveBeenCalled();
});
function lab() {
  return {
    list: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'order',
          patientId: 'patient',
          tests: [],
          state: 'PAID',
          chargeState: 'PAID',
          version: 1,
        },
      ],
      total: 1,
    }),
    detail: vi.fn().mockResolvedValue({
      order: {
        id: 'order',
        patientId: 'patient',
        tests: [],
        state: 'PAID',
        chargeState: 'PENDING',
        version: 1,
      },
      specimens: [],
    }),
    collect: vi.fn(),
    reject: vi.fn(),
    recollect: vi.fn(),
  };
}
it('denies lab mutations to review-only staff and does not claim payment sync', async () => {
  const api = lab();
  render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'review',
        actorType: 'STAFF',
        capabilities: ['LAB_REVIEW'],
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Mở order order' }),
  );
  await screen.findByText(/Đang chờ xác nhận thanh toán/);
  expect(screen.queryByRole('button', { name: 'Lấy mẫu' })).toBeNull();
  expect(api.collect).not.toHaveBeenCalled();
});
it('does not load LAB data for patient', () => {
  const api = lab();
  render(
    <DiagnosticFeature
      api={api}
      session={{ userId: 'p', actorType: 'PATIENT', capabilities: [] }}
    />,
  );
  expect(api.list).not.toHaveBeenCalled();
});
it('refreshes the signing lease while retaining the mutation key and body', async () => {
  const transport = vi.fn().mockImplementation(
    async () =>
      new Response(
        JSON.stringify({ data: { visitId: 'v', state: 'SIGNED', version: 3 } }),
        {
          status: 200,
        },
      ),
  );
  const lease = vi
    .fn()
    .mockResolvedValueOnce('lease-one')
    .mockResolvedValueOnce('lease-two');
  const api = createClinicalApi(transport, { authorizationLease: lease });
  await api.treatment!.complete('v', { expectedVersion: 2 }, 'intent');
  await api.treatment!.complete('v', { expectedVersion: 2 }, 'intent');
  expect(lease).toHaveBeenNthCalledWith(1, 'CL-010', 'v');
  const first = transport.mock.calls[0][1],
    second = transport.mock.calls[1][1];
  expect(new Headers(first.headers).get('X-Authorization-Lease')).toBe(
    'lease-one',
  );
  expect(new Headers(second.headers).get('X-Authorization-Lease')).toBe(
    'lease-two',
  );
  expect(second.body).toBe(first.body);
  expect(new Headers(second.headers).get('Idempotency-Key')).toBe('intent');
});
it('preserves the signing intent when the authorization lease expires', async () => {
  const api = treatment();
  api.complete
    .mockRejectedValueOnce(
      new ApiError(401, 'AUTHZ_LEASE_EXPIRED', 'Lease expired'),
    )
    .mockResolvedValueOnce({ visitId: 'visit', state: 'SIGNED', version: 3 });
  render(<TreatmentPanel api={api} detail={detail} onChanged={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ký kết luận khám' }));
  confirmSigning();
  fireEvent.click(
    await screen.findByRole('button', { name: 'Thử lại cùng yêu cầu' }),
  );
  await waitFor(() => expect(api.complete).toHaveBeenCalledTimes(2));
  expect(api.complete.mock.calls[1]).toEqual(api.complete.mock.calls[0]);
});
it('edits and deletes a draft with the observed version, and finalizes only after signing', async () => {
  const api = treatment();
  api.updatePrescription.mockResolvedValue({
    prescription: {
      id: 'rx123456',
      state: 'DRAFT',
      version: 5,
      lines: [
        {
          medicineCode: 'PAR',
          nameSnapshot: 'Paracetamol',
          doseText: '2 viên',
          quantity: 2,
        },
      ],
    },
  });
  api.deletePrescription.mockResolvedValue({});
  api.finalizePrescription.mockResolvedValue({});
  const rx = {
    id: 'rx123456',
    visitId: 'visit',
    patientId: 'patient',
    state: 'DRAFT',
    version: 4,
    revision: 1,
    lines: [
      {
        medicineCode: 'PAR',
        nameSnapshot: 'Paracetamol',
        doseText: '1 viên',
        quantity: 2,
      },
    ],
  };
  const view = render(
    <TreatmentPanel
      api={api}
      detail={{ ...detail, prescriptions: [rx] }}
      onChanged={() => {}}
    />,
  );
  await screen.findByLabelText('Liều dùng Paracetamol');
  fireEvent.change(screen.getByLabelText('Liều dùng Paracetamol'), {
    target: { value: '2 viên' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu toa nháp' }));
  await waitFor(() => expect(api.updatePrescription).toHaveBeenCalledTimes(1));
  expect(api.updatePrescription.mock.calls[0][1]).toMatchObject({
    expectedVersion: 4,
    lines: [
      {
        medicineCode: 'PAR',
        nameSnapshot: 'Paracetamol',
        doseText: '2 viên',
        quantity: 2,
      },
    ],
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xóa toa nháp này' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Xóa toa nháp',
    }),
  );
  await waitFor(() => expect(api.deletePrescription).toHaveBeenCalledTimes(1));
  expect(api.deletePrescription.mock.calls[0].slice(0, 2)).toEqual([
    'rx123456',
    5,
  ]);
  view.unmount();
  render(
    <TreatmentPanel
      api={api}
      detail={{
        ...detail,
        visit: { ...detail.visit, state: 'SIGNED' },
        prescriptions: [rx],
      }}
      onChanged={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Ký toa thuốc' }));
  confirmSigning();
  await waitFor(() =>
    expect(api.finalizePrescription).toHaveBeenCalledTimes(1),
  );
  expect(api.finalizePrescription.mock.calls[0][1]).toEqual({
    expectedVersion: 4,
  });
});
it('rejects with a reason and version then recollects the same order', async () => {
  const api = lab();
  const specimen = {
    id: 'sample',
    orderId: 'order',
    state: 'COLLECTED',
    sequence: 1,
    barcode: 'BAR1',
    version: 7,
    collectedBy: 'tech',
    collectedAt: '2026-11-04T00:00:00Z',
  };
  api.detail.mockResolvedValueOnce({
    order: {
      id: 'order',
      patientId: 'patient',
      tests: [],
      state: 'SPECIMEN_COLLECTED',
      chargeState: 'PAID',
      version: 1,
    },
    specimens: [specimen],
  });
  api.reject.mockResolvedValue({
    specimen: { ...specimen, state: 'REJECTED' },
  });
  api.detail.mockResolvedValue({
    order: {
      id: 'order',
      patientId: 'patient',
      tests: [],
      state: 'SPECIMEN_REJECTED',
      chargeState: 'PAID',
      version: 2,
    },
    specimens: [
      { ...specimen, state: 'REJECTED', version: 8, reasonCode: 'HEMOLYSIS' },
    ],
  });
  api.recollect.mockResolvedValue({
    specimen: { ...specimen, id: 'sample2', sequence: 2 },
  });
  render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'tech',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Mở order order' }),
  );
  fireEvent.click(await screen.findByText('Lịch sử mẫu bệnh phẩm (1)'));
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối mẫu' }));
  fireEvent.change(await screen.findByLabelText('Lý do từ chối mẫu'), {
    target: { value: 'HEMOLYSIS' },
  });
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Từ chối mẫu',
    }),
  );
  await waitFor(() => expect(api.reject).toHaveBeenCalledTimes(1));
  expect(api.reject.mock.calls[0].slice(0, 2)).toEqual([
    'sample',
    { reasonCode: 'HEMOLYSIS', expectedVersion: 7 },
  ]);
  fireEvent.click(await screen.findByRole('button', { name: 'Lấy lại mẫu' }));
  await waitFor(() => expect(api.recollect).toHaveBeenCalledTimes(1));
  expect(api.recollect.mock.calls[0][0]).toBe('order');
  expect(api.collect).not.toHaveBeenCalled();
});
it('polls pending LAB without discarding draft text', async () => {
  const visit = {
    id: 'visit',
    patientId: 'patient',
    state: 'LAB_REQUEST_PENDING',
    version: 2,
    startedAt: '2026-11-04T00:00:00Z',
  };
  const original = {
    ...detail,
    visit,
    labRequests: [{ requestId: 'pending-request', state: 'PENDING' }],
  };
  const client: any = {
    worklist: vi
      .fn()
      .mockResolvedValue({ items: [visit], total: 1, startRequest: null }),
    start: vi.fn(),
    saveDraft: vi.fn(),
    treatment: treatment(),
    detail: vi
      .fn()
      .mockResolvedValueOnce(original)
      .mockResolvedValue({
        ...original,
        visit: { ...visit, state: 'WAITING_LAB', version: 3 },
        labRequests: [
          { requestId: 'pending-request', state: 'CREATED', orderId: 'order' },
        ],
      }),
  };
  render(
    <ClinicalFeature
      api={client}
      session={{ userId: 'doctor', actorType: 'DOCTOR' }}
    />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Mở lượt visit' }));
  fireEvent.change(await screen.findByLabelText('Lý do khám & bệnh sử'), {
    target: { value: 'Giữ nguyên nội dung đang viết' },
  });
  await waitFor(() => expect(client.detail).toHaveBeenCalledTimes(2), {
    timeout: 4000,
  });
  expect(
    (screen.getByLabelText('Lý do khám & bệnh sử') as HTMLTextAreaElement)
      .value,
  ).toBe('Giữ nguyên nội dung đang viết');
  expect((await screen.findAllByText('Chờ xét nghiệm')).length).toBeGreaterThan(
    0,
  );
});
it('preserves prescription text after a conflict until an explicit reload', async () => {
  const api = treatment(),
    changed = vi.fn();
  api.createPrescription.mockRejectedValue(
    new ApiError(409, 'STATE_CONFLICT', 'Reload required'),
  );
  render(<TreatmentPanel api={api} detail={detail} onChanged={changed} />);
  await addMedicine();
  fireEvent.change(screen.getByLabelText('Liều dùng Paracetamol'), {
    target: { value: 'Nội dung chưa lưu' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu toa nháp' }));
  await screen.findByRole('alert');
  expect(
    (screen.getByLabelText('Liều dùng Paracetamol') as HTMLInputElement).value,
  ).toBe('Nội dung chưa lưu');
  expect(changed).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', {
      name: 'Tải lại phiên bản mới, giữ nội dung đang soạn',
    }),
  );
  expect(changed).toHaveBeenCalledTimes(1);
});
it('ignores an old LAB detail response after the session changes', async () => {
  const api = lab();
  let resolve!: (value: any) => void;
  api.detail.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const view = render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'tech-a',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Mở order order' }),
  );
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(1));
  view.rerender(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'tech-b',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  await act(async () =>
    resolve({
      order: {
        id: 'order',
        patientId: 'PRIVATE-OLD-PATIENT',
        state: 'PAID',
        chargeState: 'PAID',
        version: 1,
      },
      specimens: [],
    }),
  );
  expect(screen.queryByText(/PRIVATE-OLD-PATIENT/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Lấy mẫu' })).toBeNull();
});
