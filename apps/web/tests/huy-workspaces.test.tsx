import { AppLayout, homeForSession } from '../src/app/App';
import React from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { ClinicalRoute } from '../src/features/clinical/ClinicalRoute';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { TreatmentPanel } from '../src/features/clinical/TreatmentPanel';
import { ResultEditor } from '../src/features/diagnostic/ResultEditor';
import { DiagnosticFeature } from '../src/features/diagnostic/DiagnosticFeature';
import { DraftEditor } from '../src/features/clinical/DraftEditor';
import { ClinicalFeature } from '../src/features/clinical/ClinicalFeature';
import {
  createDiagnosticApi,
  DiagnosticError,
} from '../src/features/diagnostic/api';
import { ApiError } from '../src/features/clinical/api';
import type {
  ClinicalApi,
  ClinicalTreatmentApi,
  VisitDetail,
} from '../src/features/clinical/types';
import type {
  DiagnosticApi,
  DiagnosticOrder,
  LabResult,
} from '../src/features/diagnostic/types';

beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    value: function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    },
  });
});
afterEach(cleanup);

const detail: VisitDetail = {
  visit: {
    id: 'visit',
    appointmentId: 'appt',
    patientId: 'patient',
    doctorUserId: 'doctor',
    departmentId: 'dep',
    claimId: 'claim',
    state: 'IN_PROGRESS',
    version: 2,
    returnRound: 0,
    startedAt: '2026-11-20T01:00:00Z',
  },
  notes: [
    {
      id: 'note',
      visitId: 'visit',
      revision: 1,
      symptoms: 'Đau họng',
      findings: '',
      assessment: '',
      diagnosis: 'Viêm họng',
      authorUserId: 'doctor',
      savedAt: '',
    },
  ],
  prescriptions: [],
  labRequests: [],
};
it('requires an explicit visit selection when opening the treatment route without a visit ID', async () => {
  const api = {
    worklist: vi.fn().mockResolvedValue({
      items: [detail.visit],
      total: 1,
      startRequest: null,
    }),
    detail: vi.fn(),
    start: vi.fn(),
    saveDraft: vi.fn(),
  } as ClinicalApi;
  render(
    <ClinicalFeature
      api={api}
      session={{ userId: 'doctor', actorType: 'DOCTOR' }}
      initialView="treatment"
    />,
  );
  await screen.findByRole('button', { name: 'Mở lượt visit' });
  expect(api.detail).not.toHaveBeenCalled();
  expect(
    screen.getByRole('heading', {
      name: 'Chọn lượt khám để chỉ định và kê đơn',
    }),
  ).toBeTruthy();
});
it('reloads the same visit after Appointment accepts its return ticket', async () => {
  const operation = {
    requestId: 'op',
    operationId: 'op',
    state: 'ACCEPTED' as const,
    statusUrl: '',
    visitId: detail.visit.id,
  };
  const api: ClinicalApi = {
    worklist: vi.fn().mockImplementation(async (q) => ({
      items: [detail.visit],
      total: 1,
      startRequest: q.operationId ? operation : null,
    })),
    start: vi.fn().mockResolvedValue({ ...operation, state: 'PENDING' }),
    detail: vi
      .fn()
      .mockResolvedValueOnce({
        ...detail,
        visit: { ...detail.visit, state: 'RETURN_READY' },
      })
      .mockResolvedValue({
        ...detail,
        visit: { ...detail.visit, returnRound: 1, version: 3 },
      }),
    saveDraft: vi.fn(),
  };
  render(
    <ClinicalFeature
      api={api}
      session={{ userId: 'doctor', actorType: 'DOCTOR' }}
      selectedTicket={{
        ticketId: 'ticket',
        doctorId: 'doctor',
        expectedTicketVersion: 3,
      }}
    />,
  );
  await screen.findByLabelText('Chẩn đoán');
  fireEvent.click(screen.getByRole('button', { name: 'Nhận lượt khám' }));
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(2));
});
function treatment(): ClinicalTreatmentApi {
  return {
    medicines: vi
      .fn()
      .mockResolvedValue([
        { code: 'PAR', name: 'Paracetamol', status: 'ACTIVE' },
      ]),
    labTests: vi.fn().mockResolvedValue([
      {
        id: 'test',
        code: 'CBC',
        name: 'Huyết học',
        revision: 2,
        status: 'ACTIVE',
      },
    ]),
    createPrescription: vi.fn().mockRejectedValue(new Error('network')),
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

it('keeps medicine selection available when the LAB catalog fails', async () => {
  const api = treatment();
  vi.mocked(api.labTests).mockRejectedValue(
    new Error('LAB catalog unavailable'),
  );
  render(<TreatmentPanel api={api} detail={detail} onChanged={vi.fn()} />);
  await screen.findByText('Không tải được danh mục xét nghiệm.');
  fireEvent.change(
    screen.getByPlaceholderText('Nhập tên hoặc mã thuốc để thêm vào đơn…'),
    { target: { value: 'Para' } },
  );
  expect(
    await screen.findByRole('button', { name: /Paracetamol/ }),
  ).toBeTruthy();
  expect(api.requestLab).not.toHaveBeenCalled();
});

it('keeps the acknowledged draft version while the parent still holds older data', async () => {
  const api: ClinicalApi = {
    worklist: vi.fn(),
    start: vi.fn(),
    detail: vi.fn(),
    saveDraft: vi.fn().mockResolvedValue({
      visitId: detail.visit.id,
      version: 3,
      state: 'IN_PROGRESS',
    }),
  };
  render(
    <DraftEditor
      api={api}
      detail={detail}
      onDirty={vi.fn()}
      onContinue={vi.fn()}
      onReload={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  const diagnosis = screen.getByLabelText('Chẩn đoán');
  fireEvent.change(diagnosis, { target: { value: 'Chẩn đoán đã lưu mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
  await screen.findByText('Đã lưu bệnh án nháp.');
  expect((diagnosis as HTMLTextAreaElement).value).toBe('Chẩn đoán đã lưu mới');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
  await waitFor(() => expect(api.saveDraft).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.saveDraft).mock.calls[1][1].expectedVersion).toBe(3);
});

it('removes previously loaded LAB details when refreshing returns revoked access', async () => {
  const order: DiagnosticOrder = {
    id: 'order-revoked',
    visitId: 'visit',
    patientId: 'patient',
    doctorId: 'doctor',
    state: 'PENDING_PAYMENT',
    version: 1,
    chargeState: 'CREATED',
    tests: [{ testId: 'test', code: 'CBC', name: 'Huyết học', revision: 1 }],
  };
  const api: DiagnosticApi = {
    list: vi.fn().mockResolvedValue({ items: [order], total: 1 }),
    detail: vi
      .fn()
      .mockResolvedValueOnce({ order, specimens: [], results: [] })
      .mockRejectedValue(
        new DiagnosticError(403, 'FORBIDDEN', 'Access revoked'),
      ),
    collect: vi.fn(),
    reject: vi.fn(),
    recollect: vi.fn(),
  };
  render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'lab',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Kiểm tra thanh toán' }),
  );
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(2));
  await waitFor(() => {
    expect(
      screen.queryByRole('region', { name: 'Chi tiết xét nghiệm' }),
    ).toBeNull();
  });
});
it('opens a matching order after changing the LAB state filter instead of retaining another patient detail', async () => {
  const paid: DiagnosticOrder = {
    id: 'paid-order',
    visitId: 'v-paid',
    patientId: 'p-paid',
    doctorId: 'doctor',
    state: 'PAID',
    version: 1,
    chargeState: 'PAID',
    tests: [
      {
        testId: 'test',
        code: 'CBC',
        name: 'Xét nghiệm đã thu tiền',
        revision: 1,
      },
    ],
  };
  const unpaid: DiagnosticOrder = {
    ...paid,
    id: 'unpaid-order',
    patientId: 'p-unpaid',
    state: 'PENDING_PAYMENT',
    chargeState: 'CREATED',
  };
  const api: DiagnosticApi = {
    list: vi.fn().mockImplementation(async (query) => ({
      items: query.state === 'PENDING_PAYMENT' ? [unpaid] : [paid, unpaid],
      total: query.state ? 1 : 2,
    })),
    detail: vi.fn().mockImplementation(async (id) => ({
      order: id === paid.id ? paid : unpaid,
      specimens: [],
      results: [],
    })),
    collect: vi.fn(),
    reject: vi.fn(),
    recollect: vi.fn(),
  };
  render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'lab',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  await screen.findByRole('button', { name: 'Xác nhận lấy mẫu' });
  fireEvent.change(screen.getByLabelText('Trạng thái xét nghiệm'), {
    target: { value: 'PENDING_PAYMENT' },
  });
  await screen.findByRole('heading', { name: 'Đang chờ xác nhận thanh toán' });
  expect(screen.queryByRole('button', { name: 'Xác nhận lấy mẫu' })).toBeNull();
  expect(api.detail).toHaveBeenLastCalledWith(
    unpaid.id,
    expect.any(AbortSignal),
  );
});
it.each(['PENDING', 'CREATED', 'REJECTED'])(
  'blocks signing when LAB remains %s',
  async (state) => {
    const api = treatment();
    render(
      <TreatmentPanel
        api={api}
        detail={{ ...detail, labRequests: [{ requestId: 'r', state }] }}
        onChanged={vi.fn()}
      />,
    );
    await screen.findByRole('checkbox', { name: /Huyết học/ });
    expect(
      screen
        .getByRole('button', { name: 'Ký kết luận khám' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(api.complete).not.toHaveBeenCalled();
  },
);
it('sends only Catalog IDs and revisions and waits for asynchronous confirmation', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole('checkbox', { name: /Huyết học/ }));
  expect(
    screen
      .getByRole('button', { name: 'Ký kết luận khám' })
      .hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Gửi chỉ định xét nghiệm' }),
  );
  await waitFor(() => expect(api.requestLab).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.requestLab).mock.calls[0][1]).toEqual({
    tests: [{ testId: 'test', revision: 2 }],
  });
  expect(await screen.findByText(/Đã tiếp nhận yêu cầu chỉ định/)).toBeTruthy();
  expect(
    screen
      .getByRole('button', { name: 'Ký kết luận khám' })
      .hasAttribute('disabled'),
  ).toBe(true);
});
it.each(['RETURN_READY', 'WAITING_RETURN'] as const)(
  'requires a return ticket claim before ordering or signing from %s',
  async (state) => {
    const api = treatment();
    render(
      <TreatmentPanel
        api={api}
        detail={{ ...detail, visit: { ...detail.visit, state } }}
        onChanged={vi.fn()}
      />,
    );
    const checkbox = await screen.findByRole('checkbox', { name: /Huyết học/ });
    expect(checkbox.closest('fieldset')?.disabled).toBe(true);
    expect(
      screen
        .getByRole('button', { name: 'Ký kết luận khám' })
        .hasAttribute('disabled'),
    ).toBe(true);
    expect(screen.getByText(/Cần nhận vé khám quay lại/)).toBeTruthy();
  },
);
it('shows a signed prescription as a readable document without editing controls', () => {
  const api = treatment();
  render(
    <TreatmentPanel
      api={api}
      detail={{
        ...detail,
        visit: { ...detail.visit, state: 'SIGNED' },
        prescriptions: [
          {
            id: 'final',
            visitId: 'visit',
            patientId: 'patient',
            revision: 2,
            version: 2,
            state: 'FINAL',
            lines: [{ medicineCode: 'PAR', doseText: 'Demo', quantity: 2 }],
          },
        ],
      }}
      onChanged={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: 'In toa thuốc' })).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(api.medicines).not.toHaveBeenCalled();
  expect(api.labTests).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Ký toa thuốc' })).toBeNull();
  expect(
    screen.queryByRole('button', { name: 'Gửi chỉ định xét nghiệm' }),
  ).toBeNull();
});

it('does not offer a second FINAL prescription for a signed visit', () => {
  const api = treatment();
  const prescription = {
    id: 'final',
    visitId: 'visit',
    patientId: 'patient',
    revision: 1,
    version: 2,
    state: 'FINAL' as const,
    lines: [{ medicineCode: 'PAR', doseText: '1 viên', quantity: 2 }],
  };
  render(
    <TreatmentPanel
      api={api}
      detail={{
        ...detail,
        visit: { ...detail.visit, state: 'SIGNED' },
        prescriptions: [
          prescription,
          { ...prescription, id: 'draft', state: 'DRAFT' },
        ],
      }}
      onChanged={vi.fn()}
    />,
  );
  expect(
    screen
      .getByRole('button', { name: 'Ký toa thuốc' })
      .hasAttribute('disabled'),
  ).toBe(true);
});
it('keeps the prescription body and idempotency key on an ambiguous retry', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={vi.fn()} />);
  fireEvent.change(
    screen.getByPlaceholderText('Nhập tên hoặc mã thuốc để thêm vào đơn…'),
    { target: { value: 'Para' } },
  );
  fireEvent.click(await screen.findByRole('button', { name: /Paracetamol/ }));
  fireEvent.change(screen.getByLabelText('Liều dùng Paracetamol'), {
    target: { value: '1 viên sau ăn' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu toa nháp' }));
  await screen.findByRole('button', { name: 'Thử lại cùng yêu cầu' });
  const first = vi.mocked(api.createPrescription).mock.calls[0];
  expect(
    screen.getByLabelText('Liều dùng Paracetamol').hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại cùng yêu cầu' }));
  await waitFor(() => expect(api.createPrescription).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.createPrescription).mock.calls[1]).toEqual(first);
});
it('requires confirmation and separates visit signing from prescription signing', async () => {
  const api = treatment();
  render(<TreatmentPanel api={api} detail={detail} onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Ký kết luận khám' }));
  expect(api.complete).not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Xác nhận ký',
    }),
  );
  await waitFor(() => expect(api.complete).toHaveBeenCalledTimes(1));
  expect(vi.mocked(api.complete).mock.calls[0][1]).toEqual({
    expectedVersion: 2,
  });
  expect(api.finalizePrescription).not.toHaveBeenCalled();
});

it('finds an order by the shortened XN code displayed in its row', async () => {
  const item = {
    ...order,
    id: '12345678-1234-4321-9876-123456789abc',
    state: 'PENDING_PAYMENT' as const,
    chargeState: 'CREATED' as const,
  };
  const api = lab();
  vi.mocked(api.list).mockResolvedValue({ items: [item], total: 1 });
  vi.mocked(api.detail).mockResolvedValue({
    order: item,
    specimens: [],
    results: [],
  });
  render(
    <DiagnosticFeature
      api={api}
      session={{
        userId: 'lab',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH'],
      }}
    />,
  );
  const row = await screen.findByRole('button', {
    name: 'Mở order ' + item.id,
  });
  const displayed = within(row).getByText(/^XN-/).textContent!;
  fireEvent.change(
    screen.getByPlaceholderText('Tìm tên / mã chỉ định trong trang…'),
    {
      target: { value: '  ' + displayed.toLowerCase() + '  ' },
    },
  );
  expect(
    screen.getByRole('button', { name: 'Mở order ' + item.id }),
  ).toBeTruthy();
});

it('explains history access on a signed visit and keeps its own notes accessible', async () => {
  const records = vi.fn();
  const api = {
    worklist: vi
      .fn()
      .mockResolvedValue({
        items: [{ ...detail.visit, state: 'SIGNED' }],
        total: 1,
        startRequest: null,
      }),
    detail: vi
      .fn()
      .mockResolvedValue({
        ...detail,
        visit: { ...detail.visit, state: 'SIGNED' },
      }),
    medicalRecords: records,
  } as unknown as ClinicalApi;
  render(
    <ClinicalFeature
      api={api}
      session={{ userId: 'doctor', actorType: 'DOCTOR' }}
      initialVisitId="visit"
    />,
  );
  fireEvent.click(
    await screen.findByRole('tab', { name: 'Lịch sử khám' }),
  );
  expect(await screen.findByText(/Lượt này đã ký kết luận/)).toBeTruthy();
  expect(records).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Xem bệnh án lượt này' }),
  );
  expect(
    screen
      .getByRole('tab', { name: 'Khám lâm sàng' })
      .getAttribute('aria-selected'),
  ).toBe('true');
  expect(screen.getByText('Viêm họng')).toBeTruthy();
});

const order: DiagnosticOrder = {
  id: 'order',
  visitId: 'visit',
  patientId: 'patient',
  doctorId: 'doctor',
  state: 'SPECIMEN_COLLECTED',
  version: 3,
  chargeState: 'PAID',
  tests: [
    {
      testId: 'test',
      code: 'GLU',
      name: 'Glucose',
      revision: 2,
      unit: 'mmol/L',
      referenceRange: '3.9–6.4',
    },
  ],
};
const result: LabResult = {
  id: 'result',
  orderId: 'order',
  specimenId: 'sample',
  revision: 1,
  state: 'REVIEW',
  enteredBy: 'tech',
  version: 2,
  items: [
    {
      id: 'item',
      testCode: 'GLU',
      valueText: '5.2',
      flag: 'NORMAL',
      unit: 'mmol/L',
      referenceRange: '3.9–6.4',
    },
  ],
};
function lab(): DiagnosticApi {
  return {
    list: vi.fn(),
    detail: vi.fn(),
    collect: vi.fn(),
    reject: vi.fn(),
    recollect: vi.fn(),
    createResult: vi.fn(),
    updateResult: vi.fn(),
    transitionResult: vi.fn().mockResolvedValue({
      result: { ...result, state: 'PUBLISHED', version: 3 },
    }),
  };
}
const callbacks = () => ({
  onChanged: vi.fn(),
  onDirty: vi.fn(),
  unavailable: false,
});
it('prevents an author with both capabilities from reviewing their own result', () => {
  const api = lab();
  render(
    <ResultEditor
      api={api}
      order={order}
      result={result}
      session={{
        userId: 'tech',
        actorType: 'STAFF',
        capabilities: ['LAB_TECH', 'LAB_REVIEW'],
      }}
      {...callbacks()}
    />,
  );
  expect(
    screen
      .getByRole('button', { name: 'Duyệt và công bố' })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(screen.getByText(/Một nhân viên có quyền duyệt khác/)).toBeTruthy();
  expect(api.transitionResult).not.toHaveBeenCalled();
});
it('independent reviewer publishes the confirmed version and sees read-only output', async () => {
  const api = lab();
  render(
    <ResultEditor
      api={api}
      order={order}
      result={result}
      session={{
        userId: 'reviewer',
        actorType: 'STAFF',
        capabilities: ['LAB_REVIEW'],
      }}
      {...callbacks()}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt và công bố' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Duyệt và công bố',
    }),
  );
  await waitFor(() =>
    expect(api.transitionResult).toHaveBeenCalledWith(
      'result',
      'publish',
      { expectedVersion: 2 },
      expect.any(String),
    ),
  );
  expect(
    await screen.findByText(/Kết quả chuyển sang chế độ chỉ đọc/),
  ).toBeTruthy();
  expect(screen.queryByRole('textbox')).toBeNull();
});
it('retains newly acknowledged results while the order projection is stale', async () => {
  const api = lab();
  vi.mocked(api.createResult!).mockResolvedValue({
    result: { ...result, state: 'DRAFT', version: 1 },
  });
  const props = {
    api,
    order,
    session: {
      userId: 'tech',
      actorType: 'STAFF' as const,
      capabilities: ['LAB_TECH'],
    },
    ...callbacks(),
  };
  const view = render(<ResultEditor {...props} />);
  fireEvent.change(screen.getByLabelText('Kết quả Glucose'), {
    target: { value: '5.2' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu kết quả nháp' }));
  await screen.findByText('Đã tạo kết quả nháp.');
  view.rerender(<ResultEditor {...props} />);
  expect(
    (screen.getByLabelText('Kết quả Glucose') as HTMLInputElement).value,
  ).toBe('5.2');
  expect(
    screen.getByRole('button', { name: 'Gửi duyệt' }).hasAttribute('disabled'),
  ).toBe(false);
});
it('preserves a locally edited note after a version conflict until explicit discard', async () => {
  const api = {
    saveDraft: vi
      .fn()
      .mockRejectedValue(new ApiError(409, 'VERSION_CONFLICT', 'Conflict')),
  } as unknown as ClinicalApi;
  render(
    <DraftEditor
      api={api}
      detail={detail}
      onDirty={vi.fn()}
      onContinue={vi.fn()}
      onReload={vi.fn()}
      onSaved={vi.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Chẩn đoán'), {
    target: { value: 'Bản đang soạn' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp' }));
  await screen.findByRole('button', { name: 'Xem lại bản đã lưu' });
  expect(
    (screen.getByLabelText('Chẩn đoán') as HTMLTextAreaElement).value,
  ).toBe('Bản đang soạn');
});
it('attaches the right lease for each protected Diagnostic action without changing payloads', async () => {
  const transport = vi
    .fn()
    .mockImplementation(
      async () =>
        new Response(JSON.stringify({ data: { result } }), { status: 200 }),
    );
  const authorizationLease = vi
    .fn()
    .mockImplementation(async (action) => `lease-${action}`);
  const api = createDiagnosticApi(transport, { authorizationLease });
  await api.updateResult!(
    'r',
    { expectedVersion: 1, items: [{ testCode: 'GLU', valueText: '5.2' }] },
    'same-key',
  );
  await api.transitionResult!(
    'r',
    'submit-review',
    { expectedVersion: 2 },
    'k2',
  );
  await api.transitionResult!(
    'r',
    'return-rework',
    { expectedVersion: 3, reason: 'Kiểm tra lại' },
    'k3',
  );
  await api.transitionResult!('r', 'publish', { expectedVersion: 4 }, 'k4');
  await api.publishedResults!('patient', 1, 20);
  expect(authorizationLease.mock.calls.map((args) => args[0])).toEqual([
    'DI-008',
    'DI-009',
    'DI-011',
    'DI-013',
  ]);
  const init = transport.mock.calls[0][1];
  expect(init.method).toBe('PUT');
  expect(new Headers(init.headers).get('Idempotency-Key')).toBe('same-key');
  expect(new Headers(init.headers).get('X-Authorization-Lease')).toBe(
    'lease-DI-008',
  );
  expect(JSON.parse(init.body)).toEqual({
    expectedVersion: 1,
    items: [{ testCode: 'GLU', valueText: '5.2' }],
  });
  expect(
    new Headers(transport.mock.calls[2][1].headers).has(
      'X-Authorization-Lease',
    ),
  ).toBe(false);
});

it('keeps the doctor route and workspace in sync when returning from an empty treatment screen', async () => {
  const api = {
    worklist: vi
      .fn()
      .mockResolvedValue({ items: [], total: 0, startRequest: null }),
    detail: vi.fn(),
    start: vi.fn(),
    saveDraft: vi.fn(),
  } as ClinicalApi;
  function Location() {
    return (
      <output data-testid="doctor-location">{useLocation().pathname}</output>
    );
  }
  const props = {
    api,
    diagnosticApi: {} as DiagnosticApi,
    session: { userId: 'doctor', actorType: 'DOCTOR' as const },
  };
  render(
    <MemoryRouter initialEntries={['/doctor/treatment']}>
      <Location />
      <Routes>
        <Route
          path="/doctor/treatment"
          element={<ClinicalRoute {...props} view="treatment" />}
        />
        <Route
          path="/doctor/clinical"
          element={<ClinicalRoute {...props} view="exam" />}
        />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('heading', {
    name: 'Chọn lượt khám để chỉ định và kê đơn',
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Về bàn khám để chọn lượt' }),
  );
  await waitFor(() =>
    expect(screen.getByTestId('doctor-location').textContent).toBe(
      '/doctor/clinical',
    ),
  );
  expect(
    screen.getByRole('heading', { name: 'Bàn khám bác sĩ', level: 1 }),
  ).toBeTruthy();
  expect(api.start).not.toHaveBeenCalled();
});

it('preserves worklist filters through visit selection, browser back and the real sidebar between sibling routes', async () => {
  const firstId = '00000000-0000-4000-8000-000000000101';
  const secondId = '00000000-0000-4000-8000-000000000102';
  const visits = [firstId, secondId].map((id) => ({
    ...detail.visit,
    id,
    state: 'SIGNED' as const,
  }));
  const api = {
    worklist: vi
      .fn()
      .mockResolvedValue({ items: visits, total: 2, startRequest: null }),
    detail: vi.fn().mockImplementation(async (id: string) => ({
      ...detail,
      visit: visits.find((visit) => visit.id === id)!,
      labRequests: [],
    })),
    start: vi.fn(),
    saveDraft: vi.fn(),
  } as ClinicalApi;
  function Back() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Quay lại lượt trước</button>;
  }
  render(
    <MemoryRouter initialEntries={['/doctor/clinical?visitId=' + firstId]}>
      <Back />
      <Routes>
        <Route
          element={
            <AppLayout
              transport={async () =>
                new Response(
                  JSON.stringify({ data: { items: [], total: 0, unread: 0 } }),
                  {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' },
                  },
                )
              }
              session={{
                userId: 'doctor',
                actorType: 'DOCTOR',
                capabilities: [],
              }}
            />
          }
        >
          <Route
            path="/doctor/clinical"
            element={
              <ClinicalRoute
                api={api}
                diagnosticApi={{} as DiagnosticApi}
                session={{ userId: 'doctor', actorType: 'DOCTOR' }}
              />
            }
          />
          <Route
            path="/doctor/treatment"
            element={
              <ClinicalRoute
                api={api}
                diagnosticApi={{} as DiagnosticApi}
                session={{ userId: 'doctor', actorType: 'DOCTOR' }}
                view="treatment"
              />
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Xem chỉ định và toa thuốc' });
  fireEvent.change(screen.getByLabelText('Trạng thái'), {
    target: { value: 'SIGNED' },
  });
  await waitFor(() => expect(api.worklist).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Mở lượt ' + secondId }));
  await waitFor(() =>
    expect(api.detail).toHaveBeenLastCalledWith(
      secondId,
      expect.any(AbortSignal),
    ),
  );
  expect((screen.getByLabelText('Trạng thái') as HTMLSelectElement).value).toBe(
    'SIGNED',
  );
  expect(api.worklist).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại lượt trước' }));
  await waitFor(() =>
    expect(api.detail).toHaveBeenLastCalledWith(
      firstId,
      expect.any(AbortSignal),
    ),
  );
  expect(api.worklist).toHaveBeenCalledTimes(2);
  expect((screen.getByLabelText('Trạng thái') as HTMLSelectElement).value).toBe(
    'SIGNED',
  );
  const detailReads = vi.mocked(api.detail).mock.calls.length;
  fireEvent.click(screen.getByRole('link', { name: 'Chỉ định & kê đơn' }));
  await screen.findByRole('heading', {
    name: 'Chỉ định & kê đơn thuốc',
    level: 1,
  });
  fireEvent.click(screen.getByRole('link', { name: 'Bàn khám bác sĩ' }));
  await screen.findByLabelText('Trạng thái');
  expect((screen.getByLabelText('Trạng thái') as HTMLSelectElement).value).toBe(
    'SIGNED',
  );
  expect(api.worklist).toHaveBeenCalledTimes(2);
  expect(api.detail).toHaveBeenCalledTimes(detailReads);
});

it('returns each actor to their own workspace instead of the patient portal', () => {
  expect(
    homeForSession({ userId: 'doctor', actorType: 'DOCTOR', capabilities: [] }),
  ).toBe('/doctor/clinical');
  expect(
    homeForSession({
      userId: 'patient',
      actorType: 'PATIENT',
      capabilities: [],
    }),
  ).toBe('/patient/home');
  expect(
    homeForSession({
      userId: 'lab',
      actorType: 'STAFF',
      capabilities: ['LAB_TECH'],
    }),
  ).toBe('/staff/diagnostic');
  expect(
    homeForSession({
      userId: 'admin',
      actorType: 'STAFF',
      capabilities: ['ADMIN', 'LAB_TECH'],
    }),
  ).toBe('/staff/summary');
});

it('shows the signed-in doctor name and ignores late profiles after switching accounts', async () => {
  let resolveOld!: (response: Response) => void;
  const oldProfile = new Promise<Response>((resolve) => {
    resolveOld = resolve;
  });
  let selfRequests = 0;
  const transport = vi.fn(async (url: string) => {
    if (url === '/api/v1/catalog/me') {
      selfRequests++;
      if (selfRequests === 1) return oldProfile;
      return new Response(
        JSON.stringify({ data: { displayName: 'Trần Ngọc Lan' } }),
      );
    }
    return new Response(
      JSON.stringify({ data: { items: [], total: 0, unread: 0 } }),
    );
  });
  const layout = (userId: string) => (
    <MemoryRouter>
      <AppLayout
        transport={transport}
        session={{ userId, actorType: 'DOCTOR', capabilities: [] }}
      />
    </MemoryRouter>
  );
  const view = render(layout('old-doctor'));
  view.rerender(layout('new-doctor'));
  await screen.findByText('Trần Ngọc Lan');
  await act(async () => {
    resolveOld(
      new Response(
        JSON.stringify({ data: { displayName: 'Nguyễn Minh Đức' } }),
      ),
    );
  });
  await waitFor(() => expect(screen.queryByText('Nguyễn Minh Đức')).toBeNull());
  expect(screen.getByText('Trần Ngọc Lan')).toBeTruthy();
  const selfCalls = transport.mock.calls.filter(
    ([url]) => url === '/api/v1/catalog/me',
  );
  expect(selfCalls).toHaveLength(2);
});

it.each([null, { displayName: '   ' }])(
  'does not invent a doctor name when the profile is unavailable: %j',
  async (profile) => {
    const transport = vi.fn(
      async (url: string) =>
        new Response(
          JSON.stringify({
            data:
              url === '/api/v1/catalog/me'
                ? profile
                : { items: [], total: 0, unread: 0 },
          }),
        ),
    );
    render(
      <MemoryRouter>
        <AppLayout
          transport={transport}
          session={{
            userId: 'doctor-cb0e39',
            actorType: 'DOCTOR',
            capabilities: [],
          }}
        />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(transport).toHaveBeenCalledWith(
        '/api/v1/catalog/me',
        expect.anything(),
      ),
    );
    expect(document.querySelector('.header-user-name')?.textContent).toBe(
      'Bác sĩ',
    );
    expect(screen.queryByText('Người dùng #cb0e39')).toBeNull();
  },
);
