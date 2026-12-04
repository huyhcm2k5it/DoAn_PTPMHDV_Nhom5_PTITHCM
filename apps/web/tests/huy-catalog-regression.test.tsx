import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { PriceForm } from '../src/features/catalog/PriceForm';
import { PriceVersionsPage } from '../src/features/catalog/PriceVersionsPage';
import { PriceHistory } from '../src/features/catalog/PriceHistory';
import type { CatalogApi, MedicalService } from '../src/features/catalog/types';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const item: MedicalService = {
  id: '00000000-0000-4000-8000-000000000201',
  departmentId: 'd1',
  code: 'EXAM',
  name: 'Khám tổng quát',
  status: 'ACTIVE',
  price: null,
};
function api(): CatalogApi {
  return {
    departments: vi.fn().mockResolvedValue([
      { id: 'd1', code: 'K1', name: 'Khoa Nội', status: 'ACTIVE' },
      { id: 'd2', code: 'K2', name: 'Khoa Ngoại', status: 'ACTIVE' },
    ]),
    doctors: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    services: vi.fn().mockResolvedValue([item]),
    medicines: vi.fn().mockResolvedValue([]),
    labTests: vi.fn().mockResolvedValue([]),
    createPrice: vi.fn().mockResolvedValue({
      priceVersionId: 'p1',
      revision: 2,
      effectiveFrom: '2030-01-01T00:00:00Z',
    }),
  };
}
describe('ADMIN price page', () => {
  it('distinguishes future, current and expired prices using half-open effective intervals', async () => {
    const now = Date.now();
    const service = api();
    const base = {
      itemId: 'item',
      itemType: 'EXAM' as const,
      itemName: 'Khám tổng quát',
      itemCode: 'EXAM',
      revision: 1,
      amountVnd: 150000,
    };
    service.priceHistory = vi.fn().mockResolvedValue({
      total: 3,
      items: [
        {
          ...base,
          priceVersionId: 'future',
          effectiveFrom: new Date(now + 86400000).toISOString(),
        },
        {
          ...base,
          priceVersionId: 'current',
          effectiveFrom: new Date(now - 86400000).toISOString(),
          effectiveTo: new Date(now + 86400000).toISOString(),
        },
        {
          ...base,
          priceVersionId: 'past',
          effectiveFrom: new Date(now - 86400000).toISOString(),
          effectiveTo: new Date(now).toISOString(),
        },
      ],
    });
    render(<PriceHistory api={service} />);
    expect(await screen.findByText('Sắp áp dụng')).toBeTruthy();
    expect(screen.getByText('Đang áp dụng')).toBeTruthy();
    expect(screen.getByText('Hết hiệu lực')).toBeTruthy();
  });
  it('loads price history without requesting hidden creation catalogs, then loads them on demand', async () => {
    const service = api();
    service.priceHistory = vi.fn().mockResolvedValue({ items: [], total: 0 });
    render(
      <PriceVersionsPage
        api={service}
        session={{ actorType: 'STAFF', capabilities: ['ADMIN'] }}
      />,
    );
    await screen.findByText('Chưa có phiên bản giá phù hợp.');
    expect(service.services).not.toHaveBeenCalled();
    expect(service.medicines).not.toHaveBeenCalled();
    expect(service.labTests).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo phiên bản giá' }));
    await screen.findByRole('form', { name: 'Tạo phiên bản giá' });
    expect(service.services).toHaveBeenCalledTimes(1);
    expect(service.medicines).toHaveBeenCalledTimes(1);
    expect(service.labTests).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng biểu mẫu' }));
    expect(
      screen.queryByRole('form', { name: 'Tạo phiên bản giá' }),
    ).toBeNull();
    expect(service.priceHistory).toHaveBeenCalledTimes(1);
  });
});
describe('ADMIN price form', () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
      target: { value: '150000' },
    });
    fireEvent.change(screen.getByLabelText('Hiệu lực từ'), {
      target: { value: '2030-01-01T09:00' },
    });
  };
  it('blocks double submit, retries with the same key after an uncertain network result', async () => {
    const service = api();
    let reject!: (e: Error) => void;
    vi.mocked(service.createPrice).mockImplementationOnce(
      () =>
        new Promise((_, r) => {
          reject = r;
        }),
    );
    render(
      <PriceForm
        api={service}
        choices={[{ type: 'EXAM', id: item.id, name: item.name }]}
        onSaved={() => {}}
      />,
    );
    fill();
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
    expect(service.createPrice).toHaveBeenCalledTimes(1);
    reject(new Error('offline'));
    await screen.findByRole('alert');
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
    await screen.findByText(/Đã tạo phiên bản giá/);
    expect(vi.mocked(service.createPrice).mock.calls[0][1]).toBe(
      vi.mocked(service.createPrice).mock.calls[1][1],
    );
  });
  it('rejects unsafe amounts and invalid intervals before HTTP', async () => {
    const service = api();
    render(
      <PriceForm
        api={service}
        choices={[{ type: 'EXAM', id: item.id, name: item.name }]}
        onSaved={() => {}}
      />,
    );
    fill();
    fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
      target: { value: '9007199254740992' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(service.createPrice).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
      target: { value: '150000' },
    });
    fireEvent.change(screen.getByLabelText('Hiệu lực đến (không bắt buộc)'), {
      target: { value: '2029-12-31T09:00' },
    });
    fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
    expect(service.createPrice).not.toHaveBeenCalled();
  });
  it.each(['committed', 'not delivered'])(
    'retries unchanged intent after cutoff when first attempt was %s',
    async (outcome) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 9, 22, 9, 0));
      const service = api();
      vi.mocked(service.createPrice).mockRejectedValueOnce(
        new Error('response lost'),
      );
      if (outcome === 'not delivered')
        vi.mocked(service.createPrice).mockRejectedValueOnce(
          new Error('server rejects too-late initial intent'),
        );
      render(
        <PriceForm
          api={service}
          choices={[{ type: 'EXAM', id: item.id, name: item.name }]}
          onSaved={() => {}}
        />,
      );
      fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
        target: { value: '150000' },
      });
      fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
      await screen.findByRole('alert');
      vi.setSystemTime(new Date(2026, 9, 22, 9, 11));
      fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
      await waitFor(() => expect(service.createPrice).toHaveBeenCalledTimes(2));
      expect(vi.mocked(service.createPrice).mock.calls[0][1]).toBe(
        vi.mocked(service.createPrice).mock.calls[1][1],
      );
      if (outcome === 'committed')
        await screen.findByText(/Đã tạo phiên bản giá/);
      else await screen.findByRole('alert');
      fireEvent.change(screen.getByLabelText('Số tiền (VND)'), {
        target: { value: '150001' },
      });
      fireEvent.submit(screen.getByRole('form', { name: 'Tạo phiên bản giá' }));
      expect(service.createPrice).toHaveBeenCalledTimes(2); // Changed intent cannot bypass lead-time validation.
    },
  );
});
