import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PatientRecordsRoute } from '../src/features/clinical/PatientRecordsRoute';
import { SignedPrescription } from '../src/features/clinical/MedicalHistory';
import { PriceVersionsPage } from '../src/features/catalog/PriceVersionsPage';
import type { PatientApi } from '../src/features/patient/types';
import type { ClinicalApi } from '../src/features/clinical/types';
import type { DiagnosticApi } from '../src/features/diagnostic/types';
import type { CatalogApi } from '../src/features/catalog/types';
import {
  ResultTable,
  PublishedLabResults,
} from '../src/features/diagnostic/PublishedLabResults';

afterEach(cleanup);

it('includes the matching patient identity in the prescription print target and rejects a mismatched name', () => {
  const prescription = {
    id: 'rx',
    visitId: 'visit',
    patientId: 'a',
    state: 'FINAL' as const,
    version: 2,
    revision: 1,
    lines: [],
  };
  const printed: string[] = [];
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    printed.push(
      document.querySelector('.huy-print-target')?.textContent ?? '',
    );
  });
  try {
    const view = render(
      <SignedPrescription
        prescription={prescription}
        patient={{
          id: 'a',
          fullName: 'Nguyễn Minh An',
          birthDate: '1990-01-01',
        }}
        doctorUserId="doctor-id"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'In toa thuốc' }));
    expect(printed[0]).toContain('Nguyễn Minh An');
    expect(printed[0]).toContain('01/01/1990');
    expect(printed[0]).toContain('doctor-id');
    expect(document.querySelector('.huy-print-target')).toBeNull();
    view.rerender(
      <SignedPrescription
        prescription={prescription}
        patient={{ id: 'other', fullName: 'Tên người khác' }}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'In toa thuốc' }));
    expect(printed[1]).not.toContain('Tên người khác');
    expect(printed[1]).toContain('Chưa cung cấp họ tên');
  } finally {
    print.mockRestore();
  }
});

it('includes patient identity and the actual entering employee in the LAB print target', async () => {
  const api = {
    publishedResults: vi
      .fn()
      .mockResolvedValue({
        total: 1,
        items: [
          {
            id: 'result',
            orderId: 'order',
            state: 'PUBLISHED',
            revision: 1,
            enteredBy: 'lab-user',
            items: [],
          },
        ],
      }),
  } as unknown as DiagnosticApi;
  let text = '';
  const print = vi.spyOn(window, 'print').mockImplementation(() => {
    text = document.querySelector('.huy-print-target')?.textContent ?? '';
  });
  try {
    render(
      <PublishedLabResults
        api={api}
        patientId="a"
        patient={{ id: 'a', fullName: 'Nguyễn Minh An' }}
      />,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'In kết quả' }));
    expect(text).toContain('Nguyễn Minh An');
    expect(text).toContain('lab-user');
  } finally {
    print.mockRestore();
  }
});

it('shows the laboratory name supplied by the order snapshot, with its code', () => {
  render(
    <ResultTable
      result={{
        id: 'result',
        orderId: 'order',
        specimenId: 'sample',
        revision: 1,
        state: 'PUBLISHED',
        enteredBy: 'lab-user',
        version: 3,
        items: [
          {
            id: 'item',
            testCode: 'LAB-105',
            testName: 'Cholesterol toàn phần',
            valueText: '4.8',
            unit: 'mmol/L',
          },
        ],
      }}
    />,
  );
  expect(screen.getByText('Cholesterol toàn phần')).toBeTruthy();
  expect(screen.getByText('LAB-105')).toBeTruthy();
  expect(screen.getByText('4.8')).toBeTruthy();
});

it('opens medication status for the exact signed prescription and patient', () => {
  render(
    <SignedPrescription
      showMedicationStatus
      prescription={{
        id: 'rx-final',
        visitId: 'visit',
        patientId: 'other',
        state: 'FINAL',
        version: 2,
        revision: 2,
        lines: [{ medicineCode: 'MED-01', doseText: 'Demo', quantity: 1 }],
      }}
    />,
  );
  expect(
    screen
      .getByRole('link', { name: 'Xem trạng thái cấp thuốc của toa này' })
      .getAttribute('href'),
  ).toBe('/patient/medications?prescriptionId=rx-final&patientId=other');
  expect(screen.queryByRole('textbox')).toBeNull();
});
const profiles = [
  { id: 'self', fullName: 'Hồ sơ bản thân', relation: 'SELF', active: true },
  {
    id: 'other',
    fullName: 'Hồ sơ người thân',
    relation: 'OTHER',
    active: true,
  },
];
function page(profile: string) {
  const patientApi = {
    list: vi.fn().mockResolvedValue({ items: profiles, total: 2 }),
  } as unknown as PatientApi;
  const diagnostic = {
    publishedResults: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  } as unknown as DiagnosticApi;
  const clinical = {
    medicalRecords: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  } as unknown as ClinicalApi;
  render(
    <MemoryRouter
      initialEntries={['/patient/lab-results?patientId=' + profile]}
    >
      <PatientRecordsRoute
        patientApi={patientApi}
        clinicalApi={clinical}
        diagnosticApi={diagnostic}
        kind="results"
      />
    </MemoryRouter>,
  );
  return { patientApi, diagnostic, clinical };
}
it('preserves an owned OTHER profile in record API calls and navigation', async () => {
  const { diagnostic } = page('other');
  await screen.findByText('Chưa có kết quả xét nghiệm đã công bố.');
  expect(diagnostic.publishedResults).toHaveBeenCalledWith(
    'other',
    1,
    10,
    expect.any(AbortSignal),
  );
  expect(
    screen.getByRole('link', { name: 'Đơn thuốc' }).getAttribute('href'),
  ).toBe('/patient/medical-records?patientId=other');
  expect(
    screen
      .getByRole('link', { name: 'Quay lại lịch khám' })
      .getAttribute('href'),
  ).toBe('/patient/appointments?patientId=other');
  fireEvent.change(screen.getByLabelText('Hồ sơ người khám'), {
    target: { value: 'self' },
  });
  await waitFor(() =>
    expect(diagnostic.publishedResults).toHaveBeenLastCalledWith(
      'self',
      1,
      10,
      expect.any(AbortSignal),
    ),
  );
});
it('does not silently replace an unauthorized profile with the first patient', async () => {
  const { diagnostic, clinical } = page('not-owned');
  await screen.findByText(/Hồ sơ trên đường dẫn không thuộc/);
  expect(diagnostic.publishedResults).not.toHaveBeenCalled();
  expect(clinical.medicalRecords).not.toHaveBeenCalled();
});
it('blocks non-admin access to price history and the price form without loading restricted data', () => {
  const api = {
    priceHistory: vi.fn(),
    services: vi.fn(),
    medicines: vi.fn(),
    labTests: vi.fn(),
  } as unknown as CatalogApi;
  render(
    <PriceVersionsPage
      api={api}
      session={{ actorType: 'STAFF', capabilities: ['LAB_TECH'] }}
    />,
  );
  expect(screen.getByRole('alert').textContent).toContain('ADMIN');
  expect(api.priceHistory).not.toHaveBeenCalled();
  expect(api.services).not.toHaveBeenCalled();
});
it('reads actual price revisions and filters history on the server', async () => {
  const api = {
    services: vi.fn().mockResolvedValue([]),
    medicines: vi.fn().mockResolvedValue([]),
    labTests: vi.fn().mockResolvedValue([]),
    priceHistory: vi.fn().mockResolvedValue({
      items: [
        {
          priceVersionId: 'price-2',
          itemId: 'item',
          itemCode: 'LAB01',
          itemName: 'Xét nghiệm trong phản hồi',
          itemType: 'LAB',
          revision: 2,
          amountVnd: 25000,
          effectiveFrom: '2030-01-01T00:00:00Z',
        },
      ],
      total: 1,
    }),
  } as unknown as CatalogApi;
  render(
    <PriceVersionsPage
      api={api}
      session={{ actorType: 'STAFF', capabilities: ['ADMIN'] }}
    />,
  );
  await screen.findByText('Xét nghiệm trong phản hồi');
  expect(screen.getByText('v2')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Loại danh mục'), {
    target: { value: 'LAB' },
  });
  await waitFor(() =>
    expect(api.priceHistory).toHaveBeenLastCalledWith(
      { itemType: 'LAB', page: 1, limit: 20 },
      expect.any(AbortSignal),
    ),
  );
});
